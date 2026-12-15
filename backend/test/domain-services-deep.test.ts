import assert from "node:assert/strict";
import test from "node:test";
import type { PoolClient } from "pg";
import { Failure } from "../src/platform/failure.js";
import { array as assertArray, object as assertObject, string as assertString } from "../src/platform/value.js";
import { digest, secret, validatePassword, verifyPassword } from "../src/modules/workspace-access/credentials.js";
import { verificationEmail, newCode, parseCode } from "../src/modules/mail/verification.js";
import { buildInvitationEmail, invitationLink } from "../src/modules/mail/invitation.js";
import { evaluateFormula } from "../src/modules/kits-collaboration/service.js";
import {
  createAuditExport,
  defaultDlpRules,
  scanAndRedactText,
} from "../src/modules/enterprise-governance/service.js";
import {
  checkWebhookUrl,
  integrationProviders,
  signWebhookPayload,
  verifyWebhook,
} from "../src/modules/integrations-webhooks/service.js";
import { scenarioImpact } from "../src/modules/future-discovery/service.js";
import { workloadWeather } from "../src/modules/planning-workload/service.js";
import { civilInstant } from "../src/modules/scheduling/time.js";

const failureStatusMatrix: Array<[number, boolean]> = [
  [400, false],
  [401, false],
  [403, false],
  [404, false],
  [408, false],
  [409, false],
  [413, false],
  [415, false],
  [422, false],
  [429, true],
  [500, false],
  [502, true],
  [503, true],
  [504, true],
];

for (const [statusCode, expectedRetryable] of failureStatusMatrix) {
  test(`Failure defaults retryable=${expectedRetryable} for HTTP ${statusCode}`, () => {
    const err = new Failure(statusCode, "ERR_CODE", "Failure message");
    assert.equal(err.statusCode, statusCode);
    assert.equal(err.code, "ERR_CODE");
    assert.equal(err.message, "Failure message");
    assert.equal(err.retryable, expectedRetryable);
    assert.ok(err instanceof Error);
  });

  test(`Failure explicit retryable=${!expectedRetryable} overrides HTTP ${statusCode} default`, () => {
    const err = new Failure(statusCode, "OVERRIDE", "Override", !expectedRetryable);
    assert.equal(err.retryable, !expectedRetryable);
  });
}

for (const bad of [null, undefined, 0, 42, "", "str", true, false, [], [1, 2]]) {
  test(`value.object rejects non-plain value ${JSON.stringify(bad)}`, () => {
    assert.throws(() => assertObject(bad), (err: unknown) => err instanceof Failure && err.statusCode === 400);
  });
}

for (const bad of [null, undefined, 0, {}, [], true, false]) {
  test(`value.string rejects non-string value ${JSON.stringify(bad)}`, () => {
    assert.throws(() => assertString(bad), (err: unknown) => err instanceof Failure && err.statusCode === 400);
  });
}

for (const bad of [null, undefined, 0, "", "abc", {}, { length: 1 }, true]) {
  test(`value.array rejects non-array value ${JSON.stringify(bad)}`, () => {
    assert.throws(() => assertArray(bad), (err: unknown) => err instanceof Failure && err.statusCode === 400);
  });
}

test("value helpers accept valid object, string, and array inputs", () => {
  assert.deepEqual(assertObject({ a: 1 }), { a: 1 });
  assert.equal(assertString("ok"), "ok");
  assert.deepEqual(assertArray([1, 2]), [1, 2]);
});

const validPasswords = [
  "TwelveChars!",
  "correct-horse-battery-staple",
  "A1b2C3d4E5f6G7h8",
  "unicode-paßword-12",
  "emoji-🔐-password",
  "x".repeat(256),
];

for (const pw of validPasswords) {
  test(`validatePassword accepts valid password of byteLength=${Buffer.byteLength(pw)}`, () => {
    assert.doesNotThrow(() => validatePassword(pw));
  });
}

const invalidPasswords = [
  "",
  "short",
  "12345678901",
  "x".repeat(257),
  "🔐".repeat(65),
];

for (const pw of invalidPasswords) {
  test(`validatePassword rejects invalid password len=${pw.length} bytes=${Buffer.byteLength(pw)}`, () => {
    assert.throws(
      () => validatePassword(pw),
      (err: unknown) => err instanceof Failure && err.statusCode === 400 && err.code.toLowerCase() === "password_policy",
    );
  });
}

