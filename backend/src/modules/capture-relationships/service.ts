import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { Scope } from "../../platform/database/database.js";
import { Failure } from "../../platform/failure.js";
import type { CanonicalRecord } from "../work-management/contracts.js";
import { recordColumns } from "../work-management/contracts.js";
import type { Records } from "../work-management/service.js";

export type CaptureKind = "note" | "link" | "mail" | "request";
export type CaptureSourceType = "manual" | "mail" | "url" | "task";
export type CaptureStatus = "inbox" | "converted" | "dismissed";
export type PromiseConfirmationState = "inferred" | "confirmed";
export type PromiseStatus = "pending" | "fulfilled" | "broken";

export interface CaptureItem {
  id: string;
  workspaceId: string;
  userId: string;
  kind: CaptureKind;
  title: string;
  content: string;
  sourceType: CaptureSourceType;
  sourceId: string | null;
  sourceUrl: string | null;
  status: CaptureStatus;
  convertedRecordId: string | null;
  createdAt: string;
  version: number;
}

export interface PromiseItem {
  id: string;
  workspaceId: string;
  creatorId: string;
  creatorName?: string;
  responsibleId: string;
  responsibleName?: string;
  title: string;
  agreedDate: string | null;
  confirmationState: PromiseConfirmationState;
  status: PromiseStatus;
  sourceRecordId: string | null;
  taskId: string | null;
  taskTitle?: string | null;
  notes: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CaptureReviewPayload {
  captureId: string;
  title: string;
  visibility: "private" | "workspace";
  projectId: string | null;
  milestoneId: string | null;
  deadline: string | null;
  assigneeId: string | null;
  estimateMinutes: number | null;
  selectedExcerpts: string;
}

export function captureFingerprint(input: CaptureReviewPayload): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export async function createCaptureRecord(
  client: PoolClient,
  workspaceId: string,
  userId: string,
  input: {
    kind: CaptureKind;
    title: string;
    content?: string;
    sourceType?: CaptureSourceType;
    sourceId?: string | null;
    sourceUrl?: string | null;
  },
): Promise<CaptureItem> {
  const result = await client.query<CaptureItem>(
    `INSERT INTO tantu.capture_items(
      workspace_id, user_id, kind, title, content, source_type, source_id, source_url
    ) VALUES($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING
      id,
      workspace_id AS "workspaceId",
      user_id AS "userId",
      kind,
      title,
      content,
      source_type AS "sourceType",
      source_id AS "sourceId",
      source_url AS "sourceUrl",
      status,
      converted_record_id AS "convertedRecordId",
      created_at::text AS "createdAt",
      version`,
    [
      workspaceId,
      userId,
      input.kind,
      input.title.trim(),
      input.content ?? "",
      input.sourceType ?? "manual",
      input.sourceId ?? null,
      input.sourceUrl ?? null,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new Failure(500, "database_error", "Capture could not be created.");
  return row;
}

export async function convertCaptureToTask(
  client: PoolClient,
  workspaceId: string,
  userId: string,
  captureId: string,
  payload: CaptureReviewPayload,
  records?: Records,
  operationId: string = randomUUID(),
): Promise<{ task: CanonicalRecord; capture: CaptureItem }> {
  const captureResult = await client.query<CaptureItem>(
    `SELECT
      id,
      workspace_id AS "workspaceId",
      user_id AS "userId",
      kind,
      title,
      content,
      source_type AS "sourceType",
      source_id AS "sourceId",
      source_url AS "sourceUrl",
      status,
      converted_record_id AS "convertedRecordId",
      created_at::text AS "createdAt",
      version
    FROM tantu.capture_items
    WHERE id = $1 AND workspace_id = $2 FOR UPDATE`,
    [captureId, workspaceId],
  );
  const existingCapture = captureResult.rows[0];
  if (!existingCapture) {
    throw new Failure(404, "not_found", "Capture item not found.");
  }
  if (existingCapture.status === "dismissed") {
    throw new Failure(409, "capture_dismissed", "Dismissed capture items cannot be converted.");
  }
  if (existingCapture.status === "converted" && existingCapture.convertedRecordId) {
    const existingTask = await client.query<CanonicalRecord>(
      `SELECT ${recordColumns} FROM tantu.records WHERE id = $1`,
      [existingCapture.convertedRecordId],
    );
    if (existingTask.rows[0]) {
      return { task: existingTask.rows[0], capture: existingCapture };
    }
    throw new Failure(409, "capture_already_converted", "This capture item was already converted.");
  }

  if (payload.projectId) {
    const projectOk = await client.query("SELECT id FROM tantu.projects WHERE id=$1 AND tantu.can_project(id,true)", [payload.projectId]);
    if (!projectOk.rowCount) throw new Failure(404, "not_found", "Destination project is unavailable.");
  }
  if (payload.milestoneId) {
    if (!payload.projectId) throw new Failure(400, "project_required", "Select a project before assigning a milestone.");
    const milestoneOk = await client.query("SELECT id FROM tantu.milestones WHERE id=$1 AND project_id=$2", [payload.milestoneId, payload.projectId]);
    if (!milestoneOk.rowCount) throw new Failure(400, "milestone_unavailable", "Milestone does not belong to the selected project.");
  }
  if (payload.assigneeId) {
    const memberOk = await client.query("SELECT 1 FROM tantu.memberships WHERE workspace_id=$1 AND user_id=$2 AND active", [workspaceId, payload.assigneeId]);
    if (!memberOk.rowCount) throw new Failure(400, "assignee_unavailable", "Assignee must be an active workspace member.");
  }

  const excerptText = payload.selectedExcerpts || existingCapture.content;
  const taskBody = {
    type: "doc" as const,
    content: excerptText ? [{ type: "paragraph" as const, content: [{ type: "text" as const, text: excerptText }] }] : [],
  };

  let createdTask: CanonicalRecord | undefined;
  const scope: Scope = { workspaceId, userId };
  if (records) {
    const mutated = await records.mutateIn(client, scope, "task", operationId, {
      title: payload.title.trim(),
      visibility: payload.visibility,
      body: taskBody,
      deadline: payload.deadline,
      estimateMinutes: payload.estimateMinutes,
    });
    if ("deleted" in mutated) throw new Failure(500, "database_error", "Task record could not be created.");
    createdTask = mutated;
  } else {
    if (!(await client.query("UPDATE tantu.workspaces SET record_count=record_count+1 WHERE id=$1 AND record_count<10000 RETURNING id", [workspaceId])).rowCount) {
      throw new Failure(409, "quota_exceeded", "Workspace record limit reached.");
    }
    const taskResult = await client.query<CanonicalRecord>(
      `INSERT INTO tantu.records(
        workspace_id, owner_id, kind, visibility, title, body, deadline, estimate_minutes
      ) VALUES($1, $2, 'task', $3, $4, $5, $6, $7)
      RETURNING ${recordColumns}`,
      [
        workspaceId,
        userId,
        payload.visibility,
        payload.title.trim(),
        JSON.stringify(taskBody),
        payload.deadline,
        payload.estimateMinutes,
      ],
    );
    createdTask = taskResult.rows[0];
  }
  if (!createdTask) {
    throw new Failure(500, "database_error", "Task record could not be created.");
  }

  if (payload.projectId) {
    await client.query(
      "INSERT INTO tantu.project_tasks(workspace_id, project_id, task_id) VALUES($1, $2, $3) ON CONFLICT DO NOTHING",
      [workspaceId, payload.projectId, createdTask.id],
    );
  }

  if (payload.assigneeId || payload.milestoneId) {
    if (payload.assigneeId) {
      const canAssign = await client.query<{ ok: boolean }>("SELECT tantu.can_access_as($1,$2) AS ok", [createdTask.id, payload.assigneeId]);
      if (!canAssign.rows[0]?.ok) throw new Failure(400, "assignee_unavailable", "The assignee must have access to the converted task.");
    }
    await client.query(
      `INSERT INTO tantu.task_coordination(workspace_id, task_id, assignee_id, milestone_id)
       VALUES($1, $2, $3, $4)
       ON CONFLICT(task_id) DO UPDATE SET
         assignee_id = COALESCE(excluded.assignee_id, tantu.task_coordination.assignee_id),
         milestone_id = COALESCE(excluded.milestone_id, tantu.task_coordination.milestone_id),
         version = tantu.task_coordination.version + 1`,
      [workspaceId, createdTask.id, payload.assigneeId, payload.milestoneId],
    );
  }

  const updatedCaptureResult = await client.query<CaptureItem>(
    `UPDATE tantu.capture_items
     SET status = 'converted', converted_record_id = $1, version = version + 1
     WHERE id = $2
     RETURNING
       id,
       workspace_id AS "workspaceId",
       user_id AS "userId",
       kind,
       title,
       content,
       source_type AS "sourceType",
       source_id AS "sourceId",
       source_url AS "sourceUrl",
       status,
       converted_record_id AS "convertedRecordId",
       created_at::text AS "createdAt",
       version`,
    [createdTask.id, captureId],
  );
  const updatedCapture = updatedCaptureResult.rows[0];
  if (!updatedCapture) {
    throw new Failure(500, "database_error", "Capture status could not be updated.");
  }

  return { task: createdTask, capture: updatedCapture };
}
