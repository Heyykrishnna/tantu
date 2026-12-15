import assert from "node:assert/strict";
import test, { after } from "node:test";
import {
  TEST_ORIGIN,
  TEST_PROJECT,
  TEST_RECORD,
  TEST_USER,
  TEST_WS,
  authHeaders,
  createTestApp,
} from "./helpers/mock-app.js";

const ownerApp = createTestApp({ role: "owner" }).app;
const memberApp = createTestApp({ role: "member" }).app;
const guestApp = createTestApp({ role: "guest" }).app;
const nonmemberApp = createTestApp({ role: "nonmember" }).app;

after(async () => {
  await Promise.all([ownerApp.close(), memberApp.close(), guestApp.close(), nonmemberApp.close()]);
});

test("GET /health/live returns status ok and baseline security headers", async () => {
  const res = await ownerApp.inject({ url: "/health/live" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json<{ status: string }>().status, "ok");
  assert.ok(res.headers["x-frame-options"]);
  assert.ok(res.headers["x-content-type-options"]);
  assert.ok(res.headers.traceparent);
});

test("GET /health/ready returns 200 when DB and storage are healthy, and 503 when DB is down", async () => {
  const resOk = await ownerApp.inject({ url: "/health/ready" });
  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.json<{ status: string }>().status, "ready");

  const downApp = createTestApp({ dbReady: false }).app;
  const resDown = await downApp.inject({ url: "/health/ready" });
  assert.equal(resDown.statusCode, 503);
  await downApp.close();
});

test("traceparent incoming header preserves traceId while issuing a child spanId", async () => {
  const incomingTraceId = "4bf92f3577b34da6a3ce929d0e0e4736";
  const incomingParentSpan = "00f067aa0ba902b7";
  const res = await ownerApp.inject({
    url: "/health/live",
    headers: { traceparent: `00-${incomingTraceId}-${incomingParentSpan}-01` },
  });
  const replyTrace = String(res.headers.traceparent ?? "");
  assert.ok(replyTrace.startsWith(`00-${incomingTraceId}-`));
  assert.notEqual(replyTrace, `00-${incomingTraceId}-${incomingParentSpan}-01`);
});

test("TokenBucket rate limiter returns 429 with retry-after and retryable envelope", async () => {
  const { app } = createTestApp({ rateLimit: { capacity: 2, refillPerSecond: 1 } });
  const r1 = await app.inject({ url: `/api/v1/workspaces/${TEST_WS}/decisions`, headers: authHeaders() });
  const r2 = await app.inject({ url: `/api/v1/workspaces/${TEST_WS}/decisions`, headers: authHeaders() });
  const r3 = await app.inject({ url: `/api/v1/workspaces/${TEST_WS}/decisions`, headers: authHeaders() });
  assert.equal(r1.statusCode, 200);
  assert.equal(r2.statusCode, 200);
  assert.equal(r3.statusCode, 429);
  assert.ok(r3.headers["retry-after"]);
  const body = r3.json<{ code: string; retryable: boolean }>();
  assert.equal(body.code, "rate_limited");
  assert.equal(body.retryable, true);
  await app.close();
});

test("Oversized JSON payloads are rejected with 413 payload_too_large", async () => {
  const hugeTitle = "x".repeat(1_100_000);
  const res = await ownerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/decisions`,
    headers: { ...authHeaders(), "content-type": "application/json" },
    payload: JSON.stringify({ title: hugeTitle, rationale: "test" }),
  });
  assert.equal(res.statusCode, 413);
  assert.equal(res.json<{ code: string }>().code, "payload_too_large");
});

test("Duplicate cookies return 400 invalid_cookie", async () => {
  const res = await ownerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/decisions`,
    headers: { cookie: "tantu_session=a; tantu_session=b" },
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json<{ code: string }>().code, "invalid_cookie");
});

