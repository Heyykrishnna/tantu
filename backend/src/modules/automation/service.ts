import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { Failure } from "../../platform/failure.js";

export type TriggerType =
  | "task.created"
  | "task.completed"
  | "capture.created"
  | "promise.confirmed";

export interface RuleCondition {
  field: string;
  operator: "equals" | "not_equals" | "contains";
  value: string;
}

export interface RuleAction {
  type: "set_priority" | "assign_user" | "create_capture" | "request_review";
  targetField?: string;
  value?: string;
}

export interface AutomationRule {
  id: string;
  workspaceId: string;
  ownerId: string;
  name: string;
  triggerType: TriggerType;
  conditions: RuleCondition[];
  actions: RuleAction[];
  isEnabled: boolean;
  quotaUsed: number;
  version: number;
  createdAt: string;
}

export interface AutomationRun {
  id: string;
  workspaceId: string;
  ruleId: string;
  triggerType: string;
  targetId: string;
  status: "completed" | "failed" | "blocked_review";
  dedupKey: string;
  executedActions: RuleAction[];
  errorMessage: string | null;
  createdAt: string;
}

const validPriorities = new Set(["low", "normal", "high", "urgent"]);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function evaluateConditions(
  conditions: RuleCondition[],
  context: Record<string, unknown>,
): boolean {
  for (const condition of conditions) {
    const contextValue = String(context[condition.field] ?? "");
    const targetValue = condition.value;
    if (condition.operator === "equals" && contextValue !== targetValue) {
      return false;
    }
    if (condition.operator === "not_equals" && contextValue === targetValue) {
      return false;
    }
    if (
      condition.operator === "contains" &&
      !contextValue.toLowerCase().includes(targetValue.toLowerCase())
    ) {
      return false;
    }
  }
  return true;
}

