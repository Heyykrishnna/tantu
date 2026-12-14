import type { FastifyInstance } from "fastify";
import { object, text, uuid, workspaceParams } from "../../http/schema.js";
import { Failure } from "../../platform/failure.js";
import { readLimit, decodeCursor, pageRows } from "../../platform/pagination.js";
import type { Identity } from "../workspace-access/service.js";
import type {
  AutomationRule,
  AutomationRun,
  RuleAction,
  RuleCondition,
  TriggerType,
} from "./service.js";
import { evaluateConditions } from "./service.js";

const triggerTypeEnum = {
  enum: ["task.created", "task.completed", "capture.created", "promise.confirmed"],
};

const actionSchema = {
  type: "array",
  items: object(
    {
      type: { enum: ["set_priority", "assign_user", "create_capture", "request_review"] },
      targetField: { type: "string", maxLength: 50 },
      value: { type: "string", maxLength: 200 },
    },
    ["type"],
  ),
  minItems: 1,
  maxItems: 5,
};

function validateRuleActions(actions: RuleAction[]): void {
  for (const action of actions) {
    if (action.type === "set_priority") {
      if (!action.value || !["low", "normal", "high", "urgent"].includes(action.value)) {
        throw new Failure(400, "invalid_rule_action", "set_priority action requires value in low, normal, high, urgent.");
      }
    } else if (action.type === "assign_user") {
      if (!action.value || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(action.value)) {
        throw new Failure(400, "invalid_rule_action", "assign_user action requires a valid member UUID.");
      }
    } else if (action.type === "create_capture") {
      if (!action.value || !action.value.trim()) {
        throw new Failure(400, "invalid_rule_action", "create_capture action requires a non-empty capture title.");
      }
    }
  }
}

