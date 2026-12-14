import type { PoolClient } from "pg";
import { Failure } from "../../platform/failure.js";
import {
  readLimit,
  decodeCursor,
  pageRows,
  type CursorPage
} from "../../platform/pagination.js";

export type DecisionStatus = "draft" | "confirmed" | "superseded" | "revoked";
export type ContextEntityType = "project" | "task" | "page" | "event" | "promise" | "decision";
export type ContextRelationshipType = "informs" | "decides" | "blocks" | "references" | "derives";

export interface DecisionRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  title: string;
  rationale: string;
  status: DecisionStatus;
  decisionDate: string;
  supportingEvidence: Array<{ id: string; type: string; title: string }>;
  affectedWorkIds: string[];
  supersededById: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DecisionRevisionRecord {
  id: string;
  decisionId: string;
  version: number;
  title: string;
  rationale: string;
  status: DecisionStatus;
  modifiedBy: string;
  createdAt: string;
}

export interface ContextNode {
  id: string;
  workspaceId: string;
  entityType: ContextEntityType;
  entityId: string;
  title: string;
  provenance: Record<string, unknown>;
  confirmed: boolean;
  createdAt: string;
}

export interface ContextEdge {
  id: string;
  workspaceId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationshipType: ContextRelationshipType;
  provenance: Record<string, unknown>;
  confirmed: boolean;
  createdAt: string;
}

export interface ContextGraphData {
  nodes: ContextNode[];
  edges: ContextEdge[];
}

async function checkWorkIds(
  client: PoolClient,
  workspaceId: string,
  affectedWorkIds: string[]
): Promise<void> {
  if (affectedWorkIds.length === 0) return;
  const uniqueIds = Array.from(new Set(affectedWorkIds));
  const result = await client.query<{ id: string }>(
    `SELECT id FROM tantu.records WHERE workspace_id = $1 AND id = ANY($2::uuid[])
     UNION
     SELECT id FROM tantu.projects WHERE workspace_id = $1 AND id = ANY($2::uuid[])`,
    [workspaceId, uniqueIds]
  );
  if (result.rows.length !== uniqueIds.length) {
    throw new Failure(404, "not_found", "One or more affected work items were not found in this workspace.");
  }
}