const workspaceProtectedRoutes: Array<[string, string, unknown?]> = [
  ["GET", `/api/v1/workspaces/${TEST_WS}/tasks`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/pages`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/projects`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/audit`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/activity`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/operations`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/slos`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/launch-readiness`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/decisions`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/context-graph`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/planning/daily-plan`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/planning/workload-weather`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/kits`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/meetings/briefs`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/ai/settings`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/api-keys`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/webhooks`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/integrations/providers`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/enterprise-policy`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/dlp/logs`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/audit-exports`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/operating-model/evaluation`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/exposure/previews`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/handovers`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/freshness`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/scenarios`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/attention-budget`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/capture`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/promises`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/promises/people`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/rules`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/search?q=alpha`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/archives`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/quotas`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/preferences`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/collections`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/schedule?from=2026-11-01T00:00:00Z&to=2026-11-08T00:00:00Z`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/records/${TEST_RECORD}/files`],
];

for (const [method, url] of workspaceProtectedRoutes) {
  test(`unauthenticated request ${method} ${url.replace(TEST_WS, ":ws")} -> 401`, async () => {
    const res = await ownerApp.inject({ method, url });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json<{ code: string }>().code, "session_expired");
  });

  test(`nonmember request ${method} ${url.replace(TEST_WS, ":ws")} -> 404`, async () => {
    const res = await nonmemberApp.inject({ method, url, headers: authHeaders() });
    assert.equal(res.statusCode, 404);
    assert.equal(res.json<{ code: string }>().code, "not_found");
  });

  test(`invalid workspace UUID on ${method} ${url.replace(TEST_WS, "bad-id")} -> 400`, async () => {
    const badUrl = url.replace(TEST_WS, "not-a-valid-uuid");
    const res = await ownerApp.inject({ method, url: badUrl, headers: authHeaders() });
    assert.equal(res.statusCode, 400);
  });
}

const mutatingRoutes: Array<[string, string, Record<string, unknown>]> = [
  ["POST", `/api/v1/workspaces/${TEST_WS}/decisions`, { title: "D1", rationale: "R1" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/decisions/${TEST_RECORD}/supersede`, { title: "D2", rationale: "R2" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/context-graph/edges`, {
    source: { entityType: "project", entityId: TEST_PROJECT, title: "P" },
    target: { entityType: "task", entityId: TEST_RECORD, title: "T" },
    relationshipType: "informs",
  }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/planning/daily-plan`, { date: "2026-11-02", targetHours: 8 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/planning/daily-plan/apply`, { planId: TEST_RECORD, version: 1 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/kits`, { name: "Starter Kit", manifest: {} }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/kits/${TEST_RECORD}/install`, { choices: {} }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/synced-blocks`, { canonicalEntityId: TEST_RECORD, entityType: "page", content: {} }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/ai/settings`, { isEnabled: false }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/meetings/evt-1/brief`, { title: "Sync" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/api-keys`, { name: "CI Key", scopes: ["tasks:read"] }],
  ["DELETE", `/api/v1/workspaces/${TEST_WS}/api-keys/${TEST_RECORD}`, {}],
  ["POST", `/api/v1/workspaces/${TEST_WS}/webhooks`, { targetUrl: "https://example.com/hook", subscribedEvents: ["task.created"] }],
  ["PATCH", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}`, { isActive: false }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}/rotate-secret`, {}],
  ["DELETE", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}`, {}],
  ["POST", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}/test`, { eventType: "ping" }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/enterprise-policy`, { retentionDays: 180 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/dlp/scan`, { content: "clean text" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/audit-exports`, { format: "csv" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/exposure/preview`, {
    targetRecordId: TEST_RECORD,
    targetRecordType: "page",
    recipientEmail: "a@example.com",
    accessLevel: "view",
  }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/handovers`, {
    title: "Handover",
    toUserEmail: "next@example.com",
    recordIds: [TEST_RECORD],
  }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/handovers/hnd_token_123456/accept`, {}],
  ["DELETE", `/api/v1/workspaces/${TEST_WS}/handovers/${TEST_RECORD}`, {}],
  ["POST", `/api/v1/workspaces/${TEST_WS}/freshness/${TEST_RECORD}/verify`, { reviewCadenceDays: 90 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/scenarios`, { name: "Rush", modifications: [] }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/capture`, { kind: "note", title: "Buy milk" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/promises`, { responsibleId: TEST_USER, title: "Ship fix", agreedDate: "2026-11-10" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/rules`, {
    name: "Auto",
    triggerType: "task.created",
    conditions: [],
    actions: [{ type: "set_priority", value: "high" }],
  }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/import`, { version: "1.0", operationId: TEST_RECORD, records: [{ kind: "task", title: "T1" }] }],
];

for (const [method, url, payload] of mutatingRoutes) {
  test(`mutating ${method} ${url.replace(TEST_WS, ":ws")} rejects wrong origin -> 403`, async () => {
    const res = await ownerApp.inject({
      method: method as "POST" | "PUT" | "PATCH" | "DELETE",
      url,
      headers: { ...authHeaders(), origin: "https://evil.example" },
      ...(method === "DELETE" ? {} : { payload }),
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json<{ code: string }>().code, "origin_rejected");
  });

  test(`mutating ${method} ${url.replace(TEST_WS, ":ws")} rejects missing CSRF token -> 403`, async () => {
    const res = await ownerApp.inject({
      method: method as "POST" | "PUT" | "PATCH" | "DELETE",
      url,
      headers: { cookie: authHeaders().cookie ?? "", origin: TEST_ORIGIN },
      ...(method === "DELETE" ? {} : { payload }),
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json<{ code: string }>().code, "csrf_rejected");
  });

  test(`mutating ${method} ${url.replace(TEST_WS, ":ws")} denies guest role -> 403`, async () => {
    const res = await guestApp.inject({
      method: method as "POST" | "PUT" | "PATCH" | "DELETE",
      url,
      headers: authHeaders(),
      ...(method === "DELETE" ? {} : { payload }),
    });
    assert.equal(res.statusCode, 403);
  });
}

const selfServiceMutatingRoutes: Array<[string, string, Record<string, unknown>]> = [
  ["PUT", `/api/v1/workspaces/${TEST_WS}/attention-budget`, { focusWindowStart: "09:00", focusWindowEnd: "12:00", batchingIntervalMinutes: 60 }],
  ["PATCH", `/api/v1/workspaces/${TEST_WS}/preferences`, { theme: "dark" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/export`, { format: "json" }],
];

for (const [method, url, payload] of selfServiceMutatingRoutes) {
  test(`self-service ${method} ${url.replace(TEST_WS, ":ws")} rejects wrong origin -> 403`, async () => {
    const res = await guestApp.inject({
      method,
      url,
      headers: { ...authHeaders(), origin: "https://evil.example" },
      payload,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json<{ code: string }>().code, "origin_rejected");
  });

  test(`self-service ${method} ${url.replace(TEST_WS, ":ws")} rejects missing CSRF token -> 403`, async () => {
    const res = await guestApp.inject({
      method,
      url,
      headers: { cookie: authHeaders().cookie, origin: TEST_ORIGIN },
      payload,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json<{ code: string }>().code, "csrf_rejected");
  });
}

const managerOnlyRoutes: Array<[string, string, Record<string, unknown>?]> = [
  ["GET", `/api/v1/workspaces/${TEST_WS}/audit`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/operations`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/slos`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/launch-readiness`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/api-keys`],
  ["POST", `/api/v1/workspaces/${TEST_WS}/api-keys`, { name: "K", scopes: ["tasks:read"] }],
  ["DELETE", `/api/v1/workspaces/${TEST_WS}/api-keys/${TEST_RECORD}`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/webhooks`],
  ["POST", `/api/v1/workspaces/${TEST_WS}/webhooks`, { targetUrl: "https://example.com/h", subscribedEvents: ["ping"] }],
  ["PATCH", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}`, { isActive: true }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}/rotate-secret`, {}],
  ["DELETE", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}`],
  ["POST", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}/test`, { eventType: "ping" }],
  ["GET", `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}/deliveries`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/enterprise-policy`],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/enterprise-policy`, { retentionDays: 90 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/dlp/scan`, { content: "hi" }],
  ["GET", `/api/v1/workspaces/${TEST_WS}/dlp/logs`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/audit-exports`],
  ["POST", `/api/v1/workspaces/${TEST_WS}/audit-exports`, { format: "ndjson" }],
  ["GET", `/api/v1/workspaces/${TEST_WS}/audit-exports/${TEST_RECORD}/file`],
  ["GET", `/api/v1/workspaces/${TEST_WS}/operating-model/evaluation`],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/ai/settings`, { isEnabled: false }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/archives`, {
    generation: "gen-20261101",
    streamHash: "a".repeat(64),
    sidecarHash: "b".repeat(64),
    recordCount: 0,
    compressedBytes: 0,
    uncompressedBytes: 0,
  }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/archives/gen-20261101/tombstone`, { recordId: TEST_RECORD }],
];

for (const [method, url, payload] of managerOnlyRoutes) {
  test(`member role is denied manager-only ${method} ${url.replace(TEST_WS, ":ws")} -> 403`, async () => {
    const res = await memberApp.inject({
      method,
      url,
      headers: authHeaders(),
      ...(payload !== undefined && method !== "GET" && method !== "DELETE" ? { payload } : {}),
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json<{ code: string }>().code, "forbidden");
  });
}

const paginatedGetRoutes = [
  `/api/v1/workspaces/${TEST_WS}/audit`,
  `/api/v1/workspaces/${TEST_WS}/activity`,
  `/api/v1/workspaces/${TEST_WS}/operations`,
  `/api/v1/workspaces/${TEST_WS}/decisions`,
  `/api/v1/workspaces/${TEST_WS}/decisions/${TEST_RECORD}/revisions`,
  `/api/v1/workspaces/${TEST_WS}/kits`,
  `/api/v1/workspaces/${TEST_WS}/meetings/briefs`,
  `/api/v1/workspaces/${TEST_WS}/api-keys`,
  `/api/v1/workspaces/${TEST_WS}/webhooks`,
  `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}/deliveries`,
  `/api/v1/workspaces/${TEST_WS}/dlp/logs`,
  `/api/v1/workspaces/${TEST_WS}/audit-exports`,
  `/api/v1/workspaces/${TEST_WS}/exposure/previews`,
  `/api/v1/workspaces/${TEST_WS}/handovers`,
  `/api/v1/workspaces/${TEST_WS}/freshness`,
  `/api/v1/workspaces/${TEST_WS}/scenarios`,
];

for (const url of paginatedGetRoutes) {
  test(`paginated ${url.replace(TEST_WS, ":ws")} rejects malformed cursor -> 400`, async () => {
    const res = await ownerApp.inject({
      url: `${url}?cursor=!!!bad-cursor`,
      headers: authHeaders(),
    });
    assert.equal(res.statusCode, 400);
  });

  test(`paginated ${url.replace(TEST_WS, ":ws")} rejects over-limit limit=999 -> 400`, async () => {
    const res = await ownerApp.inject({
      url: `${url}?limit=999`,
      headers: authHeaders(),
    });
    assert.equal(res.statusCode, 400);
  });
}
