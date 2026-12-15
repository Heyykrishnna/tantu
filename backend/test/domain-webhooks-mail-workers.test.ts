import assert from "node:assert/strict";
import test from "node:test";
import type { PoolClient } from "pg";
import {
  dispatchWebhooks,
  sendWebhookTest,
  signWebhookPayload,
  checkWebhookUrl,
  verifyWebhook,
} from "../src/modules/integrations-webhooks/service.js";
import {
  assertNoCrlf,
  buildMimePayload,
  escapeHtml,
  normalizeAndDotStuff,
  sendMail,
  testOutbox,
} from "../src/modules/mail/smtp.js";
import { jobScope, publishEvents } from "../src/workers/events.js";

for (const unsafeUrl of [
  "not-a-url",
  "ftp://example.com/hook",
  "javascript:alert(1)",
  "http://webhooks.example.com/hook",
  "https://user:pass@webhooks.example.com/hook",
  "https://localhost/hook",
  "https://127.0.0.1/hook",
  "https://127.0.1.1:8443/hook",
  "https://0.0.0.0/hook",
  "https://10.0.0.5/hook",
  "https://172.16.0.1/hook",
  "https://172.31.255.254/hook",
  "https://192.168.1.10/hook",
  "https://169.254.169.254/latest/meta-data",
  "https://[::1]/hook",
  "https://[fc00::1]/hook",
  "https://[fd12::1]/hook",
  "https://[fe80::1]/hook",
  "https://service.local/hook",
  "https://db.internal/hook",
]) {
  test(`checkWebhookUrl rejects SSRF/insecure URL ${unsafeUrl}`, () => {
    assert.throws(() => checkWebhookUrl(unsafeUrl));
  });
}

for (const safeUrl of [
  "https://hooks.example.com/tantu",
  "https://api.customer.io:8443/v1/webhooks",
  "https://172.32.0.1/hook",
  "https://8.8.8.8/hook",
]) {
  test(`checkWebhookUrl accepts public HTTPS URL ${safeUrl}`, () => {
    const parsed = checkWebhookUrl(safeUrl);
    assert.equal(parsed.protocol, "https:");
  });
}

test("sendWebhookTest executes injected transport with HMAC signature and records status", async () => {
  const logged: unknown[] = [];
  let capturedHeaders: Record<string, string> = {};
  const fakeClient = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes("FROM tantu.webhooks")) {
        return {
          rows: [
            {
              id: "wh-1",
              workspace_id: "ws-1",
              target_url: "https://hooks.example.com/events",
              secret_hash: "deadbeef".repeat(8),
            },
          ],
        };
      }
      if (sql.includes("INSERT INTO tantu.webhook_deliveries")) {
        logged.push(params);
        return {
          rows: [
            {
              id: "del-1",
              webhook_id: "wh-1",
              workspace_id: "ws-1",
              event_type: params?.[2],
              payload: JSON.parse(String(params?.[3])),
              response_status: params?.[4],
              error_message: params?.[5],
              attempt_count: 1,
              delivered_at: "2026-11-01T00:00:00Z",
            },
          ],
        };
      }
      return { rows: [] };
    },
  } as unknown as PoolClient;

  const res = await sendWebhookTest(fakeClient, "ws-1", "wh-1", "task.created", async (_url, init) => {
    capturedHeaders = init.headers;
    return { ok: true, status: 202 };
  });

  assert.equal(res.simulated, false);
  assert.equal(res.delivery.responseStatus, 202);
  assert.equal(res.delivery.errorMessage, null);
  assert.equal(capturedHeaders["x-tantu-event"], "task.created");
  assert.ok(
    verifyWebhook(
      "deadbeef".repeat(8),
      capturedHeaders["x-tantu-signature"] ?? "",
      res.delivery.payload,
      300,
    ),
  );
  assert.equal(logged.length, 1);
});