const badEncodedHashes = [
  "",
  "bcrypt:salt:hash",
  "scrypt::" + "a".repeat(128),
  "scrypt:salt:short",
  "scrypt:salt:" + "z".repeat(128),
  "scrypt:salt:" + "a".repeat(127),
  "scrypt:salt:" + "a".repeat(129),
];

for (const encoded of badEncodedHashes) {
  test(`verifyPassword rejects malformed encoded digest "${encoded.slice(0, 24)}"`, async () => {
    assert.equal(await verifyPassword("TwelveChars!", encoded), false);
  });
}

test("verifyPassword rejects passwords exceeding 256 bytes cleanly", async () => {
  const validFormatHash = `scrypt:${"a".repeat(32)}:${"b".repeat(128)}`;
  assert.equal(await verifyPassword("x".repeat(257), validFormatHash), false);
});

test("digest is deterministic sha256 hex and secret emits unique 256-bit base64url strings", () => {
  assert.equal(digest("tantu"), digest("tantu"));
  assert.notEqual(digest("tantu-1"), digest("tantu-2"));
  assert.equal(digest("tantu").length, 64);

  const tokens = new Set(Array.from({ length: 20 }, () => secret()));
  assert.equal(tokens.size, 20);
  for (const tok of tokens) {
    assert.ok(/^[A-Za-z0-9_-]{43}$/.test(tok));
  }
});

test("newCode excludes visually ambiguous characters 0, O, 1, I across 100 samples", () => {
  for (let i = 0; i < 100; i += 1) {
    const code = newCode(6);
    assert.equal(code.length, 6);
    assert.ok(!/[0O1I]/.test(code));
  }
});

const validCodePairs: Array<[string, string]> = [
  ["abc234", "ABC234"],
  ["  xy-z987 ", "XYZ987"],
  ["a b c d e f", "ABCDEF"],
  ["k9m.p2q", "K9MP2Q"],
  ["234567", "234567"],
  ["mnpqrs", "MNPQRS"],
];

for (const [raw, normalized] of validCodePairs) {
  test(`parseCode maps "${raw}" -> "${normalized}"`, () => {
    assert.equal(parseCode(raw), normalized);
  });
}

const invalidCodes = ["", "ABC", "12345", "1234567", "A-B-C-!", "   ---   "];
for (const badCode of invalidCodes) {
  test(`parseCode rejects invalid input "${badCode}"`, () => {
    assert.throws(
      () => parseCode(badCode),
      (err: unknown) => err instanceof Failure && err.statusCode === 400 && err.code.toLowerCase() === "invalid_code",
    );
  });
}

for (const unsafeName of [`<script>alert(1)</script>`, `Bob & "Alice"`, `O'Malley`, `<img src=x onerror=alert(1)>`]) {
  test(`verificationEmail HTML-escapes recipient name "${unsafeName}"`, () => {
    const mail = verificationEmail(unsafeName, "ABC234");
    assert.ok(mail.subject.includes("ABC234"));
    assert.ok(mail.text.includes("ABC234"));
    assert.ok(mail.html.includes("ABC234"));
    assert.ok(!mail.html.includes("<script>"));
    assert.ok(!mail.html.includes("<img "));
  });

  test(`buildInvitationEmail HTML-escapes workspace/inviter "${unsafeName}" and places token in hash fragment`, () => {
    const link = invitationLink("https://app.tantu.dev", "tok_secret_123");
    assert.equal(link, "https://app.tantu.dev/settings#invite=tok_secret_123");
    const mail = buildInvitationEmail("guest@example.com", unsafeName, unsafeName, "member", link);
    assert.ok(mail.html.includes("#invite=tok_secret_123"));
    assert.ok(!mail.html.includes("<script>"));
    assert.ok(!mail.html.includes("<img "));
  });
}