async function assertEntityExists(
  client: PoolClient,
  workspaceId: string,
  entityType: ContextEntityType,
  entityId: string
): Promise<void> {
  let exists: boolean;
  if (entityType === "project") {
    const res = await client.query(
      `SELECT 1 FROM tantu.projects WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, entityId]
    );
    exists = res.rows.length > 0;
  } else if (entityType === "decision") {
    const res = await client.query(
      `SELECT 1 FROM tantu.decisions WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, entityId]
    );
    exists = res.rows.length > 0;
  } else if (entityType === "event") {
    const res = await client.query(
      `SELECT 1 FROM tantu.work_blocks WHERE workspace_id = $1 AND id = $2
       UNION ALL
       SELECT 1 FROM tantu.meeting_briefs WHERE workspace_id = $1 AND id = $2
       LIMIT 1`,
      [workspaceId, entityId]
    );
    exists = res.rows.length > 0;
  } else {
    const res = await client.query(
      `SELECT 1 FROM tantu.records WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, entityId]
    );
    exists = res.rows.length > 0;
  }
  if (!exists) {
    throw new Failure(404, "not_found", `Referenced ${entityType} entity was not found.`);
  }
}

export async function createDecision(
  client: PoolClient,
  workspaceId: string,
  ownerId: string,
  input: {
    title: string;
    rationale: string;
    decisionDate?: string;
    supportingEvidence?: Array<{ id: string; type: string; title: string }>;
    affectedWorkIds?: string[];
  }
): Promise<DecisionRecord> {
  if (!input.title || input.title.trim().length === 0 || input.title.trim().length > 200) {
    throw new Failure(400, "invalid_input", "Decision title must be between 1 and 200 characters.");
  }
  if (!input.rationale || input.rationale.trim().length === 0) {
    throw new Failure(400, "invalid_input", "Decision rationale must be provided.");
  }
  const affectedWorkIds = input.affectedWorkIds ?? [];
  await checkWorkIds(client, workspaceId, affectedWorkIds);

  const result = await client.query(
    `INSERT INTO tantu.decisions(
      workspace_id, owner_id, title, rationale, status, decision_date,
      supporting_evidence, affected_work_ids, version
    ) VALUES($1, $2, $3, $4, 'confirmed', COALESCE($5::date, CURRENT_DATE), $6, $7, 1)
    RETURNING
      id, workspace_id AS "workspaceId", owner_id AS "ownerId",
      title, rationale, status, decision_date::text AS "decisionDate",
      supporting_evidence AS "supportingEvidence", affected_work_ids AS "affectedWorkIds",
      superseded_by_id AS "supersededById", version,
      created_at::text AS "createdAt", updated_at::text AS "updatedAt"`,
    [
      workspaceId,
      ownerId,
      input.title.trim(),
      input.rationale.trim(),
      input.decisionDate ?? null,
      JSON.stringify(input.supportingEvidence ?? []),
      JSON.stringify(affectedWorkIds)
    ]
  );

  const decision = result.rows[0] as DecisionRecord;

  await client.query(
    `INSERT INTO tantu.decision_revisions(
      decision_id, version, title, rationale, status, modified_by
    ) VALUES($1, 1, $2, $3, 'confirmed', $4)`,
    [decision.id, decision.title, decision.rationale, ownerId]
  );

  await upsertContextNode(client, workspaceId, "decision", decision.id, decision.title, { ownerId });

  return decision;
}

export async function listDecisions(
  client: PoolClient,
  workspaceId: string,
  status?: DecisionStatus
): Promise<DecisionRecord[]> {
  const page = await listDecisionsPage(client, workspaceId, status, 100);
  return page.items;
}

export async function listDecisionsPage(
  client: PoolClient,
  workspaceId: string,
  status?: DecisionStatus,
  limit?: number,
  cursor?: string
): Promise<CursorPage<DecisionRecord>> {
  const pageLimit = readLimit(limit, 50, 100);
  const decoded = cursor ? decodeCursor<{ decisionDate: string; createdAt: string; id: string }>(cursor) : null;
  if (cursor && (!decoded || typeof decoded.decisionDate !== "string" || typeof decoded.createdAt !== "string" || typeof decoded.id !== "string")) {
    throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  }

  const params: unknown[] = [workspaceId];
  const conditions = ["workspace_id = $1"];
  if (status) {
    params.push(status);
    conditions.push(`status = $${params.length}`);
  }
  if (decoded) {
    params.push(decoded.decisionDate, decoded.createdAt, decoded.id);
    const dIdx = params.length - 2;
    const cIdx = params.length - 1;
    const iIdx = params.length;
    conditions.push(`(decision_date, created_at, id) < ($${dIdx}::date, $${cIdx}::timestamptz, $${iIdx}::uuid)`);
  }
  params.push(pageLimit + 1);

  const result = await client.query(
    `SELECT id, workspace_id AS "workspaceId", owner_id AS "ownerId",
            title, rationale, status, decision_date::text AS "decisionDate",
            supporting_evidence AS "supportingEvidence", affected_work_ids AS "affectedWorkIds",
            superseded_by_id AS "supersededById", version,
            created_at::text AS "createdAt", updated_at::text AS "updatedAt"
     FROM tantu.decisions
     WHERE ${conditions.join(" AND ")}
     ORDER BY decision_date DESC, created_at DESC, id DESC
     LIMIT $${params.length}`,
    params
  );

  return pageRows(result.rows as DecisionRecord[], pageLimit, (row) => ({
    decisionDate: row.decisionDate,
    createdAt: row.createdAt,
    id: row.id
  }));
}

export async function getDecision(
  client: PoolClient,
  workspaceId: string,
  decisionId: string
): Promise<DecisionRecord | null> {
  const result = await client.query(
    `SELECT id, workspace_id AS "workspaceId", owner_id AS "ownerId",
            title, rationale, status, decision_date::text AS "decisionDate",
            supporting_evidence AS "supportingEvidence", affected_work_ids AS "affectedWorkIds",
            superseded_by_id AS "supersededById", version,
            created_at::text AS "createdAt", updated_at::text AS "updatedAt"
     FROM tantu.decisions
     WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, decisionId]
  );
  if (result.rows.length === 0) return null;
  return result.rows[0] as DecisionRecord;
}

