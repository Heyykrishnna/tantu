import assert from "node:assert/strict";
import test from "node:test";
import type { PoolClient } from "pg";
import {
  defaultDlpRules,
  createAuditExport,
  scanAndRedactText,
} from "../src/modules/enterprise-governance/service.js";
import type { DlpRule } from "../src/modules/enterprise-governance/service.js";
import { evaluateFormula } from "../src/modules/kits-collaboration/service.js";

for (const [expr, ctx, expected, expectedType] of [
  ["1 + 2", {}, 3, "number"],
  ["10 - 4", {}, 6, "number"],
  ["6 * 7", {}, 42, "number"],
  ["15 / 4", {}, 3.75, "number"],
  ["17 % 5", {}, 2, "number"],
  ["(2 + 3) * 4", {}, 20, "number"],
  ["2 + 3 * 4", {}, 14, "number"],
  ["score * 2 + bonus", { score: 10, bonus: 5 }, 25, "number"],
  ["ROUND(3.14159, 2)", {}, 3.14, "number"],
  ["ROUND(3.5)", {}, 4, "number"],
  ["LEN('hello world')", {}, 11, "number"],
  ["DAYS_BETWEEN('2026-01-01', '2026-01-31')", {}, 30, "number"],
  ["DAYS_BETWEEN('2026-01-31', '2026-01-01')", {}, 30, "number"],
  ["UPPER('abc')", {}, "ABC", "string"],
  ["LOWER('XYZ')", {}, "xyz", "string"],
  ["TRIM('  hi  ')", {}, "hi", "string"],
  ["UPPER(TRIM('  sprint  '))", {}, "SPRINT", "string"],
  ["CONCAT('a', '-', 'b', '-', 1)", {}, "a-b-1", "string"],
  ["CONCAT(UPPER(TRIM(' hi ')), '!')", {}, "HI!", "string"],
  ["COALESCE('', null, 'fallback', 'later')", {}, "fallback", "string"],
  ["COALESCE(missingVar, 'default')", {}, "default", "string"],
  ["IF(5 >= 5, 'ok', 'no')", {}, "ok", "string"],
  ["IF(3 > 5, 'ok', 'no')", {}, "no", "string"],
  ["IF(AND(score >= 80, active == true), 'pass', 'fail')", { score: 85, active: true }, "pass", "string"],
  ["IF(OR(role == 'owner', role == 'admin'), true, false)", { role: "admin" }, true, "boolean"],
  ["NOT(false)", {}, true, "boolean"],
  ["10 == 10", {}, true, "boolean"],
  ["10 != 11", {}, true, "boolean"],
  ["4 < 9", {}, true, "boolean"],
  ["9 <= 9", {}, true, "boolean"],
  ["", {}, null, "null"],
  ["null", {}, null, "null"],
  ["missingField", {}, null, "null"],
] as const) {
  test(`evaluateFormula evaluates ${JSON.stringify(expr)} accurately`, () => {
    const res = evaluateFormula(expr, ctx);
    assert.equal(res.error, null);
    assert.equal(res.result, expected);
    assert.equal(res.evaluatedType, expectedType);
  });
}

for (const [badExpr, messagePart] of [
  ["5 / 0", "Division by zero"],
  ["5 % 0", "Division by zero"],
  ["UNKNOWN_FN(1)", "Unsupported formula function"],
  ["ROUND('nan')", "numeric"],
  ["DAYS_BETWEEN('bad-date', '2026-01-01')", "Invalid date"],
  ["IF(true, 1)", "IF requires"],
  ["(".repeat(22) + "1" + ")".repeat(22), "nesting depth"],
] as const) {
  test(`evaluateFormula safely returns structured error for ${badExpr.slice(0, 24)}`, () => {
    const res = evaluateFormula(badExpr);
    assert.equal(res.result, null);
    assert.equal(res.evaluatedType, "null");
    assert.ok(res.error && res.error.includes(messagePart), String(res.error));
  });
}

test("evaluateFormula splits quoted commas correctly without splitting inside literals", () => {
  const res = evaluateFormula('CONCAT("a, b", " + ", \'c, d\')');
  assert.equal(res.error, null);
  assert.equal(res.result, "a, b + c, d");
});

