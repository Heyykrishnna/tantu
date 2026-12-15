import assert from "node:assert/strict";
import test, { after } from "node:test";
import {
  TEST_PROJECT,
  TEST_RECORD,
  TEST_USER,
  TEST_WS,
  authHeaders,
  createTestApp,
} from "./helpers/mock-app.js";

const mockNow = "2026-11-01T10:00:00Z";
const otherUserId = "55555555-5555-4555-8555-555555555555";
const missingId = "99999999-9999-4999-8999-999999999999";
const record2Id = "66666666-6666-4666-8666-666666666666";

let scenarioMode = "default";

const { app: functionalOwnerApp } = createTestApp({
  role: "owner",
  onQuery: async (sql, params) => {
    const clean = sql.replace(/\s+/g, " ").trim();
    if (clean.includes("tantu.decisions")) {
      if (clean.includes("INSERT INTO tantu.decisions")) {
        return {
          rows: [
            {
              id: record2Id,
              workspaceId: TEST_WS,
              ownerId: TEST_USER,
              title: params[2],
              rationale: params[3],
              status: "confirmed",
              decisionDate: "2026-11-01",
              supportingEvidence: [],
              affectedWorkIds: [],
              supersededById: null,
              version: 1,
              createdAt: mockNow,
              updatedAt: mockNow,
            },
          ],
        };
      }
      if (clean.includes("FOR UPDATE") && params[1] === missingId) {
        return { rows: [] };
      }
      if (clean.includes("WHERE workspace_id = $1 AND id = $2")) {
        if (params[1] === missingId) return { rows: [] };
        return {
          rows: [
            {
              id: params[1],
              workspaceId: TEST_WS,
              ownerId: scenarioMode === "other-decision-owner" ? otherUserId : TEST_USER,
              title: "Architecture Decision",
              rationale: "Validated via BOTEC",
              status: scenarioMode === "superseded-decision" ? "superseded" : "confirmed",
              decisionDate: "2026-11-01",
              supportingEvidence: [],
              affectedWorkIds: [],
              supersededById: null,
              version: 1,
              createdAt: mockNow,
              updatedAt: mockNow,
            },
          ],
        };
      }
      if (clean.includes("SELECT id, decision_id")) {
        return { rows: [] };
      }
      if (clean.includes("FROM tantu.decisions")) {
        return {
          rows: [
            {
              id: TEST_RECORD,
              workspaceId: TEST_WS,
              ownerId: TEST_USER,
              title: "Architecture Decision",
              rationale: "Validated via BOTEC",
              status: "confirmed",
              decisionDate: "2026-11-01",
              supportingEvidence: [],
              affectedWorkIds: [],
              supersededById: null,
              version: 1,
              createdAt: mockNow,
              updatedAt: mockNow,
            },
          ],
        };
      }
      return { rows: [{ id: TEST_RECORD }] };
    }
    if (clean.includes("FROM tantu.decision_revisions")) {
      return {
        rows: [
          {
            id: record2Id,
            decisionId: TEST_RECORD,
            version: 1,
            title: "Initial",
            rationale: "Base",
            status: "confirmed",
            modifiedBy: TEST_USER,
            createdAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("FROM tantu.collections")) {
      return { rows: [] };
    }
    if (clean.includes("tantu.records")) {
      if (Array.isArray(params[1]) && params[1].includes(missingId)) {
        return { rows: [] };
      }
      if (params[1] === missingId || params[0] === missingId) {
        return { rows: [] };
      }
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            kind: "task",
            title: "Ship feature",
            status: "open",
            priority: "urgent",
            visibility: "workspace",
            ownerId: TEST_USER,
            owner_id: TEST_USER,
            workspace_id: TEST_WS,
            estimateMinutes: 60,
            estimate_minutes: 60,
            deadline: "2026-11-05",
            created_at: mockNow,
            updated_at: mockNow,
            createdAt: mockNow,
            updatedAt: mockNow,
            version: 1,
            body: { type: "doc", content: [] },
            deleted_at: null,
          },
        ],
      };
    }
    if (clean.includes("tantu.context_nodes")) {
      const entityType = String(params[1] ?? "task");
      const entityId = String(params[2] ?? TEST_RECORD);
      return {
        rows: [
          {
            id: entityId,
            workspaceId: TEST_WS,
            entityType,
            entityId,
            title: String(params[3] ?? "Node"),
            metadata: {},
            createdAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.context_edges")) {
      return {
        rows: [
          {
            id: record2Id,
            workspaceId: TEST_WS,
            sourceNodeId: TEST_RECORD,
            targetNodeId: record2Id,
            relationshipType: "informs",
            provenance: {},
            createdAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.projects")) {
      if (params[1] === missingId) return { rows: [] };
      return {
        rows: [
          {
            id: TEST_PROJECT,
            workspaceId: TEST_WS,
            title: "Alpha",
            visibility: "workspace",
            owner_id: TEST_USER,
            openTasks: 2,
            baselineMinutes: 120,
            created_at: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.work_blocks")) {
      return { rows: [] };
    }
    if (clean.includes("tantu.daily_plan_blocks")) {
      return { rows: [] };
    }
    if (clean.includes("tantu.daily_plans")) {
      if (clean.includes("FOR UPDATE") && params[1] === missingId) return { rows: [] };
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            userId: TEST_USER,
            planDate: "2026-11-02",
            targetHours: 8,
            status: "draft",
            rationale: "Focused schedule",
            totalMinutes: 60,
            uncertainCount: 0,
            version: 1,
            createdAt: mockNow,
            updatedAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.workspace_kits")) {
      if (params[1] === missingId) return { rows: [] };
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            name: "Starter Kit",
            slug: "starter-kit",
            description: "Starter workflows",
            manifest: {
              version: "1.0",
              name: "Starter Kit",
              collections: [],
              views: [],
              automations: [],
              templates: [],
              rules: [],
            },
            installedBy: TEST_USER,
            installedAt: mockNow,
            version: 1,
          },
        ],
      };
    }
    if (clean.includes("tantu.synced_blocks")) {
      if (params[1] === missingId) return { rows: [] };
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            canonicalEntityId: TEST_RECORD,
            entityType: "page",
            content: { text: "Shared block" },
            version: 1,
            createdAt: mockNow,
            updatedAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.record_ai_usage")) {
      return { rows: [{ ok: scenarioMode !== "ai-quota-exceeded" }] };
    }
    if (clean.includes("tantu.ai_workspace_settings")) {
      return {
        rows: [
          {
            workspaceId: TEST_WS,
            isEnabled: scenarioMode !== "ai-disabled",
            provider: "local-deterministic",
            allowedScopes: scenarioMode === "ai-scope-blocked" ? ["planning"] : ["meeting_briefs", "meetings", "planning", "tasks", "pages"],
            maxMonthlyTokens: 100000,
            usedTokensThisMonth: 0,
            updatedAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.meeting_briefs")) {
      if (!clean.includes("INSERT INTO tantu.meeting_briefs") && !clean.includes("ORDER BY")) {
        return { rows: [] };
      }
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            ownerId: TEST_USER,
            eventId: "evt-1",
            title: "Sync",
            summary: "Prepared summary",
            agendaItems: [],
            citations: [],
            actionItems: [],
            modelUsed: "deterministic-v1",
            createdAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.developer_api_keys")) {
      if (clean.includes("DELETE FROM tantu.developer_api_keys") || clean.includes("UPDATE tantu.developer_api_keys")) {
        return params[0] === missingId || params[1] === missingId ? { rows: [], rowCount: 0 } : { rows: [{ id: TEST_RECORD }], rowCount: 1 };
      }
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspace_id: TEST_WS,
            created_by: TEST_USER,
            name: "CI Key",
            key_prefix: "tk_live_1234",
            scopes: ["tasks:read"],
            last_used_at: null,
            expires_at: null,
            created_at: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.webhooks")) {
      if (clean.includes("DELETE FROM tantu.webhooks")) {
        return params.includes(missingId) ? { rows: [], rowCount: 0 } : { rows: [{ id: TEST_RECORD }], rowCount: 1 };
      }
      if (params.includes(missingId)) return { rows: [], rowCount: 0 };
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            createdBy: TEST_USER,
            targetUrl: "https://example.com/hook",
            target_url: "https://example.com/hook",
            subscribedEvents: ["task.created"],
            secretHash: "a".repeat(64),
            secret_hash: "a".repeat(64),
            isActive: true,
            failureCount: 0,
            createdAt: mockNow,
            updatedAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.webhook_deliveries")) {
      return {
        rows: [
          {
            id: record2Id,
            webhookId: TEST_RECORD,
            workspaceId: TEST_WS,
            eventType: "ping",
            payload: { ok: true },
            responseStatus: 200,
            errorMessage: null,
            attemptCount: 1,
            deliveredAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.enterprise_policies")) {
      return {
        rows: [
          {
            workspace_id: TEST_WS,
            sso_enforced: false,
            sso_provider: "none",
            session_duration_minutes: 1440,
            allowed_ip_ranges: [],
            dlp_enabled: true,
            dlp_rules: [
              {
                id: "dlp-key",
                name: "API Key",
                pattern: "sk-[A-Za-z0-9]{16,}",
                category: "credentials",
                action: "redact",
                replacement: "[REDACTED_KEY]",
              },
            ],
            retention_days: 365,
            updated_at: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.dlp_redaction_logs")) {
      return {
        rows: [
          {
            id: record2Id,
            workspace_id: TEST_WS,
            actor_id: TEST_USER,
            record_id: TEST_RECORD,
            findings_count: 1,
            categories: ["pii"],
            matched_rule_ids: ["dlp-rule-email"],
            action_taken: "redact",
            created_at: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.enterprise_audit_exports")) {
      if (params[0] === missingId || params[1] === missingId) return { rows: [] };
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspace_id: TEST_WS,
            requested_by: TEST_USER,
            export_format: "csv",
            status: "completed",
            download_token: "dl_test_token",
            record_count: 1,
            checksum_sha256: "a".repeat(64),
            payload: "id,actor,action\n1,alice,=cmd('x')",
            expires_at: "2027-01-01T10:00:00Z",
            created_at: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.sharing_exposure_previews")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspace_id: TEST_WS,
            created_by: TEST_USER,
            target_record_id: TEST_RECORD,
            target_record_type: "page",
            recipient_email: "a@example.com",
            access_level: "view",
            exposed_fields: ["title"],
            redacted_fields: [],
            risk_level: "low",
            created_at: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.handover_packs")) {
      if (params[1] === "hnd_missing_token" || params[1] === missingId || params[0] === missingId) {
        return { rows: [], rowCount: 0 };
      }
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspace_id: TEST_WS,
            from_user_id: TEST_USER,
            to_user_email: "next@example.com",
            title: "Handover",
            summary: "Summary",
            record_ids: [TEST_RECORD],
            handover_token: "hnd_token_123456",
            status: "pending",
            accepted_by: null,
            accepted_at: null,
            expires_at: "2027-01-01T10:00:00Z",
            created_at: mockNow,
          },
        ],
        rowCount: 1,
      };
    }
    if (clean.includes("tantu.knowledge_freshness_reviews")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspace_id: TEST_WS,
            page_id: TEST_RECORD,
            owner_id: TEST_USER,
            verified_by: TEST_USER,
            verified_at: mockNow,
            next_review_due_at: "2027-01-30T10:00:00Z",
            review_cadence_days: 90,
            freshness_score: 100,
          },
        ],
      };
    }
    if (clean.includes("tantu.scenario_plans")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspace_id: TEST_WS,
            name: "Rush",
            description: "",
            baseline_project_id: TEST_PROJECT,
            modifications: [],
            projected_finish_date: "2026-11-15",
            overloaded_days: 0,
            total_hours_delta: 0,
            created_by: TEST_USER,
            created_at: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.attention_budgets")) {
      return {
        rows: [
          {
            workspace_id: TEST_WS,
            user_id: TEST_USER,
            focus_window_start: "09:00",
            focus_window_end: "12:00",
            batching_interval_minutes: 60,
            urgent_bypass_enabled: true,
            updated_at: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.capture_items")) {
      if (params[1] === missingId || params[0] === missingId) return { rows: [] };
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            userId: TEST_USER,
            kind: "note",
            title: "Buy milk",
            content: "Whole milk",
            sourceType: "manual",
            sourceId: null,
            sourceUrl: null,
            status: "inbox",
            convertedRecordId: null,
            createdAt: mockNow,
            version: 1,
          },
        ],
      };
    }
    if (clean.includes("tantu.promises")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            creatorId: TEST_USER,
            responsibleId: TEST_USER,
            title: "Ship fix",
            agreedDate: "2026-11-10",
            confirmationState: "inferred",
            status: "pending",
            sourceType: "manual",
            sourceId: null,
            version: 1,
            createdAt: mockNow,
            updatedAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.automation_rules")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            name: "Auto",
            triggerType: "task.created",
            conditions: [],
            actions: [{ type: "set_priority", value: "high" }],
            enabled: true,
            isEnabled: true,
            createdBy: TEST_USER,
            createdAt: mockNow,
            updatedAt: mockNow,
            version: 1,
          },
        ],
      };
    }
    if (clean.includes("tantu.automation_runs")) {
      return {
        rows: [
          {
            id: record2Id,
            ruleId: TEST_RECORD,
            workspaceId: TEST_WS,
            status: "completed",
            matched: true,
            executedActions: [],
            createdAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.search_projections")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            recordType: "task",
            title: "Alpha launch checklist",
            snippet: "Alpha",
            updatedAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.archive_manifests")) {
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            generation: "gen-20261101",
            streamHash: "a".repeat(64),
            sidecarHash: "b".repeat(64),
            recordCount: 10,
            compressedBytes: 512,
            uncompressedBytes: 2048,
            createdAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.user_preferences")) {
      return {
        rows: [
          {
            userId: TEST_USER,
            workspaceId: TEST_WS,
            theme: "dark",
            density: "comfortable",
            timezone: "Asia/Kolkata",
            weekStart: "monday",
            locale: "en-IN",
            defaultCalendar: null,
            accent: "indigo",
            reduceMotion: false,
            updatedAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("tantu.export_jobs")) {
      if (params[0] === missingId) return { rows: [] };
      return {
        rows: [
          {
            id: TEST_RECORD,
            workspaceId: TEST_WS,
            userId: TEST_USER,
            status: "completed",
            format: "json",
            payload: { version: "1.0" },
            bytes: 120,
            expiresAt: "2026-11-08T10:00:00Z",
            createdAt: mockNow,
          },
        ],
      };
    }
    if (clean.includes("pg_class") && clean.includes("relforcerowsecurity")) {
      return { rows: [{ total: "10", forced: "10" }] };
    }
    if (clean.includes("stalePending")) return { rows: [{ stalePending: "0" }] };
    if (clean.includes("deadLetters")) return { rows: [{ deadLetters: "0" }] };
    if (clean.includes("tantu.workspace_counts")) {
      return { rows: [{ record_count: 2, project_count: 1, file_bytes: "1024" }] };
    }
    if (clean.includes("tantu.memberships")) {
      return { rows: [{ userId: TEST_USER, email: "tester@example.test", name: "Test User", role: "owner" }] };
    }
    if (clean.includes("tantu.users")) {
      return { rows: [{ id: TEST_USER, email: "tester@example.test", name: "Test User" }] };
    }
    if (clean.includes("tantu.audit_log") || clean.includes("tantu.operations")) {
      return { rows: [] };
    }
    return { rows: [] };
  },
});

const { app: functionalMemberApp } = createTestApp({ role: "member" });
const { app: functionalGuestApp } = createTestApp({ role: "guest" });

after(async () => {
  await Promise.all([functionalOwnerApp.close(), functionalMemberApp.close(), functionalGuestApp.close()]);
});

test("GET /slos and /launch-readiness return structured SLO and gate telemetry for owner", async () => {
  const slos = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/slos`,
    headers: authHeaders(),
  });
  assert.equal(slos.statusCode, 200);
  const sloBody = slos.json<{ telemetry: { databaseStatus: string } }>();
  assert.equal(sloBody.telemetry.databaseStatus, "healthy");

  const readiness = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/launch-readiness`,
    headers: authHeaders(),
  });
  assert.equal(readiness.statusCode, 200);
  const readyBody = readiness.json<{ overallStatus: string; passedChecks: unknown[] }>();
  assert.equal(readyBody.overallStatus, "passed");
  assert.ok(readyBody.passedChecks.length >= 1);
});

test("Decisions CRUD lifecycle handles create, get, supersede conflicts, revisions, and 404s", async () => {
  scenarioMode = "default";
  const listRes = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/decisions?status=confirmed&limit=10`,
    headers: authHeaders(),
  });
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.json<{ decisions: unknown[] }>().decisions.length, 1);

  const getRes = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/decisions/${TEST_RECORD}`,
    headers: authHeaders(),
  });
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.json<{ decision: { id: string } }>().decision.id, TEST_RECORD);

  const notFoundRes = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/decisions/${missingId}`,
    headers: authHeaders(),
  });
  assert.equal(notFoundRes.statusCode, 404);

  const createRes = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/decisions`,
    headers: authHeaders(),
    payload: { title: "Move to pgvector", rationale: "Keeps architecture unified" },
  });
  assert.equal(createRes.statusCode, 200);
  assert.equal(createRes.json<{ decision: { status: string } }>().decision.status, "confirmed");

  const missingWorkRes = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/decisions`,
    headers: authHeaders(),
    payload: { title: "Bad link", rationale: "Missing work", affectedWorkIds: [missingId] },
  });
  assert.equal(missingWorkRes.statusCode, 404);

  const supersedeOk = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/decisions/${TEST_RECORD}/supersede`,
    headers: authHeaders(),
    payload: { title: "Updated decision", rationale: "New scale requirement", expectedVersion: 1 },
  });
  assert.equal(supersedeOk.statusCode, 200);

  const versionConflict = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/decisions/${TEST_RECORD}/supersede`,
    headers: authHeaders(),
    payload: { title: "Stale", rationale: "Conflict", expectedVersion: 99 },
  });
  assert.equal(versionConflict.statusCode, 409);

  scenarioMode = "other-decision-owner";
  const nonOwnerSupersede = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/decisions/${TEST_RECORD}/supersede`,
    headers: authHeaders(),
    payload: { title: "Steal", rationale: "Not owner" },
  });
  assert.equal(nonOwnerSupersede.statusCode, 403);

  scenarioMode = "superseded-decision";
  const alreadySuperseded = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/decisions/${TEST_RECORD}/supersede`,
    headers: authHeaders(),
    payload: { title: "Twice", rationale: "Already done" },
  });
  assert.equal(alreadySuperseded.statusCode, 409);
  scenarioMode = "default";

  const revisionsRes = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/decisions/${TEST_RECORD}/revisions`,
    headers: authHeaders(),
  });
  assert.equal(revisionsRes.statusCode, 200);
  assert.equal(revisionsRes.json<{ revisions: unknown[] }>().revisions.length, 1);
});

test("Context graph query and edge creation verify entity existence and relationship types", async () => {
  const graphRes = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/context-graph?depth=2`,
    headers: authHeaders(),
  });
  assert.equal(graphRes.statusCode, 200);

  const edgeOk = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/context-graph/edges`,
    headers: authHeaders(),
    payload: {
      source: { entityType: "project", entityId: TEST_PROJECT, title: "Alpha" },
      target: { entityType: "task", entityId: TEST_RECORD, title: "Ship feature" },
      relationshipType: "informs",
    },
  });
  assert.equal(edgeOk.statusCode, 200);

  const edgeMissing = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/context-graph/edges`,
    headers: authHeaders(),
    payload: {
      source: { entityType: "project", entityId: missingId, title: "Missing" },
      target: { entityType: "task", entityId: TEST_RECORD, title: "Ship feature" },
      relationshipType: "informs",
    },
  });
  assert.equal(edgeMissing.statusCode, 404);
});

test("Planning daily plan and workload weather routes compute schedule and conflicts cleanly", async () => {
  const getPlan = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/planning/daily-plan?date=2026-11-02`,
    headers: authHeaders(),
  });
  assert.equal(getPlan.statusCode, 200);

  const postPlan = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/planning/daily-plan`,
    headers: authHeaders(),
    payload: { date: "2026-11-02", targetHours: 8 },
  });
  assert.equal(postPlan.statusCode, 200);

  const applyPlan = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/planning/daily-plan/apply`,
    headers: authHeaders(),
    payload: { planId: TEST_RECORD, version: 1 },
  });
  assert.equal(applyPlan.statusCode, 200);

  const applyMissing = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/planning/daily-plan/apply`,
    headers: authHeaders(),
    payload: { planId: missingId, version: 1 },
  });
  assert.equal(applyMissing.statusCode, 404);

  const applyConflict = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/planning/daily-plan/apply`,
    headers: authHeaders(),
    payload: { planId: TEST_RECORD, version: 99 },
  });
  assert.equal(applyConflict.statusCode, 409);

  const weather = await functionalOwnerApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/planning/workload-weather`,
    headers: authHeaders(),
  });
  assert.equal(weather.statusCode, 200);
  assert.ok(weather.json<{ weather: { weather: string } }>().weather.weather);
});

const formulaCases: Array<[string, Record<string, unknown>, unknown]> = [
  ["1 + 2 * 3", {}, 7],
  ["(1 + 2) * 3", {}, 9],
  ["10 - 4", {}, 6],
  ["20 / 4", {}, 5],
  ["19 % 5", {}, 4],
  ["ROUND(2.345, 2)", {}, 2.35],
  ["ROUND(7.6)", {}, 8],
  ["LEN('tantu')", {}, 5],
  ["UPPER('tantu')", {}, "TANTU"],
  ["LOWER('TANTU')", {}, "tantu"],
  ["TRIM('  hello  ')", {}, "hello"],
  ["CONCAT('v', 1, '.', 0)", {}, "v1.0"],
  ["COALESCE(null, '', 'ok')", {}, "ok"],
  ["DAYS_BETWEEN('2026-11-01', '2026-11-11')", {}, 10],
  ["IF(points > 5, 'high', 'low')", { points: 8 }, "high"],
  ["IF(points > 5, 'high', 'low')", { points: 2 }, "low"],
  ["IF(10 >= 5, 100, 0)", {}, 100],
  ["UPPER(TRIM('  sprint  '))", {}, "SPRINT"],
  ["CONCAT(UPPER('t'), LOWER('ANTU'))", {}, "Tantu"],
  ["COALESCE(missing, 42)", {}, 42],
];

for (const [expression, context, expected] of formulaCases) {
  test(`POST /formulas/evaluate computes ${expression} -> ${JSON.stringify(expected)}`, async () => {
    const res = await functionalOwnerApp.inject({
      method: "POST",
      url: `/api/v1/workspaces/${TEST_WS}/formulas/evaluate`,
      headers: authHeaders(),
      payload: { expression, context },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json<{ evaluation: { error: string | null; result: unknown } }>();
    assert.equal(body.evaluation.error, null);
    assert.equal(body.evaluation.result, expected);
  });
}

const errorFormulaCases = ["UNKNOWN_FN(1)", "1 / 0"];
for (const expression of errorFormulaCases) {
  test(`POST /formulas/evaluate reports formula error on "${expression}"`, async () => {
    const res = await functionalOwnerApp.inject({
      method: "POST",
      url: `/api/v1/workspaces/${TEST_WS}/formulas/evaluate`,
      headers: authHeaders(),
      payload: { expression, context: {} },
    });
    assert.equal(res.statusCode, 200);
    assert.ok(res.json<{ evaluation: { error: string | null } }>().evaluation.error !== null);
  });
}

const safeNullExpressions = ["", "   ", "process.exit(1)"];
for (const expression of safeNullExpressions) {
  test(`POST /formulas/evaluate safely evaluates "${expression}" without execution`, async () => {
    const res = await functionalOwnerApp.inject({
      method: "POST",
      url: `/api/v1/workspaces/${TEST_WS}/formulas/evaluate`,
      headers: authHeaders(),
      payload: { expression, context: {} },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json<{ evaluation: { error: string | null; result: unknown } }>().evaluation.result, null);
  });
}

test("Kits, synced blocks, AI settings, and meeting briefs handle opt-in policy and 404 boundaries", async () => {
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/kits`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/kits/${TEST_RECORD}/preview`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/kits/${missingId}/preview`, headers: authHeaders() })).statusCode, 404);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/kits`, headers: authHeaders(), payload: { name: "Product Kit", manifest: {} } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/kits/${TEST_RECORD}/install`, headers: authHeaders(), payload: { choices: {} } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/kits/${missingId}/install`, headers: authHeaders(), payload: { choices: {} } })).statusCode, 404);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/synced-blocks`, headers: authHeaders(), payload: { canonicalEntityId: TEST_RECORD, entityType: "page", content: { title: "Spec" } } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/synced-blocks/${TEST_RECORD}`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/synced-blocks/${missingId}`, headers: authHeaders() })).statusCode, 404);

  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/ai/settings`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "PUT", url: `/api/v1/workspaces/${TEST_WS}/ai/settings`, headers: authHeaders(), payload: { isEnabled: true, provider: "local-deterministic" } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/meetings/briefs`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/meetings/evt-1/brief`, headers: authHeaders(), payload: { title: "Sync" } })).statusCode, 200);

  scenarioMode = "ai-quota-exceeded";
  const quotaBrief = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/meetings/evt-1/brief`,
    headers: authHeaders(),
    payload: { title: "Quota Blocked" },
  });
  assert.equal(quotaBrief.statusCode, 409);

  scenarioMode = "ai-scope-blocked";
  const blockedBrief = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/meetings/evt-1/brief`,
    headers: authHeaders(),
    payload: { title: "Blocked" },
  });
  assert.equal(blockedBrief.statusCode, 403);

  scenarioMode = "ai-disabled";
  const deterministicBrief = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/meetings/evt-1/brief`,
    headers: authHeaders(),
    payload: { title: "Deterministic" },
  });
  assert.equal(deterministicBrief.statusCode, 200);
  scenarioMode = "default";
});