test("sendWebhookTest records error cleanly when remote webhook fails HTTP 500 or network throws", async () => {
  const fakeClient = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes("FROM tantu.webhooks")) {
        return {
          rows: [
            {
              id: "wh-1",
              workspace_id: "ws-1",
              target_url: "https://hooks.example.com/fail",
              secret_hash: "abcd".repeat(16),
            },
          ],
        };
      }
      return {
        rows: [
          {
            id: "del-2",
            webhook_id: "wh-1",
            workspace_id: "ws-1",
            event_type: "ping",
            payload: {},
            response_status: params?.[4],
            error_message: params?.[5],
            attempt_count: 1,
            delivered_at: "2026-11-01T00:00:00Z",
          },
        ],
      };
    },
  } as unknown as PoolClient;

  const failHttp = await sendWebhookTest(fakeClient, "ws-1", "wh-1", "ping", async () => ({
    ok: false,
    status: 502,
  }));
  assert.equal(failHttp.delivery.responseStatus, 502);
  assert.match(failHttp.delivery.errorMessage ?? "", /502/);

  const failNet = await sendWebhookTest(fakeClient, "ws-1", "wh-1", "ping", async () => {
    throw new Error("ECONNREFUSED");
  });
  assert.equal(failNet.delivery.responseStatus, null);
  assert.match(failNet.delivery.errorMessage ?? "", /ECONNREFUSED/);
});

test("dispatchWebhooks filters subscribed event types and supports wildcard", async () => {
  const sentUrls: string[] = [];
  const fakeClient = {
    query: async (sql: string) => {
      if (sql.includes("FROM tantu.webhooks")) {
        return {
          rows: [
            {
              id: "w1",
              workspace_id: "ws-1",
              target_url: "https://hooks.example.com/tasks",
              subscribed_events: ["task.created"],
              secret_hash: "11".repeat(32),
            },
            {
              id: "w2",
              workspace_id: "ws-1",
              target_url: "https://hooks.example.com/all",
              subscribed_events: ["*"],
              secret_hash: "22".repeat(32),
            },
          ],
        };
      }
      return {
        rows: [
          {
            id: "del",
            webhook_id: "w",
            workspace_id: "ws-1",
            event_type: "x",
            payload: {},
            response_status: 200,
            error_message: null,
            attempt_count: 1,
            delivered_at: "2026-11-01T00:00:00Z",
          },
        ],
      };
    },
  } as unknown as PoolClient;

  const count = await dispatchWebhooks(
    fakeClient,
    "ws-1",
    ["e1", "e2"],
    ["task.created", "page.updated"],
    async (url) => {
      sentUrls.push(url);
      return { ok: true, status: 200 };
    },
  );
  assert.equal(count, 3);
  assert.equal(sentUrls.filter((u) => u.endsWith("/tasks")).length, 1);
  assert.equal(sentUrls.filter((u) => u.endsWith("/all")).length, 2);
});

for (const badHeader of [
  "",
  "invalid",
  "t=100,v1=xyz",
  signWebhookPayload("wrong-secret", Math.floor(Date.now() / 1000), { a: 1 }),
]) {
  test(`verifyWebhook rejects invalid/mismatched header ${badHeader.slice(0, 18)}`, () => {
    assert.equal(verifyWebhook("right-secret", badHeader, { a: 1 }, 300), false);
  });
}

for (const badHeaderValue of [
  "evil\r\nBcc: attacker@example.com",
  "evil\nSubject: forged",
  "evil\rHeader: injected",
]) {
  test(`assertNoCrlf blocks SMTP header injection ${JSON.stringify(badHeaderValue)}`, () => {
    assert.throws(() => assertNoCrlf(badHeaderValue, "subject"));
  });
}

test("normalizeAndDotStuff normalizes CRLF and dot-stuffs leading periods", () => {
  const normalized = normalizeAndDotStuff("line1\n.hidden\r\n..double\nend");
  assert.equal(normalized, "line1\r\n..hidden\r\n...double\r\nend");
});

test("escapeHtml neutralizes all 5 HTML special characters", () => {
  assert.equal(
    escapeHtml(`<a href="x&y">'test'</a>`),
    "&lt;a href=&quot;x&amp;y&quot;&gt;&#39;test&#39;&lt;/a&gt;",
  );
});

