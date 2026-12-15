import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const repoRoot = resolve(import.meta.dirname, "../..");
const openApiRaw = readFileSync(resolve(repoRoot, "contracts/l1a.openapi.json"), "utf8");
const openApi = JSON.parse(openApiRaw) as {
  openapi: string;
  components?: { securitySchemes?: Record<string, unknown> };
  paths: Record<string, Record<string, {
    security?: Array<Record<string, unknown>>;
    parameters?: Array<{ name: string; in: string; required?: boolean }>;
    requestBody?: { content?: Record<string, unknown> };
    responses?: Record<string, unknown>;
  }>>;
};

const navigationTs = readFileSync(resolve(repoRoot, "frontend/lib/navigation.ts"), "utf8");
const workspaceRoutesSpec = readFileSync(resolve(repoRoot, "discovery/test/workspace-routes.spec.ts"), "utf8");
const frontendContractsTs = readFileSync(resolve(repoRoot, "frontend/lib/contracts.ts"), "utf8");
const frontendApiTs = readFileSync(resolve(repoRoot, "frontend/lib/api.ts"), "utf8");

test("OpenAPI contract declares 3.1 spec, sessionCookie security scheme, and retryable error envelope", () => {
  assert.ok(openApi.openapi.startsWith("3.1"));
  assert.ok(openApi.components?.securitySchemes?.sessionCookie);
  assert.ok(Object.keys(openApi.paths).length >= 70);
  assert.ok(openApiRaw.includes('"retryable"'));
});

test("Generated TypeScript frontend contracts declare CanonicalRecord and ApiError retryable", () => {
  assert.ok(frontendContractsTs.includes("export interface CanonicalRecord"));
  assert.ok(frontendContractsTs.includes("export interface RecordInput"));
  assert.ok(frontendApiTs.includes("readonly retryable: boolean"));
});

const mutatingMethods = ["post", "put", "patch", "delete"] as const;
const anonymousAuthExceptions = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/signup/start",
  "/api/v1/auth/signup/verify",
  "/api/v1/auth/signup/resend",
  "/api/v1/invitations/preview",
]);

const workspacePrefixes = [
  "/decisions",
  "/context-graph",
  "/context-graph/edges",
  "/planning/daily-plan",
  "/planning/daily-plan/apply",
  "/planning/workload-weather",
  "/kits",
  "/formulas/evaluate",
  "/synced-blocks",
  "/ai/settings",
  "/meetings/briefs",
  "/api-keys",
  "/webhooks",
  "/integrations/providers",
  "/enterprise-policy",
  "/dlp/scan",
  "/dlp/logs",
  "/audit-exports",
  "/operating-model/evaluation",
  "/exposure/preview",
  "/exposure/previews",
  "/handovers",
  "/freshness",
  "/scenarios",
  "/attention-budget",
  "/capture",
  "/promises",
  "/promises/people",
  "/rules",
  "/search",
  "/archives",
  "/quotas",
  "/preferences",
  "/export",
  "/import",
  "/slos",
  "/launch-readiness",
];

for (const suffix of workspacePrefixes) {
  const fullPath = `/api/v1/workspaces/{workspaceId}${suffix}`;
  test(`OpenAPI spec includes workspace endpoint ${fullPath} with security and CSRF headers`, () => {
    const entry = openApi.paths[fullPath];
    assert.ok(entry, `Missing path ${fullPath}`);
    for (const method of Object.keys(entry)) {
      const op = entry[method];
      assert.ok(op?.responses?.["200"] || op?.responses?.["201"], `Missing success response for ${method} ${fullPath}`);
      if (mutatingMethods.includes(method as (typeof mutatingMethods)[number]) && !anonymousAuthExceptions.has(fullPath)) {
        const hasCsrfHeader = op?.parameters?.some((p) => p.in === "header" && p.name.toLowerCase() === "x-csrf-token");
        assert.ok(hasCsrfHeader, `Missing x-csrf-token header parameter on ${method} ${fullPath}`);
      }
    }
  });
}

const frontendViews = [
  "tasks",
  "pages",
  "capture",
  "promises",
  "decisions",
  "graph",
  "planning",
  "kits",
  "meetings",
  "integrations",
  "enterprise",
  "discovery",
  "projects",
  "calendar",
  "mail",
  "collections",
  "rules",
  "activity",
  "settings",
  "operations",
];

for (const view of frontendViews) {
  test(`workspaceView "${view}" is declared in frontend/lib/navigation.ts`, () => {
    assert.ok(navigationTs.includes(`"${view}"`));
  });
}

for (const view of frontendViews) {
  test(`workspace route "${view}" is covered in workspace-routes.spec.ts`, () => {
    assert.ok(workspaceRoutesSpec.includes(`"${view}"`));
  });
}

const authEndpoints = [
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/signup/start",
  "/api/v1/auth/signup/verify",
  "/api/v1/auth/signup/resend",
  "/api/v1/auth/session",
  "/api/v1/auth/logout",
  "/api/v1/auth/logout-all",
];

for (const authPath of authEndpoints) {
  test(`OpenAPI spec includes auth endpoint ${authPath}`, () => {
    assert.ok(openApi.paths[authPath], `Missing auth endpoint ${authPath}`);
  });
}
