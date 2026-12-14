import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { Failure } from "../../platform/failure.js";
import {
  readLimit,
  decodeCursor,
  pageRows,
  type CursorPage
} from "../../platform/pagination.js";

export interface KitManifest {
  schemas?: Array<{ name: string; properties: Array<{ name: string; type: string }> }>;
  templates?: Array<{ title: string; kind: string; bodySnippet?: string }>;
  views?: Array<{ name: string; target: string; filterJson?: Record<string, unknown> }>;
  rules?: Array<{ name: string; trigger: string; action: string }>;
}

export interface WorkspaceKitRecord {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  version: string;
  manifest: KitManifest;
  authorId: string;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
  isInstalled?: boolean;
}

export interface KitConflictItem {
  type: "schema" | "view" | "rule";
  identifier: string;
  existingValue: string;
  incomingValue: string;
  action: "preserve_local" | "replace";
}

export interface KitConflictPreview {
  kitId: string;
  kitName: string;
  conflicts: KitConflictItem[];
  canInstall: boolean;
  summary: string;
}

export interface FormulaEvaluationResult {
  expression: string;
  result: string | number | boolean | null;
  error: string | null;
  evaluatedType: "number" | "string" | "boolean" | "null";
}

export interface SyncedBlockRecord {
  id: string;
  workspaceId: string;
  canonicalEntityId: string;
  entityType: "page" | "task";
  content: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const propertyTypes = new Set(["text", "number", "boolean", "date", "select", "formula"]);
const ruleTriggers = new Set(["task.created", "task.completed", "capture.created", "promise.confirmed"]);

function propertyType(raw: string): "text" | "number" | "boolean" | "date" | "select" | "formula" {
  const lower = raw.trim().toLowerCase();
  return propertyTypes.has(lower)
    ? (lower as "text" | "number" | "boolean" | "date" | "select" | "formula")
    : "text";
}

export async function createWorkspaceKit(
  client: PoolClient,
  workspaceId: string,
  authorId: string,
  input: {
    name: string;
    description?: string;
    version?: string;
    manifest: KitManifest;
  }
): Promise<WorkspaceKitRecord> {
  if (!input.name || input.name.trim().length === 0 || input.name.trim().length > 100) {
    throw new Failure(400, "invalid_input", "Kit name must be between 1 and 100 characters.");
  }

  const result = await client.query(
    `INSERT INTO tantu.workspace_kits(
       workspace_id, name, description, version, manifest, author_id, is_published
     ) VALUES($1, $2, $3, $4, $5, $6, true)
     RETURNING
       id, workspace_id AS "workspaceId", name, description, version,
       manifest, author_id AS "authorId", is_published AS "isPublished",
       created_at::text AS "createdAt", updated_at::text AS "updatedAt"`,
    [
      workspaceId,
      input.name.trim(),
      input.description ?? "",
      input.version ?? "1.0.0",
      JSON.stringify(input.manifest ?? {}),
      authorId
    ]
  );

  return result.rows[0] as WorkspaceKitRecord;
}

export async function listWorkspaceKits(
  client: PoolClient,
  workspaceId: string
): Promise<WorkspaceKitRecord[]> {
  const page = await kitsPage(client, workspaceId, 100);
  return page.items;
}

export async function kitsPage(
  client: PoolClient,
  workspaceId: string,
  limit?: number,
  cursor?: string
): Promise<CursorPage<WorkspaceKitRecord>> {
  const pageLimit = readLimit(limit, 50, 100);
  const decoded = cursor ? decodeCursor<{ createdAt: string; id: string }>(cursor) : null;
  if (cursor && (!decoded || typeof decoded.createdAt !== "string" || typeof decoded.id !== "string")) {
    throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  }

  const params: unknown[] = [workspaceId];
  let cursorSql = "";
  if (decoded) {
    params.push(decoded.createdAt, decoded.id);
    cursorSql = `AND (k.created_at, k.id) < ($2::timestamptz, $3::uuid)`;
  }
  params.push(pageLimit + 1);

  const result = await client.query(
    `SELECT k.id, k.workspace_id AS "workspaceId", k.name, k.description, k.version,
            k.manifest, k.author_id AS "authorId", k.is_published AS "isPublished",
            k.created_at::text AS "createdAt", k.updated_at::text AS "updatedAt",
            (ki.id IS NOT NULL) AS "isInstalled"
     FROM tantu.workspace_kits k
     LEFT JOIN tantu.workspace_kit_installations ki
       ON ki.kit_id = k.id AND ki.workspace_id = $1
     WHERE k.workspace_id = $1 ${cursorSql}
     ORDER BY k.created_at DESC, k.id DESC
     LIMIT $${params.length}`,
    params
  );

  return pageRows(result.rows as WorkspaceKitRecord[], pageLimit, (row) => ({
    createdAt: row.createdAt,
    id: row.id
  }));
}

export async function previewKit(
  client: PoolClient,
  workspaceId: string,
  kitId: string
): Promise<KitConflictPreview> {
  const kitResult = await client.query<{ id: string; name: string; manifest: KitManifest }>(
    `SELECT id, name, manifest FROM tantu.workspace_kits WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, kitId]
  );

  if (kitResult.rows.length === 0 || !kitResult.rows[0]) {
    throw new Failure(404, "not_found", "Workspace kit not found.");
  }

  const kit = kitResult.rows[0];
  const conflicts: KitConflictItem[] = [];

  const existingCollections = await client.query<{ name: string; propertyCount: number }>(
    `SELECT r.title AS name, jsonb_array_length(c.properties) AS "propertyCount"
     FROM tantu.collections c
     JOIN tantu.records r ON r.id = c.record_id
     WHERE c.workspace_id = $1 AND r.deleted_at IS NULL`,
    [workspaceId]
  );
  const collectionMap = new Map(existingCollections.rows.map((r) => [r.name.toLowerCase(), r.propertyCount]));

  for (const schema of kit.manifest.schemas ?? []) {
    const existingCount = collectionMap.get(schema.name.trim().toLowerCase());
    if (existingCount !== undefined) {
      conflicts.push({
        type: "schema",
        identifier: schema.name,
        existingValue: `Existing collection schema (${existingCount} properties)`,
        incomingValue: `Incoming kit schema with ${schema.properties.length} properties`,
        action: "preserve_local"
      });
    }
  }

  const existingViews = await client.query<{ name: string; kind: string }>(
    `SELECT name, kind FROM tantu.saved_views WHERE workspace_id = $1`,
    [workspaceId]
  );
  const viewNames = new Set(existingViews.rows.map((r) => r.name.toLowerCase()));
  for (const view of kit.manifest.views ?? []) {
    if (viewNames.has(view.name.trim().toLowerCase())) {
      conflicts.push({
        type: "view",
        identifier: view.name,
        existingValue: "Existing saved view",
        incomingValue: `Incoming ${view.target} view`,
        action: "preserve_local"
      });
    }
  }

  const existingRules = await client.query<{ name: string; triggerType: string }>(
    `SELECT name, trigger_type AS "triggerType" FROM tantu.automation_rules WHERE workspace_id = $1`,
    [workspaceId]
  );
  const ruleNames = new Set(existingRules.rows.map((r) => r.name.toLowerCase()));
  for (const rule of kit.manifest.rules ?? []) {
    if (ruleNames.has(rule.name.trim().toLowerCase())) {
      conflicts.push({
        type: "rule",
        identifier: rule.name,
        existingValue: "Existing automation rule",
        incomingValue: `Incoming trigger '${rule.trigger}'`,
        action: "preserve_local"
      });
    }
  }

  return {
    kitId: kit.id,
    kitName: kit.name,
    conflicts,
    canInstall: true,
    summary:
      conflicts.length === 0
        ? "Clean installation: no schema, view, or rule conflicts detected."
        : `${conflicts.length} conflict(s) detected. Local customizations will be preserved unless replaced.`
  };
}

export async function installWorkspaceKit(
  client: PoolClient,
  workspaceId: string,
  installerId: string,
  kitId: string,
  choices: Record<string, "preserve_local" | "replace"> = {}
): Promise<{ installed: boolean; appliedCount: number }> {
  const kitResult = await client.query<{ id: string; version: string; manifest: KitManifest }>(
    `SELECT id, version, manifest FROM tantu.workspace_kits WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, kitId]
  );

