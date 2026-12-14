import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { Failure } from "../../platform/failure.js";
import {
  readLimit,
  decodeCursor,
  pageRows,
  type CursorPage
} from "../../platform/pagination.js";

export interface SharingExposurePreviewRecord {
  id: string;
  workspaceId: string;
  targetRecordId: string;
  targetRecordType: "page" | "task" | "project" | "collection";
  recipientEmail: string;
  accessLevel: "view" | "comment" | "edit" | "admin";
  inheritedAccess: Array<{ sourceId: string; sourceType: string; role: string }>;
  inaccessibleReferences: Array<{ referenceId: string; referenceType: string; title: string }>;
  exposureSummary: string;
  createdAt: string;
}

export interface HandoverPackRecord {
  id: string;
  workspaceId: string;
  title: string;
  fromUserId: string;
  toUserEmail: string;
  handoverToken: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  recordIds: string[];
  checklist: Array<{ task: string; completed: boolean }>;
  notes: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export interface KnowledgeFreshnessRecord {
  id: string;
  workspaceId: string;
  pageId: string;
  reviewCadenceDays: number;
  lastReviewedAt: string;
  freshnessStatus: "fresh" | "due_for_review" | "stale";
  sourceChangeAlerts: string[];
  updatedAt: string;
}

export interface ScenarioModification {
  entityId: string;
  field: string;
  baselineValue: unknown;
  simulatedValue: unknown;
}

export interface ScenarioImpactSummary {
  deadlineShiftDays: number;
  workloadDeltaHours: number;
  impactedCommitmentCount: number;
  feasibility: "feasible" | "tight" | "infeasible";
}

export interface ScenarioPlanRecord {
  id: string;
  workspaceId: string;
  name: string;
  baselineProjectId: string | null;
  description: string | null;
  modifications: ScenarioModification[];
  impactSummary: ScenarioImpactSummary;
  createdAt: string;
  updatedAt: string;
}

export interface AttentionBudgetRecord {
  workspaceId: string;
  userId: string;
  focusWindowStart: string;
  focusWindowEnd: string;
  batchingIntervalMinutes: number;
  urgentBypassEnabled: boolean;
}

export async function evaluateExposureMap(
  client: PoolClient,
  workspaceId: string,
  targetRecordId: string,
  targetRecordType: "page" | "task" | "project" | "collection",
  recipientEmail: string,
  accessLevel: "view" | "comment" | "edit" | "admin",
  evaluatedBy?: string
): Promise<SharingExposurePreviewRecord> {
  let targetTitle: string;
  let targetVisibility: string;
  let targetOwnerId: string;

  if (targetRecordType === "project") {
    const res = await client.query<{ id: string; title: string; visibility: string; owner_id: string }>(
      `SELECT id, title, visibility, owner_id FROM tantu.projects WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, targetRecordId]
    );
    if (!res.rows[0]) {
      throw new Failure(404, "not_found", "Target project not found.");
    }
    targetTitle = res.rows[0].title;
    targetVisibility = res.rows[0].visibility;
    targetOwnerId = res.rows[0].owner_id;
  } else if (targetRecordType === "collection") {
    const res = await client.query<{ id: string; title: string; visibility: string; owner_id: string }>(
      `SELECT r.id, r.title, r.visibility, r.owner_id
       FROM tantu.collections c
       JOIN tantu.records r ON r.id = c.record_id
       WHERE c.workspace_id = $1 AND c.record_id = $2 AND r.deleted_at IS NULL`,
      [workspaceId, targetRecordId]
    );
    if (!res.rows[0]) {
      throw new Failure(404, "not_found", "Target collection not found.");
    }
    targetTitle = res.rows[0].title;
    targetVisibility = res.rows[0].visibility;
    targetOwnerId = res.rows[0].owner_id;
  } else {
    const res = await client.query<{ id: string; title: string; visibility: string; owner_id: string }>(
      `SELECT id, title, visibility, owner_id
       FROM tantu.records
       WHERE workspace_id = $1 AND id = $2 AND kind = $3 AND deleted_at IS NULL`,
      [workspaceId, targetRecordId, targetRecordType]
    );
    if (!res.rows[0]) {
      throw new Failure(404, "not_found", `Target ${targetRecordType} not found.`);
    }
    targetTitle = res.rows[0].title;
    targetVisibility = res.rows[0].visibility;
    targetOwnerId = res.rows[0].owner_id;
  }

  const recipientRes = await client.query<{ userId: string; role: string }>(
    `SELECT m.user_id AS "userId", m.role
     FROM tantu.memberships m
     JOIN tantu.users u ON u.id = m.user_id
     WHERE m.workspace_id = $1 AND m.active AND lower(u.email) = lower($2)
     LIMIT 1`,
    [workspaceId, recipientEmail]
  );
  const recipient = recipientRes.rows[0] ?? null;

  const inheritedAccess: Array<{ sourceId: string; sourceType: string; role: string }> = [
    {
      sourceId: workspaceId,
      sourceType: "workspace",
      role: recipient ? recipient.role : "external_invitee"
    }
  ];

  const inaccessibleReferences: Array<{ referenceId: string; referenceType: string; title: string }> = [];

  if (targetRecordType === "project") {
    const refs = await client.query<{ recordId: string; type: string; visibility: string; ownerId: string; title: string }>(
      `SELECT pr.record_id AS "recordId", pr.type,
              COALESCE(r.visibility, 'workspace') AS visibility,
              COALESCE(r.owner_id, d.owner_id) AS "ownerId",
              COALESCE(r.title, d.title) AS title
       FROM tantu.project_references pr
       LEFT JOIN tantu.records r ON r.id = pr.record_id
       LEFT JOIN tantu.decisions d ON d.id = pr.record_id
       WHERE pr.workspace_id = $1 AND pr.project_id = $2`,
      [workspaceId, targetRecordId]
    );
    for (const ref of refs.rows) {
      if (ref.visibility === "private" && (!recipient || (ref.ownerId !== recipient.userId && recipient.role !== "owner" && recipient.role !== "admin"))) {
        inaccessibleReferences.push({
          referenceId: ref.recordId,
          referenceType: ref.type,
          title: ref.title
        });
      }
    }
  } else {
    const grantsRes = await client.query<{ userId: string; canEdit: boolean }>(
      `SELECT user_id AS "userId", can_edit AS "canEdit"
       FROM tantu.grants
       WHERE workspace_id = $1 AND record_id = $2`,
      [workspaceId, targetRecordId]
    );
    for (const g of grantsRes.rows) {
      if (recipient && g.userId === recipient.userId) {
        inheritedAccess.push({
          sourceId: targetRecordId,
          sourceType: "explicit_grant",
          role: g.canEdit ? "edit" : "view"
        });
      }
    }

    const rels = await client.query<{ targetId: string; kind: string; title: string; visibility: string; ownerId: string }>(
      `SELECT r.id AS "targetId", r.kind, r.title, r.visibility, r.owner_id AS "ownerId"
       FROM tantu.record_relations rr
       JOIN tantu.records r ON r.id = rr.target_id
       WHERE rr.workspace_id = $1 AND rr.source_id = $2 AND r.deleted_at IS NULL
       UNION
       SELECT r.id AS "targetId", r.kind, r.title, r.visibility, r.owner_id AS "ownerId"
       FROM tantu.knowledge_embeds ke
       JOIN tantu.records r ON r.id = ke.target_id
       WHERE ke.workspace_id = $1 AND ke.record_id = $2 AND r.deleted_at IS NULL`,
      [workspaceId, targetRecordId]
    );
    for (const rel of rels.rows) {
      if (rel.visibility === "private" && (!recipient || (rel.ownerId !== recipient.userId && rel.ownerId !== targetOwnerId))) {
        inaccessibleReferences.push({
          referenceId: rel.targetId,
          referenceType: rel.kind,
          title: rel.title
        });
      }
    }
  }

  const recipientLabel = recipient ? `${recipientEmail} (workspace ${recipient.role})` : `${recipientEmail} (not yet a workspace member)`;
  const refNote =
    inaccessibleReferences.length > 0
      ? ` ${inaccessibleReferences.length} linked private reference(s) will remain hidden.`
      : " All linked references are visible to the recipient.";
  const summary = `Sharing ${targetRecordType} '${targetTitle}' (${targetVisibility}) with ${recipientLabel} grants ${accessLevel} access.${refNote}`;

  const result = await client.query<{
    id: string;
    workspace_id: string;
    target_record_id: string;
    target_record_type: "page" | "task" | "project" | "collection";
    recipient_email: string;
    access_level: "view" | "comment" | "edit" | "admin";
    inherited_access: Array<{ sourceId: string; sourceType: string; role: string }>;
    inaccessible_references: Array<{ referenceId: string; referenceType: string; title: string }>;
    exposure_summary: string;
    created_at: string;
  }>(
    `INSERT INTO tantu.sharing_exposure_previews(
       workspace_id, target_record_id, target_record_type, recipient_email,
       access_level, inherited_access, inaccessible_references, exposure_summary, evaluated_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, workspace_id, target_record_id, target_record_type, recipient_email,
               access_level, inherited_access, inaccessible_references, exposure_summary, created_at`,
    [
      workspaceId,
      targetRecordId,
      targetRecordType,
      recipientEmail,
      accessLevel,
      JSON.stringify(inheritedAccess),
      JSON.stringify(inaccessibleReferences),
      summary,
      evaluatedBy ?? null
    ]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Failure(500, "internal_error", "Failed to evaluate exposure map");
  }

  return {
    id: row.id,
    workspaceId: row.workspace_id,
    targetRecordId: row.target_record_id,
    targetRecordType: row.target_record_type,
    recipientEmail: row.recipient_email,
    accessLevel: row.access_level,
    inheritedAccess: row.inherited_access,
    inaccessibleReferences: row.inaccessible_references,
    exposureSummary: row.exposure_summary,
    createdAt: row.created_at
  };
}

export async function listExposurePreviews(
  client: PoolClient,
  workspaceId: string
): Promise<SharingExposurePreviewRecord[]> {
  const page = await exposurePage(client, workspaceId, 50);
  return page.items;
}

export async function exposurePage(
  client: PoolClient,
  workspaceId: string,
  limit?: number,
  cursor?: string
): Promise<CursorPage<SharingExposurePreviewRecord>> {
  const pageLimit = readLimit(limit, 50, 100);
  const decoded = cursor ? decodeCursor<{ createdAt: string; id: string }>(cursor) : null;
  if (cursor && (!decoded || typeof decoded.createdAt !== "string" || typeof decoded.id !== "string")) {
    throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  }

  const params: unknown[] = [workspaceId];
  let cursorSql = "";
  if (decoded) {
    params.push(decoded.createdAt, decoded.id);
    cursorSql = `AND (created_at, id) < ($2::timestamptz, $3::uuid)`;
  }
  params.push(pageLimit + 1);

  const result = await client.query<{
    id: string;
    workspace_id: string;
    target_record_id: string;
    target_record_type: "page" | "task" | "project" | "collection";
    recipient_email: string;
    access_level: "view" | "comment" | "edit" | "admin";
    inherited_access: Array<{ sourceId: string; sourceType: string; role: string }>;
    inaccessible_references: Array<{ referenceId: string; referenceType: string; title: string }>;
    exposure_summary: string;
    created_at: string;
  }>(
    `SELECT id, workspace_id, target_record_id, target_record_type, recipient_email,
            access_level, inherited_access, inaccessible_references, exposure_summary, created_at
     FROM tantu.sharing_exposure_previews
     WHERE workspace_id = $1 ${cursorSql}
     ORDER BY created_at DESC, id DESC
     LIMIT $${params.length}`,
    params
  );

  const mapped = result.rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspace_id,
    targetRecordId: row.target_record_id,
    targetRecordType: row.target_record_type,
    recipientEmail: row.recipient_email,
    accessLevel: row.access_level,
    inheritedAccess: row.inherited_access,
    inaccessibleReferences: row.inaccessible_references,
    exposureSummary: row.exposure_summary,
    createdAt: row.created_at
  }));

  return pageRows(mapped, pageLimit, (row) => ({
    createdAt: row.createdAt,
    id: row.id
  }));
}

export async function createHandoverPack(
  client: PoolClient,
  workspaceId: string,
  params: {
    title: string;
    fromUserId: string;
    toUserEmail: string;
    recordIds: string[];
    checklist?: Array<{ task: string; completed: boolean }> | undefined;
    notes?: string | undefined;
    expiryDays?: number | undefined;
  }
): Promise<HandoverPackRecord> {
  const uniqueIds = Array.from(new Set(params.recordIds));
  if (uniqueIds.length === 0) {
    throw new Failure(400, "invalid_input", "At least one workspace record is required for a handover pack.");
  }
  const recordsCheck = await client.query<{ id: string }>(
    `SELECT id FROM tantu.records
     WHERE workspace_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL`,
    [workspaceId, uniqueIds]
  );
  if (recordsCheck.rows.length !== uniqueIds.length) {
    throw new Failure(404, "not_found", "One or more handover records do not exist in this workspace.");
  }

  const token = `hnd_${randomBytes(24).toString("hex")}`;
  const days = params.expiryDays && params.expiryDays > 0 ? params.expiryDays : 14;
  const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
  const defaultChecklist =
    params.checklist && params.checklist.length > 0
      ? params.checklist
      : [
          { task: "Review active task assignments and deadlines", completed: false },
          { task: "Inspect connected document pages and permissions", completed: false },
          { task: "Confirm delivery commitment handover with stakeholders", completed: false }
        ];

  const result = await client.query<{
    id: string;
    workspace_id: string;
    title: string;
    from_user_id: string;
    to_user_email: string;
    handover_token: string;
    status: "pending" | "accepted" | "revoked" | "expired";
    record_ids: string[];
    checklist: Array<{ task: string; completed: boolean }>;
    notes: string | null;
    expires_at: string;
    accepted_at: string | null;
    created_at: string;
  }>(
    `INSERT INTO tantu.handover_packs(
       workspace_id, title, from_user_id, to_user_email, handover_token,
       status, record_ids, checklist, notes, expires_at
     )
     VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8, $9)
     RETURNING id, workspace_id, title, from_user_id, to_user_email, handover_token,
               status, record_ids, checklist, notes, expires_at, accepted_at, created_at`,
    [
      workspaceId,
      params.title.trim(),
      params.fromUserId,
      params.toUserEmail.trim(),
      token,
      JSON.stringify(uniqueIds),
      JSON.stringify(defaultChecklist),
      params.notes ?? null,
      expiresAt
    ]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Failure(500, "internal_error", "Failed to create handover pack");
  }

  return {
    id: row.id,
    workspaceId: row.workspace_id,
    title: row.title,
    fromUserId: row.from_user_id,
    toUserEmail: row.to_user_email,
    handoverToken: row.handover_token,
    status: row.status,
    recordIds: row.record_ids,
    checklist: row.checklist,
    notes: row.notes,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    createdAt: row.created_at
  };
}

export async function listHandoverPacks(
  client: PoolClient,
  workspaceId: string
): Promise<HandoverPackRecord[]> {
  const page = await handoversPage(client, workspaceId, 50);
  return page.items;
}

export async function handoversPage(
  client: PoolClient,
  workspaceId: string,
  limit?: number,
  cursor?: string
): Promise<CursorPage<HandoverPackRecord>> {
  const pageLimit = readLimit(limit, 50, 100);
  const decoded = cursor ? decodeCursor<{ createdAt: string; id: string }>(cursor) : null;
  if (cursor && (!decoded || typeof decoded.createdAt !== "string" || typeof decoded.id !== "string")) {
    throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  }

  const params: unknown[] = [workspaceId];
  let cursorSql = "";
  if (decoded) {
    params.push(decoded.createdAt, decoded.id);
    cursorSql = `AND (created_at, id) < ($2::timestamptz, $3::uuid)`;
  }
  params.push(pageLimit + 1);

  const result = await client.query<{
    id: string;
    workspace_id: string;
    title: string;
    from_user_id: string;
    to_user_email: string;
    handover_token: string;
    status: "pending" | "accepted" | "revoked" | "expired";
    record_ids: string[];
    checklist: Array<{ task: string; completed: boolean }>;
    notes: string | null;
    expires_at: string;
    accepted_at: string | null;
    created_at: string;
  }>(
    `SELECT id, workspace_id, title, from_user_id, to_user_email, handover_token,
            status, record_ids, checklist, notes, expires_at, accepted_at, created_at
     FROM tantu.handover_packs
     WHERE workspace_id = $1 ${cursorSql}
     ORDER BY created_at DESC, id DESC
     LIMIT $${params.length}`,
    params
  );

  const now = Date.now();
  const mapped = result.rows.map((row) => {
    let status = row.status;
    if (status === "pending" && new Date(row.expires_at).getTime() < now) {
      status = "expired";
    }

    return {
      id: row.id,
      workspaceId: row.workspace_id,
      title: row.title,
      fromUserId: row.from_user_id,
      toUserEmail: row.to_user_email,
      handoverToken: row.handover_token,
      status,
      recordIds: row.record_ids,
      checklist: row.checklist,
      notes: row.notes,
      expiresAt: row.expires_at,
      acceptedAt: row.accepted_at,
      createdAt: row.created_at
    };
  });

  return pageRows(mapped, pageLimit, (row) => ({
    createdAt: row.createdAt,
    id: row.id
  }));
}

export async function acceptHandoverPack(
  client: PoolClient,
  workspaceId: string,
  handoverToken: string,
  actorUserId?: string
): Promise<boolean> {
  const locked = await client.query<{
    id: string;
    to_user_email: string;
    from_user_id: string;
    record_ids: string[];
    status: string;
    expires_at: Date;
  }>(
    `SELECT id, to_user_email, from_user_id, record_ids, status, expires_at
     FROM tantu.handover_packs
     WHERE workspace_id = $1 AND handover_token = $2
     FOR UPDATE`,
    [workspaceId, handoverToken]
  );

  const pack = locked.rows[0];
  if (!pack || pack.status !== "pending" || new Date(pack.expires_at).getTime() <= Date.now()) {
    return false;
  }

  let recipientId = actorUserId;
  if (actorUserId) {
    const actorRes = await client.query<{ email: string; role: string }>(
      `SELECT u.email, m.role
       FROM tantu.users u
       JOIN tantu.memberships m ON m.user_id = u.id AND m.workspace_id = $1 AND m.active
       WHERE u.id = $2`,
      [workspaceId, actorUserId]
    );
    const actor = actorRes.rows[0];
    if (!actor) {
      throw new Failure(403, "forbidden", "Active workspace membership required to accept handover.");
    }
    const isTargetRecipient = actor.email.toLowerCase() === pack.to_user_email.toLowerCase();
    const isAdmin = actor.role === "owner" || actor.role === "admin";
    if (!isTargetRecipient && !isAdmin) {
      throw new Failure(403, "forbidden", "Only the designated handover recipient or a workspace admin can accept this pack.");
    }
    if (!isTargetRecipient) {
      const targetUser = await client.query<{ id: string }>(
        `SELECT u.id FROM tantu.users u
         JOIN tantu.memberships m ON m.user_id = u.id AND m.workspace_id = $1 AND m.active
         WHERE lower(u.email) = lower($2) LIMIT 1`,
        [workspaceId, pack.to_user_email]
      );
      if (targetUser.rows[0]) {
        recipientId = targetUser.rows[0].id;
      }
    }
  }

  if (recipientId && Array.isArray(pack.record_ids) && pack.record_ids.length > 0) {
    await client.query(
      `UPDATE tantu.records
       SET owner_id = $1, updated_at = now()
       WHERE workspace_id = $2 AND id = ANY($3::uuid[]) AND deleted_at IS NULL`,
      [recipientId, workspaceId, pack.record_ids]
    );
  }

  await client.query(
    `UPDATE tantu.handover_packs
     SET status = 'accepted', accepted_at = now()
     WHERE id = $1`,
    [pack.id]
  );
  return true;
}

export async function revokeHandoverPack(
  client: PoolClient,
  workspaceId: string,
  packId: string
): Promise<boolean> {
  const result = await client.query(
    `UPDATE tantu.handover_packs
     SET status = 'revoked'
     WHERE workspace_id = $1 AND id = $2 AND status = 'pending'`,
    [workspaceId, packId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function listFreshnessReviews(
  client: PoolClient,
  workspaceId: string
): Promise<KnowledgeFreshnessRecord[]> {
  const page = await freshnessPage(client, workspaceId, 50);
  return page.items;
}

export async function freshnessPage(
  client: PoolClient,
  workspaceId: string,
  limit?: number,
  cursor?: string
): Promise<CursorPage<KnowledgeFreshnessRecord>> {
  const pageLimit = readLimit(limit, 50, 100);
  const decoded = cursor ? decodeCursor<{ updatedAt: string; id: string }>(cursor) : null;
  if (cursor && (!decoded || typeof decoded.updatedAt !== "string" || typeof decoded.id !== "string")) {
    throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  }

  const params: unknown[] = [workspaceId];
  let cursorSql = "";
  if (decoded) {
    params.push(decoded.updatedAt, decoded.id);
    cursorSql = `AND (f.updated_at, f.id) < ($2::timestamptz, $3::uuid)`;
  }
  params.push(pageLimit + 1);

  const result = await client.query<{
    id: string;
    workspace_id: string;
    page_id: string;
    review_cadence_days: number;
    last_reviewed_at: string;
    freshness_status: "fresh" | "due_for_review" | "stale";
    source_change_alerts: string[];
    updated_at: string;
  }>(
    `SELECT f.id, f.workspace_id, f.page_id, f.review_cadence_days, f.last_reviewed_at,
            f.freshness_status, f.source_change_alerts, f.updated_at
     FROM tantu.knowledge_freshness_reviews f
     WHERE f.workspace_id = $1 ${cursorSql}
     ORDER BY f.updated_at DESC, f.id DESC
     LIMIT $${params.length}`,
    params
  );

  const now = Date.now();
  const mapped: KnowledgeFreshnessRecord[] = [];
  for (const row of result.rows) {
    const lastRevMs = new Date(row.last_reviewed_at).getTime();
    const ageDays = (now - lastRevMs) / 86_400_000;
    let computedStatus: "fresh" | "due_for_review" | "stale" = "fresh";

    if (ageDays > row.review_cadence_days) {
      computedStatus = "stale";
    } else if (ageDays >= row.review_cadence_days * 0.8) {
      computedStatus = "due_for_review";
    }

    const alertsRes = await client.query<{ title: string }>(
      `SELECT DISTINCT r.title
       FROM tantu.records r
       WHERE r.workspace_id = $1
         AND r.deleted_at IS NULL
         AND r.updated_at > $2::timestamptz
         AND (
           r.id IN (SELECT target_id FROM tantu.knowledge_embeds WHERE workspace_id = $1 AND record_id = $3)
           OR r.id IN (SELECT target_id FROM tantu.record_relations WHERE workspace_id = $1 AND source_id = $3)
         )
       LIMIT 10`,
      [workspaceId, row.last_reviewed_at, row.page_id]
    );

    const dynamicAlerts = alertsRes.rows.map((a) => `Linked source '${a.title}' updated after last verification.`);
    const combinedAlerts =
      dynamicAlerts.length > 0 ? dynamicAlerts : Array.isArray(row.source_change_alerts) ? row.source_change_alerts : [];

    mapped.push({
      id: row.id,
      workspaceId: row.workspace_id,
      pageId: row.page_id,
      reviewCadenceDays: row.review_cadence_days,
      lastReviewedAt: row.last_reviewed_at,
      freshnessStatus: computedStatus,
      sourceChangeAlerts: combinedAlerts,
      updatedAt: row.updated_at
    });
  }

  return pageRows(mapped, pageLimit, (row) => ({
    updatedAt: row.updatedAt,
    id: row.id
  }));
}

export async function verifyFreshness(
  client: PoolClient,
  workspaceId: string,
  pageId: string,
  reviewCadenceDays = 90,
  verifiedBy?: string
): Promise<KnowledgeFreshnessRecord> {
  const pageRes = await client.query<{ id: string }>(
    `SELECT id FROM tantu.records
     WHERE workspace_id = $1 AND id = $2 AND kind = 'page' AND deleted_at IS NULL`,
    [workspaceId, pageId]
  );
  if (pageRes.rows.length === 0) {
    throw new Failure(404, "not_found", "Page not found for freshness verification.");
  }

  const result = await client.query<{
    id: string;
    workspace_id: string;
    page_id: string;
    review_cadence_days: number;
    last_reviewed_at: string;
    freshness_status: "fresh" | "due_for_review" | "stale";
    source_change_alerts: string[];
    updated_at: string;
  }>(
    `INSERT INTO tantu.knowledge_freshness_reviews(
       workspace_id, page_id, review_cadence_days, last_reviewed_at, last_reviewed_by,
       freshness_status, source_change_alerts, updated_at
     )
     VALUES ($1, $2, $3, now(), $4, 'fresh', '[]', now())
     ON CONFLICT (workspace_id, page_id) DO UPDATE
     SET last_reviewed_at = now(),
         last_reviewed_by = EXCLUDED.last_reviewed_by,
         review_cadence_days = EXCLUDED.review_cadence_days,
         freshness_status = 'fresh',
         source_change_alerts = '[]',
         updated_at = now()
     RETURNING id, workspace_id, page_id, review_cadence_days, last_reviewed_at,
               freshness_status, source_change_alerts, updated_at`,
    [workspaceId, pageId, reviewCadenceDays, verifiedBy ?? null]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Failure(500, "internal_error", "Failed to update page freshness");
  }

  return {
    id: row.id,
    workspaceId: row.workspace_id,
    pageId: row.page_id,
    reviewCadenceDays: row.review_cadence_days,
    lastReviewedAt: row.last_reviewed_at,
    freshnessStatus: row.freshness_status,
    sourceChangeAlerts: row.source_change_alerts,
    updatedAt: row.updated_at
  };
}

export function scenarioImpact(modifications: ScenarioModification[]): ScenarioImpactSummary {
  let deadlineShiftDays = 0;
  let workloadDeltaHours = 0;
  let impactedCommitmentCount = 0;

  for (const mod of modifications) {
    if (mod.field === "deadline" && typeof mod.baselineValue === "string" && typeof mod.simulatedValue === "string") {
      const bMs = new Date(mod.baselineValue).getTime();
      const sMs = new Date(mod.simulatedValue).getTime();
      if (!Number.isNaN(bMs) && !Number.isNaN(sMs)) {
        const deltaDays = Math.round((sMs - bMs) / 86_400_000);
        deadlineShiftDays += deltaDays;
        impactedCommitmentCount += 1;
      }
    } else if (mod.field === "estimateMinutes") {
      const bMin = typeof mod.baselineValue === "number" ? mod.baselineValue : 0;
      const sMin = typeof mod.simulatedValue === "number" ? mod.simulatedValue : 0;
      workloadDeltaHours += Math.round(((sMin - bMin) / 60) * 10) / 10;
      impactedCommitmentCount += 1;
    }
  }

  let feasibility: "feasible" | "tight" | "infeasible" = "feasible";
  if (deadlineShiftDays < -5 || workloadDeltaHours > 20) {
    feasibility = "infeasible";
  } else if (deadlineShiftDays < 0 || workloadDeltaHours > 5) {
    feasibility = "tight";
  }

  return {
    deadlineShiftDays,
    workloadDeltaHours,
    impactedCommitmentCount,
    feasibility
  };
}

export async function createScenarioPlan(
  client: PoolClient,
  workspaceId: string,
  params: {
    name: string;
    baselineProjectId?: string | undefined;
    description?: string | undefined;
    modifications: ScenarioModification[];
    createdBy?: string | undefined;
  }
): Promise<ScenarioPlanRecord> {
  const impactSummary = scenarioImpact(params.modifications);

  if (params.baselineProjectId) {
    const projectRes = await client.query<{ openTasks: number; baselineMinutes: number }>(
      `SELECT count(r.id)::int AS "openTasks",
              COALESCE(sum(COALESCE(r.estimate_minutes, 30)), 0)::int AS "baselineMinutes"
       FROM tantu.projects p
       LEFT JOIN tantu.project_tasks pt ON pt.project_id = p.id AND pt.workspace_id = p.workspace_id
       LEFT JOIN tantu.records r ON r.id = pt.task_id AND r.status = 'open' AND r.deleted_at IS NULL
       WHERE p.workspace_id = $1 AND p.id = $2
       GROUP BY p.id`,
      [workspaceId, params.baselineProjectId]
    );
    const baseline = projectRes.rows[0];
    if (!baseline) {
      throw new Failure(404, "not_found", "Baseline project not found in this workspace.");
    }
    const baselineHours = baseline.baselineMinutes / 60;
    const totalProjectedHours = baselineHours + impactSummary.workloadDeltaHours;
    if (impactSummary.impactedCommitmentCount === 0 && baseline.openTasks > 0) {
      impactSummary.impactedCommitmentCount = baseline.openTasks;
    }
    if (totalProjectedHours > 80 || impactSummary.deadlineShiftDays < -5 || impactSummary.workloadDeltaHours > 20) {
      impactSummary.feasibility = "infeasible";
    } else if (totalProjectedHours > 40 || impactSummary.deadlineShiftDays < 0 || impactSummary.workloadDeltaHours > 5) {
      impactSummary.feasibility = "tight";
    }
  }

  const result = await client.query<{
    id: string;
    workspace_id: string;
    name: string;
    baseline_project_id: string | null;
    description: string | null;
    modifications: ScenarioModification[];
    impact_summary: ScenarioImpactSummary;
    created_at: string;
    updated_at: string;
  }>(
    `INSERT INTO tantu.scenario_plans(
       workspace_id, name, baseline_project_id, description, modifications, impact_summary, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, workspace_id, name, baseline_project_id, description, modifications, impact_summary, created_at, updated_at`,
    [
      workspaceId,
      params.name.trim(),
      params.baselineProjectId ?? null,
      params.description ?? null,
      JSON.stringify(params.modifications),
      JSON.stringify(impactSummary),
      params.createdBy ?? null
    ]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Failure(500, "internal_error", "Failed to create scenario plan");
  }

  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    baselineProjectId: row.baseline_project_id,
    description: row.description,
    modifications: row.modifications,
    impactSummary: row.impact_summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export async function listScenarioPlans(
  client: PoolClient,
  workspaceId: string
): Promise<ScenarioPlanRecord[]> {
  const page = await scenariosPage(client, workspaceId, 50);
  return page.items;
}

export async function scenariosPage(
  client: PoolClient,
  workspaceId: string,
  limit?: number,
  cursor?: string
): Promise<CursorPage<ScenarioPlanRecord>> {
  const pageLimit = readLimit(limit, 50, 100);
  const decoded = cursor ? decodeCursor<{ createdAt: string; id: string }>(cursor) : null;
  if (cursor && (!decoded || typeof decoded.createdAt !== "string" || typeof decoded.id !== "string")) {
    throw new Failure(400, "invalid_cursor", "Pagination cursor is invalid.");
  }

  const params: unknown[] = [workspaceId];
  let cursorSql = "";
  if (decoded) {
    params.push(decoded.createdAt, decoded.id);
    cursorSql = `AND (created_at, id) < ($2::timestamptz, $3::uuid)`;
  }
  params.push(pageLimit + 1);

  const result = await client.query<{
    id: string;
    workspace_id: string;
    name: string;
    baseline_project_id: string | null;
    description: string | null;
    modifications: ScenarioModification[];
    impact_summary: ScenarioImpactSummary;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, workspace_id, name, baseline_project_id, description, modifications, impact_summary, created_at, updated_at
     FROM tantu.scenario_plans
     WHERE workspace_id = $1 ${cursorSql}
     ORDER BY created_at DESC, id DESC
     LIMIT $${params.length}`,
    params
  );

  const mapped = result.rows.map((row) => ({
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    baselineProjectId: row.baseline_project_id,
    description: row.description,
    modifications: row.modifications,
    impactSummary: row.impact_summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));

  return pageRows(mapped, pageLimit, (row) => ({
    createdAt: row.createdAt,
    id: row.id
  }));
}

export async function getAttentionBudget(
  client: PoolClient,
  workspaceId: string,
  userId: string
): Promise<AttentionBudgetRecord> {
  const result = await client.query<{
    workspace_id: string;
    user_id: string;
    focus_window_start: string;
    focus_window_end: string;
    batching_interval_minutes: number;
    urgent_bypass_enabled: boolean;
  }>(
    `SELECT workspace_id, user_id, focus_window_start, focus_window_end, batching_interval_minutes, urgent_bypass_enabled
     FROM tantu.attention_budgets
     WHERE workspace_id = $1 AND user_id = $2`,
    [workspaceId, userId]
  );

  const row = result.rows[0];
  if (!row) {
    return {
      workspaceId,
      userId,
      focusWindowStart: "09:00",
      focusWindowEnd: "12:00",
      batchingIntervalMinutes: 60,
      urgentBypassEnabled: true
    };
  }

  return {
    workspaceId: row.workspace_id,
    userId: row.user_id,
    focusWindowStart: row.focus_window_start,
    focusWindowEnd: row.focus_window_end,
    batchingIntervalMinutes: row.batching_interval_minutes,
    urgentBypassEnabled: row.urgent_bypass_enabled
  };
}

export async function updateBudget(
  client: PoolClient,
  workspaceId: string,
  userId: string,
  params: {
    focusWindowStart?: string | undefined;
    focusWindowEnd?: string | undefined;
    batchingIntervalMinutes?: number | undefined;
    urgentBypassEnabled?: boolean | undefined;
  }
): Promise<AttentionBudgetRecord> {
  const current = await getAttentionBudget(client, workspaceId, userId);

  const start = params.focusWindowStart ?? current.focusWindowStart;
  const end = params.focusWindowEnd ?? current.focusWindowEnd;
  const interval = params.batchingIntervalMinutes ?? current.batchingIntervalMinutes;
  const bypass = params.urgentBypassEnabled ?? current.urgentBypassEnabled;

  const result = await client.query<{
    workspace_id: string;
    user_id: string;
    focus_window_start: string;
    focus_window_end: string;
    batching_interval_minutes: number;
    urgent_bypass_enabled: boolean;
  }>(
    `INSERT INTO tantu.attention_budgets(
       workspace_id, user_id, focus_window_start, focus_window_end, batching_interval_minutes, urgent_bypass_enabled
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (workspace_id, user_id) DO UPDATE
     SET focus_window_start = EXCLUDED.focus_window_start,
         focus_window_end = EXCLUDED.focus_window_end,
         batching_interval_minutes = EXCLUDED.batching_interval_minutes,
         urgent_bypass_enabled = EXCLUDED.urgent_bypass_enabled,
         updated_at = now()
     RETURNING workspace_id, user_id, focus_window_start, focus_window_end, batching_interval_minutes, urgent_bypass_enabled`,
    [workspaceId, userId, start, end, interval, bypass]
  );

  const row = result.rows[0];
  if (!row) {
    throw new Failure(500, "internal_error", "Failed to update attention budget");
  }

  return {
    workspaceId: row.workspace_id,
    userId: row.user_id,
    focusWindowStart: row.focus_window_start,
    focusWindowEnd: row.focus_window_end,
    batchingIntervalMinutes: row.batching_interval_minutes,
    urgentBypassEnabled: row.urgent_bypass_enabled
  };
}