export async function supersedeDecision(
  client: PoolClient,
  workspaceId: string,
  actorId: string,
  decisionId: string,
  input: {
    title: string;
    rationale: string;
    expectedVersion?: number;
    supportingEvidence?: Array<{ id: string; type: string; title: string }>;
    affectedWorkIds?: string[];
  }
): Promise<DecisionRecord> {
  const locked = await client.query(
    `SELECT id, workspace_id AS "workspaceId", owner_id AS "ownerId",
            title, rationale, status, decision_date::text AS "decisionDate",
            supporting_evidence AS "supportingEvidence", affected_work_ids AS "affectedWorkIds",
            superseded_by_id AS "supersededById", version,
            created_at::text AS "createdAt", updated_at::text AS "updatedAt"
     FROM tantu.decisions
     WHERE workspace_id = $1 AND id = $2
     FOR UPDATE`,
    [workspaceId, decisionId]
  );
  if (locked.rows.length === 0) {
    throw new Failure(404, "not_found", "Original decision not found.");
  }
  const existing = locked.rows[0] as DecisionRecord;
  if (existing.ownerId !== actorId) {
    throw new Failure(403, "forbidden", "Only the decision owner can supersede it.");
  }
  if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
    throw new Failure(409, "conflict", "Decision version conflict. Reload and retry.");
  }
  if (existing.status === "superseded" || existing.status === "revoked") {
    throw new Failure(409, "conflict", `This decision is already ${existing.status}.`);
  }

  const replacement = await createDecision(client, workspaceId, actorId, {
    title: input.title,
    rationale: input.rationale,
    supportingEvidence: input.supportingEvidence ?? existing.supportingEvidence,
    affectedWorkIds: input.affectedWorkIds ?? existing.affectedWorkIds
  });

  await client.query(
    `UPDATE tantu.decisions
     SET status = 'superseded', superseded_by_id = $1, version = version + 1, updated_at = now()
     WHERE workspace_id = $2 AND id = $3`,
    [replacement.id, workspaceId, decisionId]
  );

  await client.query(
    `INSERT INTO tantu.decision_revisions(
      decision_id, version, title, rationale, status, modified_by
    ) VALUES($1, $2, $3, $4, 'superseded', $5)`,
    [existing.id, existing.version + 1, existing.title, existing.rationale, actorId]
  );

  const oldNode = await upsertContextNode(client, workspaceId, "decision", existing.id, existing.title);
  const newNode = await upsertContextNode(client, workspaceId, "decision", replacement.id, replacement.title);
  await addContextEdge(client, workspaceId, newNode.id, oldNode.id, "derives", { action: "supersedes" });

  return replacement;
}

export async function getDecisionRevisions(
  client: PoolClient,
  decisionId: string
): Promise<DecisionRevisionRecord[]> {
  const result = await client.query(
    `SELECT id, decision_id AS "decisionId", version, title, rationale, status,
            modified_by AS "modifiedBy", created_at::text AS "createdAt"
     FROM tantu.decision_revisions
     WHERE decision_id = $1
     ORDER BY version DESC
     LIMIT 100`,
    [decisionId]
  );
  return result.rows as DecisionRevisionRecord[];
}

export async function decisionHistoryPage(
  client: PoolClient,
  workspaceId: string,
  decisionId: string,
  limit?: number,
  cursor?: string
): Promise<CursorPage<DecisionRevisionRecord>> {
  const existing = await getDecision(client, workspaceId, decisionId);
  if (!existing) {
    throw new Failure(404, "not_found", "Decision not found.");
  }

  const pageLimit = readLimit(limit, 50, 100);
  const decoded = cursor ? decodeCursor<{ version: number }>(cursor) : null;
  if (cursor && (!decoded || typeof decoded.version !== "number")) {
    throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  }

  const params: unknown[] = [decisionId];
  let cursorSql = "";
  if (decoded) {
    params.push(decoded.version);
    cursorSql = `AND version < $${params.length}`;
  }
  params.push(pageLimit + 1);

  const result = await client.query(
    `SELECT id, decision_id AS "decisionId", version, title, rationale, status,
            modified_by AS "modifiedBy", created_at::text AS "createdAt"
     FROM tantu.decision_revisions
     WHERE decision_id = $1 ${cursorSql}
     ORDER BY version DESC
     LIMIT $${params.length}`,
    params
  );

  return pageRows(result.rows as DecisionRevisionRecord[], pageLimit, (row) => ({
    version: row.version
  }));
}

export async function upsertContextNode(
  client: PoolClient,
  workspaceId: string,
  entityType: ContextEntityType,
  entityId: string,
  title: string,
  provenance: Record<string, unknown> = {},
  confirmed: boolean = true
): Promise<ContextNode> {
  if (!title || title.trim().length === 0 || title.trim().length > 200) {
    throw new Failure(400, "invalid_input", "Context node title must be between 1 and 200 characters.");
  }
  await assertEntityExists(client, workspaceId, entityType, entityId);

  const result = await client.query(
    `INSERT INTO tantu.context_nodes(
      workspace_id, entity_type, entity_id, title, provenance, confirmed
    ) VALUES($1, $2, $3, $4, $5, $6)
    ON CONFLICT (workspace_id, entity_type, entity_id)
    DO UPDATE SET title = EXCLUDED.title, provenance = EXCLUDED.provenance, confirmed = EXCLUDED.confirmed
    RETURNING
      id, workspace_id AS "workspaceId", entity_type AS "entityType",
      entity_id AS "entityId", title, provenance, confirmed,
      created_at::text AS "createdAt"`,
    [workspaceId, entityType, entityId, title.trim(), JSON.stringify(provenance), confirmed]
  );
  return result.rows[0] as ContextNode;
}