  const kit = kitResult.rows[0];
  if (!kit) {
    throw new Failure(404, "not_found", "Workspace kit not found.");
  }
  let appliedCount = 0;
  let defaultCollectionRecordId: string | null = null;

  for (const schema of kit.manifest.schemas ?? []) {
    const cleanName = schema.name.trim();
    if (!cleanName) continue;
    const normalizedProps = (schema.properties ?? []).slice(0, 30).map((prop) => ({
      id: randomUUID(),
      name: prop.name.trim().slice(0, 100) || "Property",
      type: propertyType(prop.type)
    }));

    const existing = await client.query<{ recordId: string }>(
      `SELECT c.record_id AS "recordId"
       FROM tantu.collections c
       JOIN tantu.records r ON r.id = c.record_id
       WHERE c.workspace_id = $1 AND lower(r.title) = lower($2) AND r.deleted_at IS NULL
       LIMIT 1`,
      [workspaceId, cleanName]
    );

    const choice = choices[schema.name] ?? "preserve_local";
    const existingRow = existing.rows[0];
    if (!existingRow) {
      const quota = await client.query(
        `UPDATE tantu.workspaces SET record_count = record_count + 1 WHERE id = $1 AND record_count < 10000 RETURNING id`,
        [workspaceId]
      );
      if (!quota.rowCount) {
        throw new Failure(409, "quota_exceeded", "Workspace record limit reached.");
      }
      const recordInsert = await client.query<{ id: string }>(
        `INSERT INTO tantu.records(workspace_id, owner_id, kind, title, visibility, body)
         VALUES($1, $2, 'page', $3, 'workspace', $4)
         RETURNING id`,
        [workspaceId, installerId, cleanName.slice(0, 200), JSON.stringify({ type: "doc", content: [] })]
      );
      const createdRecord = recordInsert.rows[0];
      if (!createdRecord) {
        throw new Failure(500, "internal_error", "Failed to create kit collection record.");
      }
      const recordId = createdRecord.id;
      await client.query(
        `INSERT INTO tantu.collections(workspace_id, record_id, properties)
         VALUES($1, $2, $3)`,
        [workspaceId, recordId, JSON.stringify(normalizedProps)]
      );
      defaultCollectionRecordId ??= recordId;
      appliedCount++;
    } else if (choice === "replace") {
      const existingId = existingRow.recordId;
      await client.query(
        `UPDATE tantu.collections
         SET properties = $1, version = version + 1
         WHERE workspace_id = $2 AND record_id = $3`,
        [JSON.stringify(normalizedProps), workspaceId, existingId]
      );
      defaultCollectionRecordId ??= existingId;
      appliedCount++;
    } else {
      defaultCollectionRecordId ??= existingRow.recordId;
    }
  }