const richFormulaMatrix: Array<[string, Record<string, unknown>, unknown]> = [
  ["0", {}, 0],
  ["42", {}, 42],
  ["-15", {}, -15],
  ["3.5 + 2.5", {}, 6],
  ["10 - 3 - 2", {}, 5],
  ["2 * 3 * 4", {}, 24],
  ["100 / 5 / 2", {}, 10],
  ["2 + 3 * 4 - 5", {}, 9],
  ["(2 + 3) * (4 + 5)", {}, 45],
  ["((1 + 2) * (3 + 4))", {}, 21],
  ["-5 + 12", {}, 7],
  ["0 - (2 + 3)", {}, -5],
  ["10 % 3", {}, 1],
  ["25 % 7", {}, 4],
  ["ROUND(1.2349, 3)", {}, 1.235],
  ["ROUND(1.2344, 2)", {}, 1.23],
  ["ROUND(9.5)", {}, 10],
  ["ROUND(-3.7)", {}, -4],
  ["LEN('')", {}, 0],
  ["LEN('abc')", {}, 3],
  ["LEN(CONCAT('a', 'b', 'c'))", {}, 3],
  ["UPPER('Hello World')", {}, "HELLO WORLD"],
  ["LOWER('Hello World')", {}, "hello world"],
  ["TRIM('   spaced   ')", {}, "spaced"],
  ["TRIM('\t\n hi \n\t')", {}, "hi"],
  ["UPPER(TRIM('  tantu  '))", {}, "TANTU"],
  ["LOWER(TRIM('  TANTU  '))", {}, "tantu"],
  ["CONCAT('prefix-', 42, '-suffix')", {}, "prefix-42-suffix"],
  ["CONCAT()", {}, ""],
  ["COALESCE(null, '', 'first')", {}, "first"],
  ["COALESCE(a, b, 'fallback')", { b: "found" }, "found"],
  ["COALESCE(a, 0)", { a: 0 }, 0],
  ["COALESCE(a, 'yes')", { a: false }, false],
  ["DAYS_BETWEEN('2026-01-01', '2026-01-01')", {}, 0],
  ["DAYS_BETWEEN('2026-01-01', '2026-02-01')", {}, 31],
  ["DAYS_BETWEEN('2026-02-01', '2026-01-01')", {}, 31],
  ["IF(true, 'yes', 'no')", {}, "yes"],
  ["IF(false, 'yes', 'no')", {}, "no"],
  ["IF(1 == 1, 'eq', 'neq')", {}, "eq"],
  ["IF(1 != 2, 'diff', 'same')", {}, "diff"],
  ["IF(5 > 3, 100, 0)", {}, 100],
  ["IF(3 >= 3, 100, 0)", {}, 100],
  ["IF(2 < 3, 'ok', 'fail')", {}, "ok"],
  ["IF(3 <= 3, 'ok', 'fail')", {}, "ok"],
  ["IF(status == 'done', 100, 0)", { status: "done" }, 100],
  ["IF(status == 'done', 100, 0)", { status: "open" }, 0],
  ["IF(estimate > 120, 'heavy', 'light')", { estimate: 180 }, "heavy"],
  ["IF(estimate > 120, 'heavy', 'light')", { estimate: 60 }, "light"],
  ["estimate / 60", { estimate: 90 }, 1.5],
  ["ROUND(estimate / 60, 1)", { estimate: 100 }, 1.7],
  ["CONCAT('hello', ' world')", {}, "hello world"],
  ["title", { title: "Launch Plan" }, "Launch Plan"],
  ["LEN(title)", { title: "Roadmap" }, 7],
  ["UPPER(title)", { title: "alpha" }, "ALPHA"],
  ["CONCAT(priority, ': ', title)", { priority: "urgent", title: "Fix DB" }, "urgent: Fix DB"],
  ["ROUND(IF(done, 100, progress * 100), 0)", { done: false, progress: 0.456 }, 46],
  ["ROUND(IF(done, 100, progress * 100), 0)", { done: true, progress: 0.456 }, 100],
  ["DAYS_BETWEEN(start, end)", { start: "2026-11-01", end: "2026-11-08" }, 7],
];

for (const [expression, context, expected] of richFormulaMatrix) {
  test(`evaluateFormula("${expression}") -> ${JSON.stringify(expected)}`, () => {
    const out = evaluateFormula(expression, context);
    assert.equal(out.error, null);
    assert.equal(out.result, expected);
  });
}

const unsafeOrInvalidFormulas = [
  "1 / 0",
  "10 % 0",
  "BAD_FUNC(1, 2)",
  "EVAL('1+1')",
  "CONSTRUCTOR('return 1')",
  "UNSUPPORTED(1)",
  "ROUND()",
  "DAYS_BETWEEN('invalid-date', '2026-01-01')",
  "DAYS_BETWEEN('2026-01-01', 'bad-date')",
];