export async function addContextEdge(
  client: PoolClient,
  workspaceId: string,
  sourceNodeId: string,
  targetNodeId: string,
  relationshipType: ContextRelationshipType,
  provenance: Record<string, unknown> = {},
  confirmed: boolean = true
): Promise<ContextEdge> {
  if (sourceNodeId === targetNodeId) {
    throw new Failure(400, "invalid_input", "Self-referential context edges are not allowed.");
  }
  const result = await client.query(
    `INSERT INTO tantu.context_edges(
      workspace_id, source_node_id, target_node_id, relationship_type, provenance, confirmed
    ) VALUES($1, $2, $3, $4, $5, $6)
    ON CONFLICT (source_node_id, target_node_id, relationship_type)
    DO UPDATE SET provenance = EXCLUDED.provenance, confirmed = EXCLUDED.confirmed
    RETURNING
      id, workspace_id AS "workspaceId", source_node_id AS "sourceNodeId",
      target_node_id AS "targetNodeId", relationship_type AS "relationshipType",
      provenance, confirmed, created_at::text AS "createdAt"`,
    [workspaceId, sourceNodeId, targetNodeId, relationshipType, JSON.stringify(provenance), confirmed]
  );
  return result.rows[0] as ContextEdge;
}

export async function queryContextGraph(
  client: PoolClient,
  workspaceId: string,
  rootEntityId?: string,
  depth: number = 2
): Promise<ContextGraphData> {
  const boundedDepth = Math.min(Math.max(depth, 1), 5);

  if (!rootEntityId) {
    const nodesResult = await client.query(
      `SELECT id, workspace_id AS "workspaceId", entity_type AS "entityType",
              entity_id AS "entityId", title, provenance, confirmed,
              created_at::text AS "createdAt"
       FROM tantu.context_nodes
       WHERE workspace_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      [workspaceId]
    );

    const nodeIds = nodesResult.rows.map((n: { id: string }) => n.id);
    if (nodeIds.length === 0) {
      return { nodes: [], edges: [] };
    }

    const edgesResult = await client.query(
      `SELECT id, workspace_id AS "workspaceId", source_node_id AS "sourceNodeId",
              target_node_id AS "targetNodeId", relationship_type AS "relationshipType",
              provenance, confirmed, created_at::text AS "createdAt"
       FROM tantu.context_edges
       WHERE workspace_id = $1
         AND source_node_id = ANY($2::uuid[])
         AND target_node_id = ANY($2::uuid[])
       ORDER BY created_at DESC, id DESC
       LIMIT 200`,
      [workspaceId, nodeIds]
    );

    return {
      nodes: nodesResult.rows as ContextNode[],
      edges: edgesResult.rows as ContextEdge[]
    };
  }

  const nodesResult = await client.query(
    `WITH RECURSIVE graph_nodes AS (
      SELECT id, workspace_id, entity_type, entity_id, title, provenance, confirmed, created_at,
             1 AS depth, ARRAY[id] AS visited
      FROM tantu.context_nodes
      WHERE workspace_id = $1 AND entity_id = $2::uuid

      UNION ALL

      SELECT n.id, n.workspace_id, n.entity_type, n.entity_id, n.title, n.provenance, n.confirmed, n.created_at,
             gn.depth + 1, gn.visited || n.id
      FROM tantu.context_nodes n
      JOIN tantu.context_edges e ON e.workspace_id = $1 AND (
        (e.source_node_id = gn.id AND e.target_node_id = n.id)
        OR (e.target_node_id = gn.id AND e.source_node_id = n.id)
      )
      JOIN graph_nodes gn ON gn.depth < $3
      WHERE n.workspace_id = $1 AND NOT (n.id = ANY(gn.visited))
    )
    SELECT DISTINCT ON (id)
           id, workspace_id AS "workspaceId", entity_type AS "entityType",
           entity_id AS "entityId", title, provenance, confirmed,
           created_at::text AS "createdAt"
    FROM graph_nodes
    ORDER BY id, depth ASC
    LIMIT 100`,
    [workspaceId, rootEntityId, boundedDepth]
  );

  const nodeIds = nodesResult.rows.map((n: { id: string }) => n.id);
  if (nodeIds.length === 0) {
    return { nodes: [], edges: [] };
  }

  const edgesResult = await client.query(
    `SELECT id, workspace_id AS "workspaceId", source_node_id AS "sourceNodeId",
            target_node_id AS "targetNodeId", relationship_type AS "relationshipType",
            provenance, confirmed, created_at::text AS "createdAt"
     FROM tantu.context_edges
     WHERE workspace_id = $1
       AND source_node_id = ANY($2::uuid[])
       AND target_node_id = ANY($2::uuid[])
     ORDER BY created_at DESC, id DESC
     LIMIT 200`,
    [workspaceId, nodeIds]
  );

  return {
    nodes: nodesResult.rows as ContextNode[],
    edges: edgesResult.rows as ContextEdge[]
  };
}