  for (const tpl of kit.manifest.templates ?? []) {
    const cleanTitle = tpl.title.trim();
    if (!cleanTitle) continue;
    const recordKind = tpl.kind === "task" ? "task" : "page";
    const existingRecord = await client.query<{ id: string }>(
      `SELECT id FROM tantu.records
       WHERE workspace_id = $1 AND kind = $2 AND lower(title) = lower($3) AND deleted_at IS NULL
       LIMIT 1`,
      [workspaceId, recordKind, cleanTitle]
    );
    if (existingRecord.rows.length === 0) {
      const quota = await client.query(
        `UPDATE tantu.workspaces SET record_count = record_count + 1 WHERE id = $1 AND record_count < 10000 RETURNING id`,
        [workspaceId]
      );
      if (!quota.rowCount) {
        throw new Failure(409, "quota_exceeded", "Workspace record limit reached.");
      }
      const bodyPayload = tpl.bodySnippet
        ? { type: "doc", content: [{ type: "paragraph", text: tpl.bodySnippet }] }
        : { type: "doc", content: [] };
      await client.query(
        `INSERT INTO tantu.records(workspace_id, owner_id, kind, title, visibility, body)
         VALUES($1, $2, $3, $4, 'workspace', $5)`,
        [workspaceId, installerId, recordKind, cleanTitle.slice(0, 200), JSON.stringify(bodyPayload)]
      );
      appliedCount++;
    }
  }