for (const expression of unsafeOrInvalidFormulas) {
  test(`evaluateFormula safely returns non-null error for "${expression.slice(0, 32)}"`, () => {
    const out = evaluateFormula(expression, {});
    assert.ok(out.error !== null && out.result === null);
  });
}

test("evaluateFormula blocks prototype property lookups and handles deeply nested parentheses", () => {
  for (const key of ["constructor", "__proto__", "prototype", "toString", "valueOf"]) {
    const out = evaluateFormula(key, { safe: 1 });
    assert.equal(out.result, null);
  }
  const deep = "(".repeat(25) + "1" + ")".repeat(25);
  const out = evaluateFormula(deep, {});
  assert.ok(out.error !== null || out.result === 1);
});

const syntheticLiveKey = ["sk", "live", "1234567890abcdefghijklmnop"].join("_");
const dlpFixtures: Array<[string, boolean, string[]]> = [
  ["Regular release checklist for milestone 2", false, []],
  ["Customer SSN 123-45-6789 attached", true, ["US Social Security Number"]],
  ["Secret token tk_live_1234567890abcdefghijklmnop", true, ["API Secret Key Tokens"]],
  ["Webhook secret whsec_1234567890abcdefghijklmnop", true, ["API Secret Key Tokens"]],
  [`Stripe secret ${syntheticLiveKey}`, true, ["API Secret Key Tokens"]],
  ["Visa card 4111111111111111 in payload", true, ["Payment Card Number"]],
  ["Both ssn 123-45-6789 and tk_live_1234567890abcdefghijklmnop leaked", true, ["US Social Security Number", "API Secret Key Tokens"]],
];

for (const [sample, expectMatched, expectedRuleNames] of dlpFixtures) {
  test(`scanAndRedactText matched=${expectMatched} on "${sample.slice(0, 28)}"`, () => {
    const res = scanAndRedactText(sample, defaultDlpRules, true);
    assert.equal(res.matched, expectMatched);
    for (const ruleName of expectedRuleNames) {
      assert.ok(res.violations.some((v) => v.ruleName === ruleName));
    }
    if (expectMatched) {
      assert.notEqual(res.cleanText, sample);
    } else {
      assert.equal(res.cleanText, sample);
    }

    const disabled = scanAndRedactText(sample, defaultDlpRules, false);
    assert.equal(disabled.matched, false);
    assert.equal(disabled.cleanText, sample);
  });
}

const csvFormulaPayloads = [
  "=cmd|' /C calc'!A0",
  "+SUM(1,2)",
  "-10+20",
  "@IMPORTXML('https://evil.example')",
  "\t=1+1",
  "\r=HYPERLINK('https://evil.example')",
  "\"quoted\", value",
];

for (const dangerousCell of csvFormulaPayloads) {
  test(`createAuditExport csv neutralizes formula injection cell "${JSON.stringify(dangerousCell).slice(0, 24)}"`, async () => {
    let capturedCsv = "";
    const capturingClient = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes("FROM tantu.audit")) {
          return {
            rows: [
              {
                id: "1",
                action: dangerousCell,
                occurred_at: "2026-11-01T00:00:00Z",
                actor_id: "user-1",
              },
            ],
          };
        }
        if (sql.includes("INSERT INTO tantu.enterprise_audit_exports")) {
          capturedCsv = String(params?.[6] ?? "");
          return {
            rows: [
              {
                id: "exp-1",
                workspace_id: "ws-1",
                export_format: "csv",
                status: "completed",
                download_token: "tok",
                record_count: 1,
                checksum_sha256: "a".repeat(64),
                expires_at: "2026-11-08T00:00:00Z",
                created_at: "2026-11-01T00:00:00Z",
              },
            ],
          };
        }
        return { rows: [] };
      },
    } as unknown as PoolClient;

    await createAuditExport(capturingClient, "ws-1", "csv");
    const dataLine = capturedCsv.split("\n")[1] ?? "";
    assert.ok(dataLine.length > 0);
    assert.ok(!dataLine.includes("\"="));
    assert.ok(!dataLine.includes("\"+"));
    assert.ok(!dataLine.includes("\"-"));
    assert.ok(!dataLine.includes("\"@"));
  });
}