export async function executeRule(
  client: PoolClient,
  workspaceId: string,
  rule: AutomationRule,
  targetId: string,
  context: Record<string, unknown>,
  eventId?: string,
): Promise<AutomationRun> {
  const dedupSeed = eventId ? `${rule.id}:${targetId}:${rule.triggerType}:${eventId}` : `${rule.id}:${targetId}:${rule.triggerType}`;
  const dedupKey = createHash("sha256").update(dedupSeed).digest("hex");

  const existingRun = await client.query<AutomationRun>(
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
    WHERE dedup_key = $1`,
    [dedupKey],
  );
  if (existingRun.rows[0]) {
    return existingRun.rows[0];
  }

  const quotaRow = (await client.query<{ automation_runs_today: number; automation_limit_daily: number }>(
    "SELECT automation_runs_today, automation_limit_daily FROM tantu.workspace_quotas WHERE workspace_id=$1",
    [workspaceId],
  )).rows[0];
  const dailyLimit = quotaRow?.automation_limit_daily ?? 500;
  if (rule.quotaUsed >= dailyLimit || (quotaRow && quotaRow.automation_runs_today >= dailyLimit)) {
    throw new Failure(429, "quota_exceeded", "Rule execution quota reached.");
  }

  if (!evaluateConditions(rule.conditions, context)) {
    const runResult = await client.query<AutomationRun>(
      `INSERT INTO tantu.automation_runs(
        workspace_id, rule_id, trigger_type, target_id, status, dedup_key, executed_actions, error_message
      ) VALUES($1, $2, $3, $4, 'completed', $5, '[]', 'Conditions not met')
      RETURNING
        id,
        workspace_id AS "workspaceId",
        rule_id AS "ruleId",
        trigger_type AS "triggerType",
        target_id AS "targetId",
        status,
        dedup_key AS "dedupKey",
        executed_actions AS "executedActions",
        error_message AS "errorMessage",
        created_at::text AS "createdAt"`,
      [workspaceId, rule.id, rule.triggerType, targetId, dedupKey],
    );
    const run = runResult.rows[0];
    if (!run) throw new Failure(500, "database_error", "Run could not be recorded.");
    return run;
  }

  const executedActions: RuleAction[] = [];
  let requiresReview = false;
  let failureReason: string | null = null;

  for (const action of rule.actions) {
    if (action.type === "request_review") {
      requiresReview = true;
      executedActions.push(action);
      continue;
    }

    if (action.type === "set_priority" && action.value) {
      if (!validPriorities.has(action.value)) {
        failureReason = `Unsupported priority '${action.value}'.`;
        continue;
      }
      await client.query(
        "UPDATE tantu.records SET priority = $1, version = version + 1, updated_at = now() WHERE id = $2 AND workspace_id = $3 AND deleted_at IS NULL",
        [action.value, targetId, workspaceId],
      );
      executedActions.push(action);
    } else if (action.type === "assign_user" && action.value) {
      if (!uuidPattern.test(action.value)) {
        failureReason = "Invalid assignee identifier.";
        continue;
      }
      const memberOk = await client.query("SELECT 1 FROM tantu.memberships WHERE workspace_id=$1 AND user_id=$2 AND active", [workspaceId, action.value]);
      if (!memberOk.rowCount) {
        failureReason = "Assignee is not an active workspace member.";
        continue;
      }
      await client.query(
        `INSERT INTO tantu.task_coordination(workspace_id, task_id, assignee_id)
         VALUES($1, $2, $3)
         ON CONFLICT(task_id) DO UPDATE SET assignee_id = excluded.assignee_id, version = tantu.task_coordination.version + 1`,
        [workspaceId, targetId, action.value],
      );
      executedActions.push(action);
    } else if (action.type === "create_capture" && action.value) {
      const title = action.value.trim().slice(0, 200);
      if (!title) {
        failureReason = "Capture title cannot be empty.";
        continue;
      }
      await client.query(
        `INSERT INTO tantu.capture_items(
          workspace_id, user_id, kind, title, content, source_type, source_id
        ) VALUES($1, $2, 'request', $3, $4, 'task', $5)`,
        [workspaceId, rule.ownerId, title, JSON.stringify(context), targetId],
      );
      executedActions.push(action);
    }
  }

  await client.query("UPDATE tantu.automation_rules SET quota_used = quota_used + 1 WHERE id = $1", [rule.id]);
  if (quotaRow) {
    await client.query("UPDATE tantu.workspace_quotas SET automation_runs_today = automation_runs_today + 1, updated_at = now() WHERE workspace_id = $1", [workspaceId]);
  }

  const status: AutomationRun["status"] = failureReason && !executedActions.length ? "failed" : requiresReview ? "blocked_review" : "completed";
  const runResult = await client.query<AutomationRun>(
    `INSERT INTO tantu.automation_runs(
      workspace_id, rule_id, trigger_type, target_id, status, dedup_key, executed_actions, error_message
    ) VALUES($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING
      id,
      workspace_id AS "workspaceId",
      rule_id AS "ruleId",
      trigger_type AS "triggerType",
      target_id AS "targetId",
      status,
      dedup_key AS "dedupKey",
      executed_actions AS "executedActions",
      error_message AS "errorMessage",
      created_at::text AS "createdAt"`,
    [workspaceId, rule.id, rule.triggerType, targetId, status, dedupKey, JSON.stringify(executedActions), failureReason],
  );
  const run = runResult.rows[0];
  if (!run) throw new Failure(500, "database_error", "Run could not be recorded.");
  return run;
}

export async function runRecordRules(
  client: PoolClient,
  workspaceId: string,
  actorId: string,
  recordId: string,
  eventIds: string[],
  eventTypes: string[],
): Promise<void> {
  const recordRow = (await client.query<{ id: string; kind: string; title: string; status: string; priority: string }>(
    "SELECT id, kind, title, status, priority FROM tantu.records WHERE id=$1 AND workspace_id=$2 AND deleted_at IS NULL",
    [recordId, workspaceId],
  )).rows[0];
  if (!recordRow) return;

  const triggers = new Set<TriggerType>();
  for (const eventType of eventTypes) {
    if (eventType === "task.created") triggers.add("task.created");
    if ((eventType === "task.updated" || eventType === "task.created") && recordRow.kind === "task" && recordRow.status === "done") {
      triggers.add("task.completed");
    }
  }
  if (!triggers.size) return;

  const rules = (await client.query<AutomationRule>(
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
    WHERE workspace_id = $1 AND owner_id = $2 AND is_enabled = true AND trigger_type = ANY($3::text[])
    ORDER BY created_at ASC
    LIMIT 25`,
    [workspaceId, actorId, Array.from(triggers)],
  )).rows;

  const eventSeed = eventIds[0] ?? recordRow.id;
  for (const rule of rules) {
    try {
      await executeRule(client, workspaceId, rule, recordRow.id, {
        id: recordRow.id,
        kind: recordRow.kind,
        title: recordRow.title,
        status: recordRow.status,
        priority: recordRow.priority,
      }, eventSeed);
    } catch {
      continue;
    }
  }
}