  for (const view of kit.manifest.views ?? []) {
    const cleanViewName = view.name.trim().slice(0, 100);
    if (!cleanViewName) continue;
    const kind = view.target === "project" || view.target === "calendar" ? view.target : "collection";
    let resourceId = defaultCollectionRecordId;
    if (kind === "project") {
      const proj = await client.query<{ id: string }>(
        `SELECT id FROM tantu.projects WHERE workspace_id = $1 ORDER BY created_at ASC LIMIT 1`,
        [workspaceId]
      );
      resourceId = proj.rows[0]?.id ?? null;
    } else if (kind === "calendar") {
      resourceId = workspaceId;
    } else if (!resourceId) {
      const col = await client.query<{ recordId: string }>(
        `SELECT record_id AS "recordId" FROM tantu.collections WHERE workspace_id = $1 LIMIT 1`,
        [workspaceId]
      );
      resourceId = col.rows[0]?.recordId ?? null;
    }
    if (!resourceId) continue;

    const existingView = await client.query<{ id: string }>(
      `SELECT id FROM tantu.saved_views
       WHERE workspace_id = $1 AND lower(name) = lower($2)
       LIMIT 1`,
      [workspaceId, cleanViewName]
    );
    const choice = choices[view.name] ?? "preserve_local";
    const existingViewRow = existingView.rows[0];
    if (!existingViewRow) {
      await client.query(
        `INSERT INTO tantu.saved_views(workspace_id, kind, resource_id, owner_id, name, settings)
         VALUES($1, $2, $3, $4, $5, $6)`,
        [workspaceId, kind, resourceId, installerId, cleanViewName, JSON.stringify(view.filterJson ?? {})]
      );
      appliedCount++;
    } else if (choice === "replace") {
      await client.query(
        `UPDATE tantu.saved_views
         SET settings = $1, version = version + 1
         WHERE workspace_id = $2 AND id = $3`,
        [JSON.stringify(view.filterJson ?? {}), workspaceId, existingViewRow.id]
      );
      appliedCount++;
    }
  }

  for (const rule of kit.manifest.rules ?? []) {
    const cleanRuleName = rule.name.trim().slice(0, 100);
    if (!cleanRuleName || !ruleTriggers.has(rule.trigger)) continue;
    const existingRule = await client.query<{ id: string }>(
      `SELECT id FROM tantu.automation_rules
       WHERE workspace_id = $1 AND lower(name) = lower($2)
       LIMIT 1`,
      [workspaceId, cleanRuleName]
    );
    const choice = choices[rule.name] ?? "preserve_local";
    const actionPayload = JSON.stringify([{ type: rule.action || "notify", config: {} }]);
    const existingRuleRow = existingRule.rows[0];
    if (!existingRuleRow) {
      await client.query(
        `INSERT INTO tantu.automation_rules(workspace_id, owner_id, name, trigger_type, conditions, actions, is_enabled)
         VALUES($1, $2, $3, $4, '[]'::jsonb, $5::jsonb, true)`,
        [workspaceId, installerId, cleanRuleName, rule.trigger, actionPayload]
      );
      appliedCount++;
    } else if (choice === "replace") {
      await client.query(
        `UPDATE tantu.automation_rules
         SET trigger_type = $1, actions = $2::jsonb, version = version + 1
         WHERE workspace_id = $3 AND id = $4`,
        [rule.trigger, actionPayload, workspaceId, existingRuleRow.id]
      );
      appliedCount++;
    }
  }

  await client.query(
    `INSERT INTO tantu.workspace_kit_installations(
       workspace_id, kit_id, installed_version, applied_manifest, installed_by
     ) VALUES($1, $2, $3, $4, $5)
     ON CONFLICT (workspace_id, kit_id)
     DO UPDATE SET installed_version = EXCLUDED.installed_version,
                   applied_manifest = EXCLUDED.applied_manifest,
                   installed_by = EXCLUDED.installed_by,
                   installed_at = now()`,
    [workspaceId, kit.id, kit.version, JSON.stringify(kit.manifest), installerId]
  );