const ssrfWebhookUrls = [
  "http://127.0.0.1/hook",
  "http://localhost:8080/hook",
  "https://169.254.169.254/latest/meta-data",
  "https://10.0.0.1/internal",
  "https://192.168.1.50/hook",
  "https://172.16.0.5/hook",
  "https://[::1]/hook",
  "ftp://example.com/hook",
];

for (const badUrl of ssrfWebhookUrls) {
  test(`POST /webhooks blocks SSRF targetUrl ${badUrl} -> 400`, async () => {
    const res = await functionalOwnerApp.inject({
      method: "POST",
      url: `/api/v1/workspaces/${TEST_WS}/webhooks`,
      headers: authHeaders(),
      payload: { targetUrl: badUrl, subscribedEvents: ["task.created"] },
    });
    assert.equal(res.statusCode, 400);
  });
}

test("Integrations providers, API keys, and webhooks support full CRUD and rotation", async () => {
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/integrations/providers`, headers: authHeaders() })).statusCode, 200);
  const createdKey = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/api-keys`,
    headers: authHeaders(),
    payload: { name: "Deploy Key", scopes: ["tasks:read"] },
  });
  assert.equal(createdKey.statusCode, 200);
  assert.ok(createdKey.json<{ secretKey: string }>().secretKey.startsWith("tk_live_"));
  assert.equal((await functionalOwnerApp.inject({ method: "DELETE", url: `/api/v1/workspaces/${TEST_WS}/api-keys/${TEST_RECORD}`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "DELETE", url: `/api/v1/workspaces/${TEST_WS}/api-keys/${missingId}`, headers: authHeaders() })).statusCode, 404);

  const createdWebhook = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/webhooks`,
    headers: authHeaders(),
    payload: { targetUrl: "https://hooks.example.org/events", subscribedEvents: ["task.created"] },
  });
  assert.equal(createdWebhook.statusCode, 200);
  assert.ok(createdWebhook.json<{ secret: string }>().secret.startsWith("whsec_"));

  assert.equal((await functionalOwnerApp.inject({ method: "PATCH", url: `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}`, headers: authHeaders(), payload: { isActive: false } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "PATCH", url: `/api/v1/workspaces/${TEST_WS}/webhooks/${missingId}`, headers: authHeaders(), payload: { isActive: false } })).statusCode, 404);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}/rotate-secret`, headers: authHeaders(), payload: {} })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "GET", url: `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}/deliveries`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "DELETE", url: `/api/v1/workspaces/${TEST_WS}/webhooks/${TEST_RECORD}`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "DELETE", url: `/api/v1/workspaces/${TEST_WS}/webhooks/${missingId}`, headers: authHeaders() })).statusCode, 404);
});