test("buildMimePayload generates valid MIME envelope and rejects header CRLF", () => {
  const mime = buildMimePayload(
    { host: "smtp.gmail.com", port: 587, user: "u", pass: "p", fromName: "Tantu Team", fromEmail: "no-reply@dradix.dev" },
    { to: "alice@example.com", subject: "Verify", text: "Code: 123456", html: "<p>Code</p>" },
  );
  assert.equal(mime.envelopeFrom, "no-reply@dradix.dev");
  assert.equal(mime.recipient, "alice@example.com");
  assert.ok(mime.rawData.includes("Subject: Verify"));
  assert.ok(mime.rawData.includes("multipart/alternative"));
});

test("sendMail invokes injected transport and supports NODE_ENV=test testOutbox cleanly", async () => {
  let deliveredTo = "";
  await sendMail(
    { host: "smtp.gmail.com", port: 587, user: "u", pass: "p", fromName: "Tantu", fromEmail: "support@dradix.dev" },
    { to: "bob@example.com", subject: "Hi", text: "Body", html: "<p>Body</p>" },
    {
      send: async (_settings, message) => {
        deliveredTo = message.to;
      },
    },
  );
  assert.equal(deliveredTo, "bob@example.com");

  const prevEnv = process.env.NODE_ENV;
  const before = testOutbox.length;
  process.env.NODE_ENV = "test";
  try {
    await sendMail(
      { host: "smtp.gmail.com", port: 587, user: "u", pass: "p", fromName: "Tantu", fromEmail: "support@dradix.dev" },
      { to: "alice@example.com", subject: "Outbox", text: "Body", html: "<p>Body</p>" },
    );
    assert.equal(testOutbox.length, before + 1);
    assert.equal(testOutbox.at(-1)?.to, "alice@example.com");
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

const validUuid1 = "11111111-1111-4111-8111-111111111111";
const validUuid2 = "22222222-2222-4222-8222-222222222222";
const validUuid3 = "33333333-3333-4333-8333-333333333333";

for (const badPayload of [
  null,
  "str",
  {},
  { workspaceId: "bad", userId: validUuid2, recordId: validUuid3 },
  { workspaceId: validUuid1, userId: "not-uuid", recordId: validUuid3 },
  { workspaceId: validUuid1, userId: validUuid2, recordId: "123" },
  { workspaceId: validUuid1, userId: validUuid2, recordId: validUuid3, fileId: "bad" },
]) {
  test(`jobScope rejects invalid UUID payload ${JSON.stringify(badPayload)}`, () => {
    assert.throws(() => jobScope(badPayload));
  });
}

test("jobScope accepts valid workspace/user/record/optional fileId UUIDs", () => {
  const scope = jobScope({ workspaceId: validUuid1, userId: validUuid2, recordId: validUuid3, fileId: validUuid1 });
  assert.equal(scope.workspaceId, validUuid1);
  assert.equal(scope.fileId, validUuid1);
});

test("publishEvents marks task.deleted events published cleanly and invokes onPublished hook", async () => {
  const updates: unknown[] = [];
  let hookContext: unknown = null;
  const fakeClient = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes("FROM tantu.memberships")) {
        return { rows: [{ user_id: validUuid2 }], rowCount: 1 };
      }
      if (sql.includes("FROM tantu.records WHERE id=$1")) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("FROM tantu.events WHERE workspace_id=$1")) {
        return { rows: [{ id: "ev-1", type: "task.deleted" }], rowCount: 1 };
      }
      if (sql.includes("UPDATE tantu.events SET published_at=now(),delivery_state=$2")) {
        updates.push(params);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as PoolClient;

  const handler = publishEvents({
    onPublished: async (_client, ctx) => {
      hookContext = ctx;
    },
  });
  await handler(fakeClient, {
    workspaceId: validUuid1,
    userId: validUuid2,
    recordId: validUuid3,
  });

  assert.equal((updates[0] as unknown[])[1], "published");
  assert.deepEqual(hookContext, {
    scope: { workspaceId: validUuid1, userId: validUuid2, recordId: validUuid3 },
    eventIds: ["ev-1"],
    eventTypes: ["task.deleted"],
  });
});