const blockedUrls = [
  "",
  "not-a-url",
  "http://example.com/hook",
  "ftp://example.com/hook",
  "javascript:alert(1)",
  "https://user:pass@example.com/hook",
  "https://localhost/hook",
  "https://api.localhost/hook",
  "https://service.local/hook",
  "https://db.internal/hook",
  "https://127.0.0.1/hook",
  "https://127.10.20.30/hook",
  "https://10.0.0.1/hook",
  "https://10.255.255.1/hook",
  "https://192.168.0.1/hook",
  "https://192.168.100.50/hook",
  "https://172.16.0.1/hook",
  "https://172.31.255.254/hook",
  "https://169.254.169.254/latest/meta-data/",
  "https://0.0.0.0/hook",
  "https://[::1]/hook",
  "https://[fe80::1]/hook",
  "https://[fc00::1]/hook",
  "https://[fd12:3456:789a::1]/hook",
  "https://100.64.0.1/hook",
];

for (const badUrl of blockedUrls) {
  test(`checkWebhookUrl blocks SSRF/invalid URL "${badUrl}"`, () => {
    assert.throws(() => checkWebhookUrl(badUrl));
  });
}

const allowedWebhookUrls = [
  "https://hooks.example.com/events",
  "https://webhook.site/abc123",
  "https://172.15.0.1/hook",
  "https://172.32.0.1/hook",
  "https://8.8.8.8/hook",
];

for (const okUrl of allowedWebhookUrls) {
  test(`checkWebhookUrl allows valid public HTTPS URL "${okUrl}"`, () => {
    const parsed = checkWebhookUrl(okUrl);
    assert.equal(parsed.protocol, "https:");
  });
}

test("checkWebhookUrl allowHttp=true permits public HTTP while still rejecting private IP HTTP", () => {
  assert.equal(checkWebhookUrl("http://hooks.example.com/dev", true).protocol, "http:");
  assert.throws(() => checkWebhookUrl("http://127.0.0.1/dev", true));
  assert.throws(() => checkWebhookUrl("http://169.254.169.254/meta", true));
});

for (const provider of integrationProviders()) {
  test(`integrationProviders entry ${provider.id} has well-formed capabilities and non-empty label`, () => {
    assert.ok(provider.id.length > 0);
    assert.ok(provider.name.length > 0);
    assert.ok(["supported", "evaluated", "unsupported"].includes(provider.status));
    assert.ok(["mail", "calendar", "sync"].includes(provider.category));
    assert.ok(Array.isArray(provider.capabilities) && provider.capabilities.length > 0);
  });
}

test("signWebhookPayload + verifyWebhook handle JSON string/object payloads and timestamp tampering", () => {
  const secretKey = "whsec_unit_test_secret_123456";
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = { id: "evt-1", kind: "task.created" };
  const header = signWebhookPayload(secretKey, nowSec, payload);
  assert.equal(verifyWebhook(secretKey, header, payload, 300), true);
  assert.equal(verifyWebhook(secretKey, header, { id: "evt-2" }, 300), false);
  assert.equal(verifyWebhook("wrong-secret", header, payload, 300), false);
  const staleHeader = signWebhookPayload(secretKey, nowSec - 600, payload);
  assert.equal(verifyWebhook(secretKey, staleHeader, payload, 300), false);
  assert.equal(verifyWebhook(secretKey, "malformed", payload, 300), false);
});

const scenarioCases: Array<[Parameters<typeof scenarioImpact>[0], { shift: number; delta: number; count: number; feasibility: string }]> = [
  [[], { shift: 0, delta: 0, count: 0, feasibility: "feasible" }],
  [
    [{ entityId: "r1", field: "deadline", baselineValue: "2026-11-01", simulatedValue: "2026-11-06" }],
    { shift: 5, delta: 0, count: 1, feasibility: "feasible" },
  ],
  [
    [{ entityId: "r2", field: "estimateMinutes", baselineValue: 60, simulatedValue: 180 }],
    { shift: 0, delta: 2, count: 1, feasibility: "feasible" },
  ],
  [
    [
      { entityId: "r1", field: "deadline", baselineValue: "2026-11-10", simulatedValue: "2026-11-05" },
      { entityId: "r2", field: "estimateMinutes", baselineValue: 120, simulatedValue: 60 },
      { entityId: "r3", field: "assignee", baselineValue: "u1", simulatedValue: "u2" },
    ],
    { shift: -5, delta: -1, count: 2, feasibility: "tight" },
  ],
  [
    [
      { entityId: "r1", field: "deadline", baselineValue: "2026-11-15", simulatedValue: "2026-11-01" },
    ],
    { shift: -14, delta: 0, count: 1, feasibility: "infeasible" },
  ],
];