  return { installed: true, appliedCount };
}

function evaluateNode(raw: string, context: Record<string, unknown>, depth: number): string | number | boolean | null {
  if (depth > 20) {
    throw new Error("Formula nesting depth limit exceeded");
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("(") && trimmed.endsWith(")") && isBalancedWrapped(trimmed)) {
    return evaluateNode(trimmed.slice(1, -1), context, depth + 1);
  }

  const funcMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\(([\s\S]*)\)$/);
  if (funcMatch && funcMatch[1] !== undefined && funcMatch[2] !== undefined && isMatchingCallParen(trimmed, funcMatch[1].length)) {
    const fnName = funcMatch[1].toUpperCase();
    const args = splitFormulaArgs(funcMatch[2]);
    return evaluateFunction(fnName, args, context, depth + 1);
  }

  for (const op of ["==", "!=", ">=", "<=", ">", "<"] as const) {
    const split = splitBinaryOperator(trimmed, op);
    if (split) {
      const left = evaluateNode(split[0], context, depth + 1);
      const right = evaluateNode(split[1], context, depth + 1);
      if (op === "==") return left === right;
      if (op === "!=") return left !== right;
      if (typeof left === "number" && typeof right === "number") {
        if (op === ">=") return left >= right;
        if (op === "<=") return left <= right;
        if (op === ">") return left > right;
        return left < right;
      }
      const lStr = String(left ?? "");
      const rStr = String(right ?? "");
      if (op === ">=") return lStr >= rStr;
      if (op === "<=") return lStr <= rStr;
      if (op === ">") return lStr > rStr;
      return lStr < rStr;
    }
  }

  for (const ops of [["+", "-"], ["*", "/", "%"]] as const) {
    const split = splitBinary(trimmed, ops);
    if (split) {
      const left = Number(evaluateNode(split.left, context, depth + 1));
      const right = Number(evaluateNode(split.right, context, depth + 1));
      if (Number.isNaN(left) || Number.isNaN(right)) {
        throw new Error("Numeric operand expected");
      }
      if (split.op === "+") return Number((left + right).toFixed(4));
      if (split.op === "-") return Number((left - right).toFixed(4));
      if (split.op === "*") return Number((left * right).toFixed(4));
      if (split.op === "/") {
        if (right === 0) throw new Error("Division by zero");
        return Number((left / right).toFixed(4));
      }
      if (right === 0) throw new Error("Division by zero");
      return Number((left % right).toFixed(4));
    }
  }

  return resolveFormulaToken(trimmed, context);
}

function isBalancedWrapped(expr: string): boolean {
  let depth = 0;
  let inQuotes = false;
  let quoteChar = "";
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if ((ch === '"' || ch === "'") && (i === 0 || expr[i - 1] !== "\\")) {
      if (!inQuotes) {
        inQuotes = true;
        quoteChar = ch;
      } else if (ch === quoteChar) {
        inQuotes = false;
      }
    }
    if (inQuotes) continue;
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0 && i < expr.length - 1) return false;
    }
  }
  return depth === 0;
}

function isMatchingCallParen(expr: string, openIndex: number): boolean {
  if (expr[openIndex] !== "(") return false;
  let depth = 0;
  let inQuotes = false;
  let quoteChar = "";
  for (let i = openIndex; i < expr.length; i++) {
    const ch = expr[i];
    if ((ch === '"' || ch === "'") && (i === 0 || expr[i - 1] !== "\\")) {
      if (!inQuotes) {
        inQuotes = true;
        quoteChar = ch;
      } else if (ch === quoteChar) {
        inQuotes = false;
      }
    }
    if (inQuotes) continue;
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return i === expr.length - 1;
    }
  }
  return false;
}