export function automationRoutes(app: FastifyInstance, identity: Identity): void {
  const db = identity.database;
  const root = "/api/v1/workspaces/:workspaceId";

  app.get<{ Params: { workspaceId: string }; Querystring: { cursor?: string; limit?: string } }>(
    root + "/rules",
    {
      schema: {
        params: workspaceParams,
        querystring: object({ cursor: text(512), limit: { type: "string", pattern: "^(?:[1-9]|[1-9][0-9]|100)$" } }, []),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 100, 100);
      const decoded = decodeCursor(request.query.cursor);
      const cursorCreatedAt = typeof decoded?.createdAt === "string" ? decoded.createdAt : null;
      const cursorId = typeof decoded?.id === "string" ? decoded.id : null;
      return db.transaction(scope, async (client) => {
        const result = await client.query<AutomationRule>(
          `SELECT
            id,
            workspace_id AS "workspaceId",
            owner_id AS "ownerId",
            name,
            trigger_type AS "triggerType",
            conditions,
            actions,
            is_enabled AS "isEnabled",
            quota_used AS "quotaUsed",
            version,
            created_at::text AS "createdAt"
          FROM tantu.automation_rules
          WHERE workspace_id = $1 AND owner_id = $2
            AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::uuid))
          ORDER BY created_at DESC, id DESC
          LIMIT $5`,
          [scope.workspaceId, scope.userId, cursorCreatedAt, cursorId, limit + 1],
        );
        const page = pageRows(result.rows, limit, (item) => ({ createdAt: item.createdAt, id: item.id }));
        return { rules: page.items, nextCursor: page.nextCursor, hasMore: page.hasMore };
      });
    },
  );

  app.post<{
    Params: { workspaceId: string };
    Body: { name: string; triggerType: TriggerType; conditions?: RuleCondition[]; actions: RuleAction[] };
  }>(
    root + "/rules",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            name: { ...text(100), pattern: "\\S" },
            triggerType: triggerTypeEnum,
            conditions: {
              type: "array",
              items: object(
                {
                  field: { type: "string", maxLength: 50 },
                  operator: { enum: ["equals", "not_equals", "contains"] },
                  value: { type: "string", maxLength: 200 },
                },
                ["field", "operator", "value"],
              ),
              maxItems: 10,
            },
            actions: actionSchema,
          },
          ["name", "triggerType", "actions"],
        ),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      const input = request.body;
      validateRuleActions(input.actions);
      return db.transaction(scope, async (client) => {
        await identity.requireContributor(client, scope);
        const result = await client.query<AutomationRule>(
          `INSERT INTO tantu.automation_rules(
            workspace_id, owner_id, name, trigger_type, conditions, actions
          ) VALUES($1, $2, $3, $4, $5, $6)
          RETURNING
            id,
            workspace_id AS "workspaceId",
            owner_id AS "ownerId",
            name,
            trigger_type AS "triggerType",
            conditions,
            actions,
            is_enabled AS "isEnabled",
            quota_used AS "quotaUsed",
            version,
            created_at::text AS "createdAt"`,
          [
            scope.workspaceId,
            scope.userId,
            input.name.trim(),
            input.triggerType,
            JSON.stringify(input.conditions ?? []),
            JSON.stringify(input.actions),
          ],
        );
        return { rule: result.rows[0] };
      });
    },
  );

  app.patch<{
    Params: { workspaceId: string; ruleId: string };
    Body: { name?: string; isEnabled?: boolean; conditions?: RuleCondition[]; actions?: RuleAction[]; expectedVersion: number };
  }>(
    root + "/rules/:ruleId",
    {
      schema: {
        params: object({ workspaceId: uuid, ruleId: uuid }),
        body: object(
          {
            name: { ...text(100), pattern: "\\S" },
            isEnabled: { type: "boolean" },
            conditions: {
              type: "array",
              items: object(
                {
                  field: { type: "string", maxLength: 50 },
                  operator: { enum: ["equals", "not_equals", "contains"] },
                  value: { type: "string", maxLength: 200 },
                },
                ["field", "operator", "value"],
              ),
              maxItems: 10,
            },
            actions: actionSchema,
            expectedVersion: { type: "integer", minimum: 1 },
          },
          ["expectedVersion"],
        ),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      const input = request.body;
      if (input.actions) validateRuleActions(input.actions);
      return db.transaction(scope, async (client) => {
        await identity.requireContributor(client, scope);
        const existing = (await client.query<{ version: number }>("SELECT version FROM tantu.automation_rules WHERE id = $1 AND workspace_id = $2 AND owner_id = $3 FOR UPDATE", [request.params.ruleId, scope.workspaceId, scope.userId])).rows[0];
        if (!existing) throw new Failure(404, "not_found", "Rule not found.");
        if (existing.version !== input.expectedVersion) {
          throw new Failure(409, "version_conflict", "Rule was modified by another transaction.");
        }

        const updates: string[] = ["version = version + 1"];
        const values: unknown[] = [request.params.ruleId, scope.workspaceId, scope.userId];

        if (input.name) {
          values.push(input.name.trim());
          updates.push(`name = $${values.length}`);
        }
        if (input.isEnabled !== undefined) {
          values.push(input.isEnabled);
          updates.push(`is_enabled = $${values.length}`);
        }
        if (input.conditions) {
          values.push(JSON.stringify(input.conditions));
          updates.push(`conditions = $${values.length}`);
        }
        if (input.actions) {
          values.push(JSON.stringify(input.actions));
          updates.push(`actions = $${values.length}`);
        }

        const result = await client.query<AutomationRule>(
          `UPDATE tantu.automation_rules
           SET ${updates.join(", ")}
           WHERE id = $1 AND workspace_id = $2 AND owner_id = $3
           RETURNING
             id,
             workspace_id AS "workspaceId",
             owner_id AS "ownerId",
             name,
             trigger_type AS "triggerType",
             conditions,
             actions,
             is_enabled AS "isEnabled",
             quota_used AS "quotaUsed",
             version,
             created_at::text AS "createdAt"`,
          values,
        );
        return { rule: result.rows[0] };
      });
    },
  );

  app.delete<{ Params: { workspaceId: string; ruleId: string } }>(
    root + "/rules/:ruleId",
    { schema: { params: object({ workspaceId: uuid, ruleId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireContributor(client, scope);
        const result = await client.query("DELETE FROM tantu.automation_rules WHERE id = $1 AND workspace_id = $2 AND owner_id = $3", [request.params.ruleId, scope.workspaceId, scope.userId]);
        if (!result.rowCount) throw new Failure(404, "not_found", "Rule not found.");
        return { success: true };
      });
    },
  );

  app.get<{ Params: { workspaceId: string; ruleId: string }; Querystring: { cursor?: string; limit?: string } }>(
    root + "/rules/:ruleId/runs",
    { schema: { params: object({ workspaceId: uuid, ruleId: uuid }), querystring: object({ cursor: text(512), limit: { type: "string", pattern: "^(?:[1-9]|[1-9][0-9]|100)$" } }, []) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 50, 100);
      const decoded = decodeCursor(request.query.cursor);
      const cursorCreatedAt = typeof decoded?.createdAt === "string" ? decoded.createdAt : null;
      const cursorId = typeof decoded?.id === "string" ? decoded.id : null;
      return db.transaction(scope, async (client) => {
        const owns = await client.query("SELECT id FROM tantu.automation_rules WHERE id=$1 AND workspace_id=$2 AND owner_id=$3", [request.params.ruleId, scope.workspaceId, scope.userId]);
        if (!owns.rowCount) throw new Failure(404, "not_found", "Rule not found.");
        const result = await client.query<AutomationRun>(
          `SELECT
            id,
            workspace_id AS "workspaceId",
            rule_id AS "ruleId",
            trigger_type AS "triggerType",
            target_id AS "targetId",
            status,
            dedup_key AS "dedupKey",
            executed_actions AS "executedActions",
            error_message AS "errorMessage",
            created_at::text AS "createdAt"
          FROM tantu.automation_runs
          WHERE workspace_id = $1 AND rule_id = $2
            AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::uuid))
          ORDER BY created_at DESC, id DESC
          LIMIT $5`,
          [scope.workspaceId, request.params.ruleId, cursorCreatedAt, cursorId, limit + 1],
        );
        const page = pageRows(result.rows, limit, (item) => ({ createdAt: item.createdAt, id: item.id }));
        return { runs: page.items, nextCursor: page.nextCursor, hasMore: page.hasMore };
      });
    },
  );

  app.post<{
    Params: { workspaceId: string; ruleId: string };
    Body: { targetId: string; context: Record<string, unknown> };
  }>(
    root + "/rules/:ruleId/test",
    {
      schema: {
        params: object({ workspaceId: uuid, ruleId: uuid }),
        body: object({ targetId: uuid, context: { type: "object", additionalProperties: true } }, ["targetId", "context"]),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        const ruleResult = await client.query<AutomationRule>(
          `SELECT
            id,
            workspace_id AS "workspaceId",
            owner_id AS "ownerId",
            name,
            trigger_type AS "triggerType",
            conditions,
            actions,
            is_enabled AS "isEnabled",
            quota_used AS "quotaUsed",
            version,
            created_at::text AS "createdAt"
          FROM tantu.automation_rules
          WHERE id = $1 AND workspace_id = $2 AND owner_id = $3`,
          [request.params.ruleId, scope.workspaceId, scope.userId],
        );
        const rule = ruleResult.rows[0];
        if (!rule) throw new Failure(404, "not_found", "Rule not found.");

        const matches = evaluateConditions(rule.conditions, request.body.context);
        return {
          matches,
          simulatedActions: matches ? rule.actions : [],
          quotaRemaining: Math.max(0, 500 - rule.quotaUsed),
          notice: "Test run evaluates conditions without mutating external services.",
        };
      });
    },
  );
}