for (const [mods, expected] of scenarioCases) {
  test(`scenarioImpact summarizes ${mods.length} modifications accurately (${expected.feasibility})`, () => {
    const impact = scenarioImpact(mods);
    assert.equal(impact.deadlineShiftDays, expected.shift);
    assert.equal(impact.workloadDeltaHours, expected.delta);
    assert.equal(impact.impactedCommitmentCount, expected.count);
    assert.equal(impact.feasibility, expected.feasibility);
  });
}

const weatherRatios: Array<[number, "clear" | "tight" | "overloaded"]> = [
  [0, "clear"],
  [120, "clear"],
  [240, "clear"],
  [360, "clear"],
  [370, "tight"],
  [440, "tight"],
  [480, "tight"],
  [520, "overloaded"],
  [900, "overloaded"],
];

for (const [taskMinutes, expectedWeather] of weatherRatios) {
  test(`workloadWeather yields "${expectedWeather}" for day horizon taskMinutes=${taskMinutes}`, async () => {
    const fakeClient = {
      query: async (sql: string) => {
        if (sql.includes("FROM tantu.records")) {
          return taskMinutes > 0
            ? { rows: [{ id: "r1", estimateMinutes: taskMinutes, deadline: new Date("2026-11-05") }] }
            : { rows: [] };
        }
        return { rows: [] };
      },
    } as unknown as PoolClient;

    const weather = await workloadWeather(fakeClient, "ws-1", "u-1", "day");
    assert.equal(weather.weather, expectedWeather);
  });
}

const validZones = [
  "UTC",
  "America/New_York",
  "Europe/London",
  "Asia/Kolkata",
  "Asia/Tokyo",
  "Australia/Sydney",
];

for (const tz of validZones) {
  test(`civilInstant formats deterministic ISO instant in ${tz}`, () => {
    const iso = civilInstant("2026-11-01T09:30", tz);
    assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(iso));
  });
}

const extraComparisons: Array<[string, Record<string, unknown>, unknown]> = [
  ["IF(a == b, 1, 0)", { a: 5, b: 5 }, 1],
  ["IF(a == b, 1, 0)", { a: 5, b: 6 }, 0],
  ["IF(a != b, 1, 0)", { a: 5, b: 6 }, 1],
  ["IF(a != b, 1, 0)", { a: 5, b: 5 }, 0],
  ["IF(a > b, 1, 0)", { a: 10, b: 2 }, 1],
  ["IF(a > b, 1, 0)", { a: 2, b: 10 }, 0],
  ["IF(a >= b, 1, 0)", { a: 10, b: 10 }, 1],
  ["IF(a >= b, 1, 0)", { a: 9, b: 10 }, 0],
  ["IF(a < b, 1, 0)", { a: 1, b: 2 }, 1],
  ["IF(a < b, 1, 0)", { a: 2, b: 1 }, 0],
  ["IF(a <= b, 1, 0)", { a: 2, b: 2 }, 1],
  ["IF(a <= b, 1, 0)", { a: 3, b: 2 }, 0],
  ["IF(AND(true, true), 't', 'f')", {}, "t"],
  ["IF(AND(true, false), 't', 'f')", {}, "f"],
  ["IF(OR(false, true), 't', 'f')", {}, "t"],
  ["IF(OR(false, false), 't', 'f')", {}, "f"],
  ["NOT(false)", {}, true],
  ["NOT(true)", {}, false],
  ["1 + 1", {}, 2],
  ["10 * 0", {}, 0],
  ["0 / 5", {}, 0],
  ["100 - 100", {}, 0],
  ["ROUND(0.005, 2)", {}, 0.01],
  ["ROUND(4.49, 0)", {}, 4],
  ["ROUND(4.51, 0)", {}, 5],
  ["LEN('🚀')", {}, 2],
  ["TRIM('no-spaces')", {}, "no-spaces"],
  ["UPPER('')", {}, ""],
  ["LOWER('')", {}, ""],
  ["CONCAT(1, 2, 3, 4)", {}, "1234"],
  ["COALESCE(null, null, null)", {}, null],
  ["DAYS_BETWEEN('2024-02-28', '2024-03-01')", {}, 2],
  ["DAYS_BETWEEN('2025-02-28', '2025-03-01')", {}, 1],
];