function splitBinaryOperator(expr: string, op: string): [string, string] | null {
  let depth = 0;
  let inQuotes = false;
  let quoteChar = "";
  for (let i = 0; i <= expr.length - op.length; i++) {
    const ch = expr[i];
    if ((ch === '"' || ch === "'") && (i === 0 || expr[i - 1] !== "\\")) {
      if (!inQuotes) {
        inQuotes = true;
        quoteChar = ch;
      } else if (ch === quoteChar) {
        inQuotes = false;
      }
    }
    if (inQuotes) continue;
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth === 0 && expr.slice(i, i + op.length) === op) {
      if (op.length === 1 && (op === ">" || op === "<") && expr[i + 1] === "=") continue;
      if (i === 0) continue;
      return [expr.slice(0, i), expr.slice(i + op.length)];
    }
  }
  return null;
}

function splitBinary(
  expr: string,
  ops: readonly string[]
): { left: string; op: string; right: string } | null {
  let depth = 0;
  let inQuotes = false;
  let quoteChar = "";
  for (let i = expr.length - 1; i >= 1; i--) {
    const ch = expr[i];
    if (!ch) continue;
    if ((ch === '"' || ch === "'") && (i === 0 || expr[i - 1] !== "\\")) {
      if (!inQuotes) {
        inQuotes = true;
        quoteChar = ch;
      } else if (ch === quoteChar) {
        inQuotes = false;
      }
    }
    if (inQuotes) continue;
    if (ch === ")") depth++;
    else if (ch === "(") depth--;
    else if (depth === 0 && ops.includes(ch)) {
      const prev = expr.slice(0, i).trim();
      if (!prev) continue;
      if ((ch === "+" || ch === "-") && /[+\-*/%(<>=,]$/.test(prev)) continue;
      return { left: expr.slice(0, i), op: ch, right: expr.slice(i + 1) };
    }
  }
  return null;
}

function evaluateFunction(
  fnName: string,
  args: string[],
  context: Record<string, unknown>,
  depth: number
): string | number | boolean | null {
  switch (fnName) {
    case "CONCAT":
      return args.map((p) => String(evaluateNode(p, context, depth) ?? "")).join("");
    case "LOWER":
      return String(evaluateNode(args[0] ?? "", context, depth) ?? "").toLowerCase();
    case "UPPER":
      return String(evaluateNode(args[0] ?? "", context, depth) ?? "").toUpperCase();
    case "TRIM":
      return String(evaluateNode(args[0] ?? "", context, depth) ?? "").trim();
    case "LEN":
      return String(evaluateNode(args[0] ?? "", context, depth) ?? "").length;
    case "COALESCE": {
      for (const arg of args) {
        const val = evaluateNode(arg, context, depth);
        if (val !== null && val !== undefined && val !== "") return val;
      }
      return null;
    }
    case "AND":
      return args.every((arg) => Boolean(evaluateNode(arg, context, depth)));
    case "OR":
      return args.some((arg) => Boolean(evaluateNode(arg, context, depth)));
    case "NOT":
      return !evaluateNode(args[0] ?? "false", context, depth);
    case "IF": {
      if (args.length !== 3 || !args[0] || !args[1] || !args[2]) {
        throw new Error("IF requires exactly 3 arguments: condition, true_val, false_val");
      }
      const condVal = evaluateNode(args[0], context, depth);
      return condVal
        ? evaluateNode(args[1], context, depth)
        : evaluateNode(args[2], context, depth);
    }
    case "ROUND": {
      if (!args[0]) throw new Error("ROUND requires at least 1 argument");
      const num = Number(evaluateNode(args[0], context, depth));
      const decimals = args[1] ? Number(evaluateNode(args[1], context, depth)) : 0;
      if (Number.isNaN(num) || Number.isNaN(decimals)) throw new Error("ROUND requires numeric input");
      const factor = Math.pow(10, decimals);
      return Math.round(num * factor) / factor;
    }
    case "DAYS_BETWEEN": {
      if (args.length !== 2 || !args[0] || !args[1]) {
        throw new Error("DAYS_BETWEEN requires 2 dates");
      }
      const d1 = new Date(String(evaluateNode(args[0], context, depth)));
      const d2 = new Date(String(evaluateNode(args[1], context, depth)));
      if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) {
        throw new Error("Invalid date argument");
      }
      return Math.round(Math.abs(d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
    }
    default:
      throw new Error(`Unsupported formula function ${fnName}`);
  }
}

export function evaluateFormula(
  expression: string,
  context: Record<string, unknown> = {}
): FormulaEvaluationResult {
  const trimmed = expression.trim();
  if (!trimmed) {
    return { expression, result: null, error: null, evaluatedType: "null" };
  }

  try {
    const res = evaluateNode(trimmed, context, 0);
    return {
      expression,
      result: res,
      error: null,
      evaluatedType:
        typeof res === "number"
          ? "number"
          : typeof res === "boolean"
            ? "boolean"
            : res === null
              ? "null"
              : "string"
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Formula evaluation failed";
    return { expression, result: null, error: errorMsg, evaluatedType: "null" };
  }
}

function resolveFormulaToken(token: string, context: Record<string, unknown>): string | number | boolean | null {
  if (token.startsWith('"') && token.endsWith('"')) {
    return token.slice(1, -1);
  }
  if (token.startsWith("'") && token.endsWith("'")) {
    return token.slice(1, -1);
  }
  if (token === "true" || token === "TRUE") return true;
  if (token === "false" || token === "FALSE") return false;
  if (token === "null" || token === "NULL") return null;
  if (!Number.isNaN(Number(token))) return Number(token);

  if (Object.prototype.hasOwnProperty.call(context, token)) {
    const val = context[token];
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean" || val === null) {
      return val;
    }
    return val === undefined ? null : String(val);
  }
  return null;
}

function splitFormulaArgs(argsStr: string): string[] {
  const result: string[] = [];
  let current = "";
  let parenDepth = 0;
  let inQuotes = false;
  let quoteChar = "";

  for (let i = 0; i < argsStr.length; i++) {
    const char = argsStr[i];
    if ((char === '"' || char === "'") && (i === 0 || argsStr[i - 1] !== "\\")) {
      if (!inQuotes) {
        inQuotes = true;
        quoteChar = char;
      } else if (char === quoteChar) {
        inQuotes = false;
      }
    }
    if (!inQuotes) {
      if (char === "(") parenDepth++;
      else if (char === ")") parenDepth--;
    }

    if (char === "," && !inQuotes && parenDepth === 0) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  if (current.length > 0) {
    result.push(current);
  }

  return result;
}

export async function upsertSyncedBlock(
  client: PoolClient,
  workspaceId: string,
  canonicalEntityId: string,
  entityType: "page" | "task",
  content: Record<string, unknown>
): Promise<SyncedBlockRecord> {
  const targetRecord = await client.query(
    `SELECT id FROM tantu.records
     WHERE workspace_id = $1 AND id = $2 AND kind = $3 AND deleted_at IS NULL`,
    [workspaceId, canonicalEntityId, entityType]
  );
  if (targetRecord.rows.length === 0) {
    throw new Failure(404, "not_found", `Canonical ${entityType} record not found.`);
  }

  const result = await client.query(
    `INSERT INTO tantu.synced_blocks(
       workspace_id, canonical_entity_id, entity_type, content, version
     ) VALUES($1, $2, $3, $4, 1)
     ON CONFLICT (workspace_id, canonical_entity_id, entity_type)
     DO UPDATE SET content = EXCLUDED.content,
                   version = tantu.synced_blocks.version + 1,
                   updated_at = now()
     RETURNING
       id, workspace_id AS "workspaceId", canonical_entity_id AS "canonicalEntityId",
       entity_type AS "entityType", content, version,
       created_at::text AS "createdAt", updated_at::text AS "updatedAt"`,
    [workspaceId, canonicalEntityId, entityType, JSON.stringify(content)]
  );
  return result.rows[0] as SyncedBlockRecord;
}

export async function getSyncedBlock(
  client: PoolClient,
  workspaceId: string,
  blockId: string
): Promise<SyncedBlockRecord | null> {
  const result = await client.query(
    `SELECT id, workspace_id AS "workspaceId", canonical_entity_id AS "canonicalEntityId",
            entity_type AS "entityType", content, version,
            created_at::text AS "createdAt", updated_at::text AS "updatedAt"
     FROM tantu.synced_blocks
     WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, blockId]
  );
  if (result.rows.length === 0) return null;
  return result.rows[0] as SyncedBlockRecord;
}