for (const unsafeRule of [
  { id: "r1", name: "empty", pattern: "", category: "custom", action: "redact", replacement: "[X]" },
  { id: "r2", name: "empty-match", pattern: "a*", category: "custom", action: "redact", replacement: "[X]" },
  { id: "r3", name: "redos-plus", pattern: "(a+)+", category: "custom", action: "redact", replacement: "[X]" },
  { id: "r4", name: "redos-star", pattern: "(.*)*b", category: "custom", action: "redact", replacement: "[X]" },
  { id: "r5", name: "too-long", pattern: "a".repeat(305), category: "custom", action: "redact", replacement: "[X]" },
  { id: "r6", name: "bad-syntax", pattern: "[unclosed", category: "custom", action: "redact", replacement: "[X]" },
] as DlpRule[]) {
  test(`scanAndRedactText safely skips empty/ReDoS/invalid rule ${unsafeRule.id}`, () => {
    const out = scanAndRedactText("aaaaaab hello", [unsafeRule], true);
    assert.equal(out.matched, false);
    assert.equal(out.cleanText, "aaaaaab hello");
    assert.equal(out.violations.length, 0);
  });
}

for (const [text, expectMatched, expectRedacted] of [
  ["SSN 987-65-4321", true, "[REDACTED:SSN]"],
  ["Visa 4111111111111111", true, "[REDACTED:CARD]"],
  ["MC 5500005555555559", true, "[REDACTED:CARD]"],
  ["Amex 340000000000009", true, "[REDACTED:CARD]"],
  ["Key tk_live_AbCdEf1234567890", true, "[REDACTED:SECRET]"],
  ["Hook whsec_AbCdEf1234567890", true, "[REDACTED:SECRET]"],
  [`Stripe ${["sk", "live", "AbCdEf1234567890"].join("_")}`, true, "[REDACTED:SECRET]"],
  ["Normal engineering ticket 123-4567", false, "Normal engineering ticket 123-4567"],
] as const) {
  test(`DEFAULT_DLP_RULES scans ${text.slice(0, 18)} -> matched=${expectMatched}`, () => {
    const out = scanAndRedactText(text, defaultDlpRules, true);
    assert.equal(out.matched, expectMatched);
    assert.ok(out.cleanText.includes(expectRedacted));
  });
}

test("scanAndRedactText supports flag-only mode without altering text", () => {
  const flagRule: DlpRule = {
    id: "flag-only",
    name: "Internal Codename",
    pattern: "\\bTitan\\b",
    category: "custom",
    action: "flag",
    replacement: "[X]",
  };
  const out = scanAndRedactText("Project Titan status", [flagRule], true);
  assert.equal(out.matched, true);
  assert.equal(out.cleanText, "Project Titan status");
  assert.equal(out.violations.length, 1);
});

for (const formulaPayload of [
  "=CMD()",
  "+SUM(A1:A2)",
  "-1+1",
  "@HYPERLINK(\"x\")",
  "\t=evil",
  'has "quotes" inside',
]) {
  test(`createAuditExport CSV neutralizes dangerous formula/quote cell ${JSON.stringify(formulaPayload)}`, async () => {
    let capturedPayload = "";
    const fakeClient = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes("FROM tantu.audit")) {
          return {
            rows: [
              {
                id: "evt-1",
                action: formulaPayload,
                occurred_at: "2026-11-01T00:00:00Z",
                actor_id: "actor-1",
              },
            ],
          };
        }
        if (sql.includes("INSERT INTO tantu.enterprise_audit_exports")) {
          capturedPayload = String(params?.[6] ?? "");
          return {
            rows: [
              {
                id: "exp-1",
                workspace_id: "ws-1",
                export_format: "csv",
                status: "completed",
                download_token: String(params?.[1] ?? ""),
                record_count: 1,
                checksum_sha256: String(params?.[3] ?? ""),
                expires_at: String(params?.[4] ?? ""),
                created_at: "2026-11-01T00:00:00Z",
              },
            ],
          };
        }
        return { rows: [] };
      },
    } as unknown as PoolClient;

    await createAuditExport(fakeClient, "ws-1", "csv");
    const dataLine = capturedPayload.split("\n")[1] ?? "";
    if (/^[=+\-@\t\r]/.test(formulaPayload)) {
      assert.ok(dataLine.includes(`"'${formulaPayload.replace(/"/g, '""')}"`), dataLine);
    } else {
      assert.ok(dataLine.includes(`"${formulaPayload.replace(/"/g, '""')}"`), dataLine);
    }
  });
}