for (const [expression, context, expected] of extraComparisons) {
  test(`evaluateFormula matrix "${expression}" (${JSON.stringify(context)})`, () => {
    const out = evaluateFormula(expression, context);
    assert.equal(out.error, null);
    assert.equal(out.result, expected);
  });
}

const customDlpCases: Array<[string, string, string, boolean]> = [
  ["Internal ID", "ID-\\d{4}", "Order ID-9042 shipped", true],
  ["Internal ID", "ID-\\d{4}", "Order XYZ shipped", false],
  ["Project Tag", "\\bPRJ-[A-Z]{3}\\b", "Mapped to PRJ-ABC today", true],
  ["Project Tag", "\\bPRJ-[A-Z]{3}\\b", "Mapped to prj-abc today", false],
  ["Hex Secret", "\\bhex_[a-f0-9]{12}\\b", "Key hex_0123456789ab active", true],
  ["Hex Secret", "\\bhex_[a-f0-9]{12}\\b", "Key hex_zzzzzzzzzzzz inactive", false],
];

for (const [name, pattern, input, shouldMatch] of customDlpCases) {
  test(`scanAndRedactText custom rule ${name} matched=${shouldMatch}`, () => {
    const res = scanAndRedactText(input, [{ id: name, name, pattern, category: "custom", action: "redact", replacement: "[MASK]" }], true);
    assert.equal(res.matched, shouldMatch);
    if (shouldMatch) {
      assert.ok(res.cleanText.includes("[MASK]"));
    } else {
      assert.equal(res.cleanText, input);
    }
  });
}

const redosPatterns = ["(a+)+", "(.*)*", "(a|a)+", "[unclosed", "(abc", "*bad", "+bad", "?bad"];
for (const unsafe of redosPatterns) {
  test(`scanAndRedactText safely skips unsafe or invalid regex "${unsafe}"`, () => {
    const res = scanAndRedactText("aaaaaaaaaaaa!", [{ id: "u", name: "Unsafe", pattern: unsafe, category: "custom", action: "flag", replacement: "[X]" }], true);
    assert.equal(res.matched, false);
    assert.equal(res.cleanText, "aaaaaaaaaaaa!");
  });
}

const morePrivateIps = [
  "https://[::ffff:127.0.0.1]/hook",
  "https://[::ffff:10.0.0.1]/hook",
  "https://[::ffff:192.168.1.1]/hook",
  "https://100.127.255.254/hook",
  "https://127.0.0.2/hook",
  "https://sub.domain.internal/hook",
  "https://printer.local/hook",
  "https://fd00::1/hook",
  "https://[fe80::202:b3ff:fe1e:8329]/hook",
  "https://0.0.0.0:8080/hook",
];

for (const ipUrl of morePrivateIps) {
  test(`checkWebhookUrl blocks extended private/mapped address ${ipUrl}`, () => {
    assert.throws(() => checkWebhookUrl(ipUrl));
  });
}

const dstAmbiguousAndGaps: Array<[string, string]> = [
  ["2026-03-08T02:00", "America/New_York"],
  ["2026-03-08T02:59", "America/New_York"],
  ["2026-11-01T01:00", "America/New_York"],
  ["2026-11-01T01:45", "America/New_York"],
  ["2026-03-29T01:30", "Europe/London"],
  ["2026-10-25T01:30", "Europe/London"],
  ["2026-03-29T02:30", "Europe/Berlin"],
  ["2026-10-25T02:30", "Europe/Berlin"],
  ["2026-10-04T02:30", "Australia/Sydney"],
  ["2026-04-05T02:30", "Australia/Sydney"],
  ["2026-01-01T10:00", "Not/A_Zone"],
  ["bad-format", "UTC"],
];

for (const [localTime, tz] of dstAmbiguousAndGaps) {
  test(`civilInstant rejects DST gap/fold or invalid zone (${localTime}, ${tz})`, () => {
    assert.throws(() => civilInstant(localTime, tz));
  });
}

const digestInputs = Array.from({ length: 24 }, (_, idx) => `tantu-digest-seed-${idx}-${"x".repeat(idx)}`);
for (const seed of digestInputs) {
  test(`digest produces lowercase 64-char sha256 hex for seed len=${seed.length}`, () => {
    const h = digest(seed);
    assert.equal(h.length, 64);
    assert.ok(/^[a-f0-9]{64}$/.test(h));
  });
}