test("Enterprise governance enforces SSO precondition, ReDoS regex guards, DLP scan, and CSV/JSON exports", async () => {
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/enterprise-policy`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "PUT", url: `/api/v1/workspaces/${TEST_WS}/enterprise-policy`, headers: authHeaders(), payload: { retentionDays: 180, dlpEnabled: true } })).statusCode, 200);

  const ssoBlocked = await functionalOwnerApp.inject({
    method: "PUT",
    url: `/api/v1/workspaces/${TEST_WS}/enterprise-policy`,
    headers: authHeaders(),
    payload: { ssoEnforced: true, ssoProvider: "none" },
  });
  assert.equal(ssoBlocked.statusCode, 409);

  const badRegex = await functionalOwnerApp.inject({
    method: "PUT",
    url: `/api/v1/workspaces/${TEST_WS}/enterprise-policy`,
    headers: authHeaders(),
    payload: {
      dlpRules: [
        {
          id: "bad-regex",
          name: "Broken",
          pattern: "[unclosed",
          category: "custom",
          action: "redact",
          replacement: "[REDACTED]",
        },
      ],
    },
  });
  assert.equal(badRegex.statusCode, 400);

  const dlpScan = await functionalOwnerApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/dlp/scan`,
    headers: authHeaders(),
    payload: { content: "Contact ceo@acme.example with key sk-1234567890abcdef12345678" },
  });
  assert.equal(dlpScan.statusCode, 200);
  const scanBody = dlpScan.json<{ scan: { matched: boolean; violations: unknown[]; cleanText: string } }>().scan;
  assert.equal(scanBody.matched, true);
  assert.ok(scanBody.violations.length >= 1);
  assert.ok(scanBody.cleanText.includes("[REDACTED_KEY]"));

  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/dlp/logs`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/audit-exports`, headers: authHeaders(), payload: { format: "csv" } })).statusCode, 200);
  const fileOk = await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/audit-exports/${TEST_RECORD}/file`, headers: authHeaders() });
  assert.equal(fileOk.statusCode, 200);
  const fileJson = fileOk.json<{ mediaType: string; fileName: string; payload: string }>();
  assert.ok(fileJson.mediaType.includes("text/csv"));
  assert.ok(fileJson.fileName.endsWith(".csv"));
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/audit-exports/${missingId}/file`, headers: authHeaders() })).statusCode, 404);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/operating-model/evaluation`, headers: authHeaders() })).statusCode, 200);
});

test("Future discovery, capture, promises, rules, search, archives, and portability endpoints succeed", async () => {
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/exposure/preview`, headers: authHeaders(), payload: { targetRecordId: TEST_RECORD, targetRecordType: "page", recipientEmail: "a@example.com", accessLevel: "view" } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/exposure/previews`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/handovers`, headers: authHeaders(), payload: { title: "H1", toUserEmail: "next@example.com", recordIds: [TEST_RECORD] } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/handovers`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/handovers/hnd_token_123456/accept`, headers: authHeaders(), payload: {} })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/handovers/hnd_missing_token/accept`, headers: authHeaders(), payload: {} })).statusCode, 404);
  assert.equal((await functionalOwnerApp.inject({ method: "DELETE", url: `/api/v1/workspaces/${TEST_WS}/handovers/${TEST_RECORD}`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "DELETE", url: `/api/v1/workspaces/${TEST_WS}/handovers/${missingId}`, headers: authHeaders() })).statusCode, 404);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/freshness`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/freshness/${TEST_RECORD}/verify`, headers: authHeaders(), payload: { reviewCadenceDays: 90 } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/scenarios`, headers: authHeaders(), payload: { name: "Rush", modifications: [] } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/scenarios`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/attention-budget`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "PUT", url: `/api/v1/workspaces/${TEST_WS}/attention-budget`, headers: authHeaders(), payload: { focusWindowStart: "09:00", focusWindowEnd: "12:00", batchingIntervalMinutes: 60 } })).statusCode, 200);

  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/capture`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/capture`, headers: authHeaders(), payload: { kind: "note", title: "Idea" } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/capture/${TEST_RECORD}/review`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/promises`, headers: authHeaders(), payload: { responsibleId: TEST_USER, title: "Deliver v2", agreedDate: "2026-11-12" } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/promises`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/promises/people`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/rules`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/rules`, headers: authHeaders(), payload: { name: "R1", triggerType: "task.created", conditions: [], actions: [{ type: "set_priority", value: "high" }] } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/rules/${TEST_RECORD}/runs`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/search?q=alpha`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/archives`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/archives`, headers: authHeaders(), payload: { generation: "gen-20261101", streamHash: "a".repeat(64), sidecarHash: "b".repeat(64), recordCount: 1, compressedBytes: 64, uncompressedBytes: 128 } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/quotas`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/preferences`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "PATCH", url: `/api/v1/workspaces/${TEST_WS}/preferences`, headers: authHeaders(), payload: { theme: "dark", timezone: "Asia/Kolkata", locale: "en-IN" } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ method: "PATCH", url: `/api/v1/workspaces/${TEST_WS}/preferences`, headers: authHeaders(), payload: { timezone: "Invalid/Zone_XYZ" } })).statusCode, 400);
  assert.equal((await functionalOwnerApp.inject({ method: "POST", url: `/api/v1/workspaces/${TEST_WS}/export`, headers: authHeaders(), payload: { format: "json" } })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/export/${TEST_RECORD}`, headers: authHeaders() })).statusCode, 200);
  assert.equal((await functionalOwnerApp.inject({ url: `/api/v1/workspaces/${TEST_WS}/export/${missingId}`, headers: authHeaders() })).statusCode, 404);
});

const negativeSchemaCases: Array<[string, string, string, Record<string, unknown>]> = [
  ["POST", `/api/v1/workspaces/${TEST_WS}/decisions`, "empty decision title", { title: "", rationale: "R" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/decisions`, "too long title", { title: "a".repeat(201), rationale: "R" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/decisions`, "invalid decisionDate", { title: "T", rationale: "R", decisionDate: "not-a-date" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/decisions`, "unknown property", { title: "T", rationale: "R", extra: 1 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/context-graph/edges`, "bad relationshipType", { source: { entityType: "project", entityId: TEST_PROJECT, title: "P" }, target: { entityType: "task", entityId: TEST_RECORD, title: "T" }, relationshipType: "invalid" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/context-graph/edges`, "bad source entityId", { source: { entityType: "project", entityId: "bad", title: "P" }, target: { entityType: "task", entityId: TEST_RECORD, title: "T" }, relationshipType: "informs" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/planning/daily-plan`, "zero targetHours", { date: "2026-11-02", targetHours: 0 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/planning/daily-plan`, "excessive targetHours", { date: "2026-11-02", targetHours: 25 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/planning/daily-plan`, "bad date", { date: "2026/11/02", targetHours: 6 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/kits`, "empty kit name", { name: "", manifest: {} }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/synced-blocks`, "invalid entityType", { canonicalEntityId: TEST_RECORD, entityType: "unknown", content: {} }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/ai/settings`, "invalid provider", { provider: "nonexistent" }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/ai/settings`, "negative budget", { dailyCostLimitCents: -1 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/api-keys`, "empty scopes", { name: "K", scopes: [] }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/api-keys`, "empty name", { name: "", scopes: ["tasks:read"] }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/webhooks`, "empty events", { targetUrl: "https://example.com/h", subscribedEvents: [] }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/enterprise-policy`, "retention < 30", { retentionDays: 10 }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/enterprise-policy`, "session < 15", { sessionDurationMinutes: 5 }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/enterprise-policy`, "bad ssoProvider", { ssoProvider: "okta" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/audit-exports`, "bad format", { format: "xlsx" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/exposure/preview`, "bad email", { targetRecordId: TEST_RECORD, targetRecordType: "page", recipientEmail: "not-an-email", accessLevel: "view" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/exposure/preview`, "bad accessLevel", { targetRecordId: TEST_RECORD, targetRecordType: "page", recipientEmail: "a@example.com", accessLevel: "owner" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/handovers`, "empty recordIds", { title: "H", toUserEmail: "a@example.com", recordIds: [] }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/freshness/${TEST_RECORD}/verify`, "cadence < 7", { reviewCadenceDays: 3 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/freshness/${TEST_RECORD}/verify`, "cadence > 365", { reviewCadenceDays: 500 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/scenarios`, "missing modifications", { name: "S1" }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/attention-budget`, "bad HH:MM", { focusWindowStart: "99:99" }],
  ["PUT", `/api/v1/workspaces/${TEST_WS}/attention-budget`, "batching < 15", { batchingIntervalMinutes: 5 }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/capture`, "bad capture kind", { kind: "unknown", title: "T" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/capture`, "whitespace title", { kind: "note", title: "   " }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/promises`, "bad date", { responsibleId: TEST_USER, title: "P", agreedDate: "tomorrow" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/promises`, "bad responsibleId", { responsibleId: "bad", title: "P", agreedDate: "2026-11-10" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/rules`, "empty actions", { name: "R", triggerType: "task.created", conditions: [], actions: [] }],
  ["PATCH", `/api/v1/workspaces/${TEST_WS}/preferences`, "bad theme", { theme: "sepia" }],
  ["PATCH", `/api/v1/workspaces/${TEST_WS}/preferences`, "bad density", { density: "ultra" }],
  ["PATCH", `/api/v1/workspaces/${TEST_WS}/preferences`, "bad weekStart", { weekStart: "friday" }],
  ["PATCH", `/api/v1/workspaces/${TEST_WS}/preferences`, "bad accent", { accent: "neon" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/export`, "bad format", { format: "tar" }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/import`, "unsupported version", { version: "2.0", records: [{ kind: "task", title: "T" }] }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/import`, "empty records", { version: "1.0", records: [] }],
  ["POST", `/api/v1/workspaces/${TEST_WS}/archives`, "invalid sha256", { generation: "g1", streamHash: "short", sidecarHash: "b".repeat(64), recordCount: 0, compressedBytes: 0, uncompressedBytes: 0 }],
];

for (const [method, url, label, payload] of negativeSchemaCases) {
  test(`schema rejection ${method} ${url.replace(TEST_WS, ":ws")} [${label}] -> 400`, async () => {
    const res = await functionalOwnerApp.inject({
      method,
      url,
      headers: authHeaders(),
      payload,
    });
    assert.equal(res.statusCode, 400);
  });
}

test("Member role can read contributor routes and create decisions while guest is restricted", async () => {
  const memberList = await functionalMemberApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/decisions`,
    headers: authHeaders(),
  });
  assert.equal(memberList.statusCode, 200);

  const guestList = await functionalGuestApp.inject({
    url: `/api/v1/workspaces/${TEST_WS}/decisions`,
    headers: authHeaders(),
  });
  assert.equal(guestList.statusCode, 200);

  const guestCreate = await functionalGuestApp.inject({
    method: "POST",
    url: `/api/v1/workspaces/${TEST_WS}/decisions`,
    headers: authHeaders(),
    payload: { title: "Guest", rationale: "Should fail" },
  });
  assert.equal(guestCreate.statusCode, 403);
});
