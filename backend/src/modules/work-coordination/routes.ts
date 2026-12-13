import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { object, text, uuid, workspaceParams } from "../../http/schema.js";
import { Failure } from "../../platform/failure.js";
import { readLimit, decodeCursor, pageRows } from "../../platform/pagination.js";
import type { Identity } from "../workspace-access/service.js";
import type { Records } from "../work-management/service.js";
import type { CanonicalRecord } from "../work-management/contracts.js";
import { recordColumns } from "../work-management/contracts.js";
import { change, editableTask, receipt, versionConflict } from "../connected-work/change.js";
import { array, object as valueObject, string } from "../../platform/value.js";
import { graphLock, projectEdit, workFingerprint } from "./service.js";
import type { WorkAction, WorkTarget } from "./service.js";

const version = { type: "integer", minimum: 1 };
const nullableId = { anyOf: [uuid, { type: "null" }] };

function operationUuid(seed: string): string {
  const bytes = createHash("sha256").update(seed).digest();
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function coordinationRoutes(app: FastifyInstance, identity: Identity, records: Records): void {
  const db = identity.database;
  const root = "/api/v1/workspaces/:workspaceId";

  app.get<{ Params: { workspaceId: string; taskId: string } }>(
    root + "/tasks/:taskId/coordination",
    { schema: { params: object({ workspaceId: uuid, taskId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return db.transaction(scope, async (client) => {
        if (!(await client.query("SELECT id FROM tantu.records WHERE id=$1 AND kind='task'", [request.params.taskId])).rowCount) throw new Failure(404, "not_found", "Task is unavailable.");
        return {
          candidates: (await client.query('SELECT u.id,u.display_name AS name FROM tantu.memberships m JOIN tantu.users u ON u.id=m.user_id WHERE m.workspace_id=$1 AND m.active AND tantu.can_access_as($2,u.id) ORDER BY u.id LIMIT 100', [scope.workspaceId, request.params.taskId])).rows,
          milestones: (await client.query('SELECT m.id,m.title FROM tantu.milestones m JOIN tantu.project_tasks t ON t.project_id=m.project_id WHERE t.task_id=$1 ORDER BY m.id LIMIT 100', [request.params.taskId])).rows,
          details: (await client.query('SELECT CASE WHEN tantu.can_access(parent_task_id) THEN parent_task_id END AS "parentTaskId",CASE WHEN tantu.can_access_as(task_id,assignee_id) THEN assignee_id END AS "assigneeId",CASE WHEN EXISTS(SELECT 1 FROM tantu.milestones WHERE id=milestone_id) THEN milestone_id END AS "milestoneId",archived,version FROM tantu.task_coordination WHERE task_id=$1', [request.params.taskId])).rows[0] ?? { parentTaskId: null, assigneeId: null, milestoneId: null, archived: false, version: 0 },
          subtasks: (await client.query('SELECT id,title,status,version FROM tantu.records WHERE id IN(SELECT task_id FROM tantu.task_coordination WHERE parent_task_id=$1) ORDER BY id LIMIT 100', [request.params.taskId])).rows,
          prerequisites: (await client.query('SELECT r.id,r.title,r.status,r.deadline::text FROM tantu.records r WHERE r.id IN(SELECT prerequisite_id FROM tantu.task_dependencies WHERE dependent_id=$1) ORDER BY r.id LIMIT 100', [request.params.taskId])).rows,
        };
      });
    },
  );

  app.post<{ Params: { workspaceId: string; taskId: string }; Body: { parentTaskId: string | null; assigneeId: string | null; milestoneId: string | null; expectedVersion: number; operationId: string } }>(
    root + "/tasks/:taskId/coordination",
    { schema: { params: object({ workspaceId: uuid, taskId: uuid }), body: object({ parentTaskId: nullableId, assigneeId: nullableId, milestoneId: nullableId, expectedVersion: { type: "integer", minimum: 0 }, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      const input = request.body;
      try {
        return await change(db, scope, input.operationId, { command: "task.coordinate", ...request.params, ...input }, async (client) => {
          await graphLock(client, scope.workspaceId);
          for (const id of [request.params.taskId, ...(input.parentTaskId ? [input.parentTaskId] : [])].sort()) await editableTask(client, id);
          if (input.assigneeId && !(await client.query("SELECT 1 FROM tantu.memberships WHERE workspace_id=$1 AND user_id=$2 AND active AND tantu.can_access_as($3,$2) FOR SHARE", [scope.workspaceId, input.assigneeId, request.params.taskId])).rowCount) throw new Failure(400, "assignee_unavailable", "The assignee must currently have access to this task.");
          if (input.milestoneId && !(await client.query("SELECT 1 FROM tantu.milestones m JOIN tantu.project_tasks t ON t.project_id=m.project_id WHERE m.id=$1 AND t.task_id=$2", [input.milestoneId, request.params.taskId])).rowCount) throw new Failure(400, "milestone_unavailable", "Link this task to the milestone's project first.");
        }, async (client) => {
          const existing = (await client.query<{ version: number }>("SELECT version FROM tantu.task_coordination WHERE task_id=$1 FOR UPDATE", [request.params.taskId])).rows[0];
          if ((existing?.version ?? 0) !== input.expectedVersion) versionConflict();
          return receipt((await client.query('INSERT INTO tantu.task_coordination(workspace_id,task_id,parent_task_id,assignee_id,milestone_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(task_id) DO UPDATE SET parent_task_id=excluded.parent_task_id,assignee_id=excluded.assignee_id,milestone_id=excluded.milestone_id,version=tantu.task_coordination.version+1 RETURNING task_id AS id,version', [scope.workspaceId, request.params.taskId, input.parentTaskId, input.assigneeId, input.milestoneId])).rows[0]);
        });
      } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "23514") throw new Failure(409, "subtask_cycle", "This parent would create a subtask cycle.");
        throw error;
      }
    },
  );

  app.get<{ Params: { workspaceId: string; projectId: string } }>(
    root + "/projects/:projectId/coordination",
    { schema: { params: object({ workspaceId: uuid, projectId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return db.transaction(scope, async (client) => {
        if (!(await client.query("SELECT id FROM tantu.projects WHERE id=$1", [request.params.projectId])).rowCount) throw new Failure(404, "not_found", "Project is unavailable.");
        return {
          candidates: (await client.query('SELECT u.id,u.display_name AS name FROM tantu.memberships m JOIN tantu.users u ON u.id=m.user_id WHERE m.workspace_id=$1 AND m.active AND tantu.project_owned($2) ORDER BY u.id LIMIT 100', [scope.workspaceId, request.params.projectId])).rows,
          pages: (await client.query("SELECT id,title FROM tantu.records WHERE kind='page' ORDER BY id LIMIT 100")).rows,
          decisions: (await client.query("SELECT id,title FROM tantu.decisions WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100", [scope.workspaceId])).rows,
          references: (await client.query('SELECT p.record_id AS id,COALESCE(r.title,d.title) AS title,p.type FROM tantu.project_references p LEFT JOIN tantu.records r ON r.id=p.record_id LEFT JOIN tantu.decisions d ON d.id=p.record_id WHERE p.project_id=$1 AND COALESCE(r.id,d.id) IS NOT NULL ORDER BY p.record_id LIMIT 100', [request.params.projectId])).rows,
          members: (await client.query('SELECT m.user_id AS "userId",u.display_name AS name,m.permission FROM tantu.project_members m JOIN tantu.users u ON u.id=m.user_id JOIN tantu.memberships a ON a.workspace_id=m.workspace_id AND a.user_id=m.user_id AND a.active WHERE m.project_id=$1 ORDER BY m.user_id LIMIT 100', [request.params.projectId])).rows,
          milestones: (await client.query('SELECT m.id,m.title,m.deadline::text,m.version,(SELECT count(*)::int FROM tantu.records r JOIN tantu.task_coordination c ON c.task_id=r.id WHERE c.milestone_id=m.id AND NOT c.archived) AS total,(SELECT count(*)::int FROM tantu.records r JOIN tantu.task_coordination c ON c.task_id=r.id WHERE c.milestone_id=m.id AND NOT c.archived AND r.status=\'done\') AS done,(SELECT count(*)::int FROM tantu.records r JOIN tantu.task_coordination c ON c.task_id=r.id WHERE c.milestone_id=m.id AND NOT c.archived AND r.estimate_minutes IS NULL) AS missing_estimates FROM tantu.milestones m WHERE project_id=$1 ORDER BY deadline NULLS LAST,id LIMIT 100', [request.params.projectId])).rows,
          coverage: "current-access-only; canonical rollups; no projection lag",
        };
      });
    },
  );

  app.post<{ Params: { workspaceId: string; projectId: string }; Body: { userId: string; permission: "read" | "edit" | "remove"; expectedVersion?: number; operationId: string } }>(
    root + "/projects/:projectId/members",
    { schema: { params: object({ workspaceId: uuid, projectId: uuid }), body: object({ userId: uuid, permission: { enum: ["read", "edit", "remove"] }, expectedVersion: version, operationId: uuid }, ["userId", "permission", "operationId"]) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(db, scope, request.body.operationId, { command: "project.member", ...request.params, ...request.body }, async (client) => {
        const project = (await client.query<{ version: number }>("SELECT version FROM tantu.projects WHERE id=$1 AND owner_id=$2 FOR UPDATE", [request.params.projectId, scope.userId])).rows[0];
        if (!project) throw new Failure(404, "not_found", "Only the project owner can manage its members.");
        if (request.body.expectedVersion !== undefined && project.version !== request.body.expectedVersion) versionConflict();
        if (!(await client.query("SELECT 1 FROM tantu.memberships WHERE workspace_id=$1 AND user_id=$2 AND active FOR SHARE", [scope.workspaceId, request.body.userId])).rowCount) throw new Failure(400, "member_unavailable", "Choose an active workspace member.");
      }, async (client) => {
        if (request.body.permission === "remove") await client.query("DELETE FROM tantu.project_members WHERE project_id=$1 AND user_id=$2", [request.params.projectId, request.body.userId]);
        else await client.query("INSERT INTO tantu.project_members VALUES($1,$2,$3,$4) ON CONFLICT(project_id,user_id) DO UPDATE SET permission=excluded.permission", [scope.workspaceId, request.params.projectId, request.body.userId, request.body.permission]);
        return receipt((await client.query("UPDATE tantu.projects SET version=version+1 WHERE id=$1 RETURNING id,version", [request.params.projectId])).rows[0]);
      });
    },
  );

  app.post<{ Params: { workspaceId: string; projectId: string }; Body: { id?: string; title: string; deadline: string | null; expectedVersion: number; operationId: string } }>(
    root + "/projects/:projectId/milestones",
    { schema: { params: object({ workspaceId: uuid, projectId: uuid }), body: object({ id: uuid, title: { ...text(200), pattern: "\\S" }, deadline: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] }, expectedVersion: { type: "integer", minimum: 0 }, operationId: uuid }, ["title", "deadline", "expectedVersion", "operationId"]) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(db, scope, request.body.operationId, { command: "project.milestone", ...request.params, ...request.body }, (client) => projectEdit(client, request.params.projectId), async (client) => {
        const input = request.body;
        const result = input.id
          ? input.expectedVersion >= 1
            ? await client.query("UPDATE tantu.milestones SET title=$3,deadline=$4,version=version+1 WHERE id=$1 AND project_id=$2 AND version=$5 RETURNING id,version", [input.id, request.params.projectId, input.title.trim(), input.deadline, input.expectedVersion])
            : null
          : input.expectedVersion === 0
            ? await client.query("INSERT INTO tantu.milestones(workspace_id,project_id,title,deadline) SELECT $1,$2,$3,$4 WHERE (SELECT count(*) FROM tantu.milestones WHERE project_id=$2)<100 RETURNING id,version", [scope.workspaceId, request.params.projectId, input.title.trim(), input.deadline])
            : null;
        if (!result?.rows[0]) versionConflict();
        return receipt(result.rows[0]);
      });
    },
  );

  app.delete<{ Params: { workspaceId: string; projectId: string; milestoneId: string }; Body: { expectedVersion: number; operationId: string } }>(
    root + "/projects/:projectId/milestones/:milestoneId",
    { schema: { params: object({ workspaceId: uuid, projectId: uuid, milestoneId: uuid }), body: object({ expectedVersion: version, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(db, scope, request.body.operationId, { command: "project.milestone.delete", ...request.params, ...request.body }, (client) => projectEdit(client, request.params.projectId), async (client) => {
        const existing = (await client.query<{ id: string; version: number }>("SELECT id,version FROM tantu.milestones WHERE id=$1 AND project_id=$2 FOR UPDATE", [request.params.milestoneId, request.params.projectId])).rows[0];
        if (!existing) throw new Failure(404, "not_found", "Milestone is unavailable.");
        if (existing.version !== request.body.expectedVersion) versionConflict();
        await client.query("UPDATE tantu.task_coordination SET milestone_id=NULL,version=version+1 WHERE milestone_id=$1", [request.params.milestoneId]);
        await client.query("DELETE FROM tantu.milestones WHERE id=$1 AND project_id=$2", [request.params.milestoneId, request.params.projectId]);
        return { id: request.params.milestoneId, version: existing.version + 1 };
      });
    },
  );

  app.post<{ Params: { workspaceId: string }; Body: { action: WorkAction; targets: WorkTarget[]; cancelOwnBlocks: boolean } }>(
    root + "/work/review",
    { schema: { params: workspaceParams, body: object({ action: { enum: ["complete", "reopen", "archive", "unarchive", "delete", "restore"] }, targets: { type: "array", minItems: 1, maxItems: 50, items: object({ id: uuid, version }) }, cancelOwnBlocks: { type: "boolean" } }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      if (request.body.cancelOwnBlocks && !["complete", "delete", "archive"].includes(request.body.action)) throw new Failure(400, "invalid_block_action", "Only completion, deletion or archive reviews can cancel local blocks.");
      if (new Set(request.body.targets.map((t) => t.id)).size !== request.body.targets.length) throw new Failure(400, "duplicate_target", "Choose each task once.");
      return db.transaction(scope, async (client) => {
        await graphLock(client, scope.workspaceId);
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,53))", [scope.workspaceId + scope.userId]);
        const effect = await workFingerprint(client, request.body.targets, request.body.action);
        await client.query("DELETE FROM tantu.work_reviews WHERE expires_at<now()");
        if (Number((await client.query<{ count: string }>("SELECT count(*) FROM tantu.work_reviews")).rows[0]?.count) >= 100) throw new Failure(429, "review_limit", "Apply a review or wait for expiry.");
        const row = (await client.query<{ id: string }>("INSERT INTO tantu.work_reviews(workspace_id,user_id,payload,fingerprint) VALUES($1,$2,$3,$4) RETURNING id", [scope.workspaceId, scope.userId, JSON.stringify(request.body), effect.fingerprint])).rows[0];
        if (!row) throw new Error("Work review missing.");
        return {
          id: row.id,
          blocks: effect.blocks,
          dependencies: effect.dependencies,
          explanation: "Visible dependencies are evaluated against current canonical versions. A prerequisite due after its dependent is a deadline risk. This action never shifts dependent deadlines or external meetings; review affected work manually.",
          coverage: "current-access-only; only your local work blocks may be cancelled; external meetings are preserved",
          expiresInSeconds: 600,
        };
      });
    },
  );

  app.post<{ Params: { workspaceId: string }; Body: { reviewId: string; operationId: string } }>(
    root + "/work/apply",
    { schema: { params: workspaceParams, body: object({ reviewId: uuid, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(db, scope, request.body.operationId, { command: "work.apply", ...request.body }, async (client) => {
        await graphLock(client, scope.workspaceId);
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,53))", [scope.workspaceId + scope.userId]);
        if (!(await client.query("SELECT id FROM tantu.work_reviews WHERE id=$1", [request.body.reviewId])).rowCount) throw new Failure(404, "not_found", "Review is unavailable.");
      }, async (client) => {
        const review = (await client.query<{ payload: unknown; fingerprint: string }>("SELECT payload,fingerprint FROM tantu.work_reviews WHERE id=$1 AND expires_at>now() FOR UPDATE", [request.body.reviewId])).rows[0];
        if (!review) throw new Failure(409, "review_expired", "Review the work action again.");
        const payload = valueObject(review.payload);
        const action = ["complete", "reopen", "archive", "unarchive", "delete", "restore"].find((a) => a === payload.action);
        if (!(action === "complete" || action === "reopen" || action === "archive" || action === "unarchive" || action === "delete" || action === "restore")) throw new Error("Invalid persisted work action.");
        const targets = array(payload.targets).map((value) => {
          const row = valueObject(value);
          if (typeof row.version !== "number") throw new Error("Invalid target version.");
          return { id: string(row.id), version: row.version };
        });
        const effect = await workFingerprint(client, targets, action);
        if (effect.fingerprint !== review.fingerprint) versionConflict();
        for (const target of targets) {
          if (action === "restore") {
            const restored = (await client.query<CanonicalRecord>(`UPDATE tantu.records SET deleted_at=NULL,version=version+1,updated_at=now() WHERE id=$1 RETURNING ${recordColumns}`, [target.id])).rows[0];
            if (!restored) versionConflict();
            await client.query("INSERT INTO tantu.revisions(record_id,version,workspace_id,snapshot) VALUES($1,$2,$3,$4)", [restored.id, restored.version, scope.workspaceId, JSON.stringify(restored)]);
            const eventId = randomUUID();
            await client.query("INSERT INTO tantu.events(id,workspace_id,actor_id,record_id,type,record_version,correlation_id) VALUES($1,$2,$3,$4,'task.restored',$5,$6)", [eventId, scope.workspaceId, scope.userId, target.id, restored.version, request.body.operationId]);
            await records.queue.enqueue(client, "canonical-events", eventId, { ...scope, recordId: target.id });
          } else if (action === "archive" || action === "unarchive") {
            await client.query("INSERT INTO tantu.task_coordination(workspace_id,task_id,archived) VALUES($1,$2,$3) ON CONFLICT(task_id) DO UPDATE SET archived=excluded.archived,version=tantu.task_coordination.version+1", [scope.workspaceId, target.id, action === "archive"]);
            const eventId = randomUUID();
            await client.query("INSERT INTO tantu.events(id,workspace_id,actor_id,record_id,type,correlation_id) VALUES($1,$2,$3,$4,$5,$6)", [eventId, scope.workspaceId, scope.userId, target.id, action === "archive" ? "task.archived" : "task.unarchived", request.body.operationId]);
            await records.queue.enqueue(client, "canonical-events", eventId, { ...scope, recordId: target.id });
          } else {
            const current = (await client.query<CanonicalRecord>(`SELECT ${recordColumns} FROM tantu.records WHERE id=$1`, [target.id])).rows[0];
            if (!current) versionConflict();
            await records.mutateIn(client, scope, "task", operationUuid(`${request.body.operationId}:${target.id}`), action === "delete" ? undefined : { title: current.title, status: action === "complete" ? "done" : "open" }, target.id, target.version, false, true);
          }
        }
        if (payload.cancelOwnBlocks === true) {
          if (effect.blocks.some((value) => valueObject(value).locked === true)) throw new Failure(409, "block_locked", "Unlock reviewed local blocks before cancelling them.");
          await client.query("UPDATE tantu.work_blocks SET cancelled=true,version=version+1 WHERE task_id=ANY($1::uuid[]) AND NOT cancelled AND ends_at>now()", [targets.map((t) => t.id)]);
          await client.query("UPDATE tantu.calendar_states SET version=version+1 WHERE workspace_id=$1 AND user_id=$2", [scope.workspaceId, scope.userId]);
        }
        await client.query("DELETE FROM tantu.work_reviews WHERE id=$1", [request.body.reviewId]);
        return { id: request.body.reviewId, version: 1 };
      });
    },
  );

  app.get<{ Params: { workspaceId: string }; Querystring: { cursor?: string; limit?: string } }>(
    root + "/work/archived",
    { schema: { params: workspaceParams, querystring: object({ cursor: text(512), limit: { type: "string", pattern: "^(?:[1-9]|[1-9][0-9]|100)$" } }, []) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 50, 100);
      const decoded = decodeCursor(request.query.cursor);
      const cursorId = typeof decoded?.id === "string" ? decoded.id : null;
      return db.transaction(scope, async (client) => {
        const rows = (await client.query<{ id: string; title: string; version: number }>(
          "SELECT id,title,version FROM tantu.records WHERE kind='task' AND id IN(SELECT task_id FROM tantu.task_coordination WHERE archived) AND ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT $2",
          [cursorId, limit + 1],
        )).rows;
        return pageRows(rows, limit, (item) => ({ id: item.id }));
      });
    },
  );

  app.get<{ Params: { workspaceId: string }; Querystring: { cursor?: string; limit?: string } }>(
    root + "/work/trash",
    { schema: { params: workspaceParams, querystring: object({ cursor: text(512), limit: { type: "string", pattern: "^(?:[1-9]|[1-9][0-9]|100)$" } }, []) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 50, 100);
      const decoded = decodeCursor(request.query.cursor);
      const cursorUpdatedAt = typeof decoded?.updatedAt === "string" ? decoded.updatedAt : null;
      const cursorId = typeof decoded?.id === "string" ? decoded.id : null;
      return db.transaction(scope, async (client) => {
        await client.query("SELECT set_config('tantu.restoring','on',true)");
        const rows = (await client.query<{ id: string; title: string; version: number; updatedAt: string }>(
          "SELECT id,title,version,updated_at::text AS \"updatedAt\" FROM tantu.records WHERE kind='task' AND tantu.restorable(id) AND ($1::timestamptz IS NULL OR (updated_at,id)<($1::timestamptz,$2::uuid)) ORDER BY updated_at DESC,id DESC LIMIT $3",
          [cursorUpdatedAt, cursorId, limit + 1],
        )).rows;
        const page = pageRows(rows, limit, (item) => ({ updatedAt: item.updatedAt, id: item.id }));
        return { items: page.items.map(({ id, title, version }) => ({ id, title, version })), nextCursor: page.nextCursor, hasMore: page.hasMore };
      });
    },
  );

  app.post<{ Params: { workspaceId: string; projectId: string }; Body: { recordId: string; type: "page" | "decision"; linked: boolean; operationId: string } }>(
    root + "/projects/:projectId/references",
    { schema: { params: object({ workspaceId: uuid, projectId: uuid }), body: object({ recordId: uuid, type: { enum: ["page", "decision"] }, linked: { type: "boolean" }, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(db, scope, request.body.operationId, { command: "project.reference", ...request.params, ...request.body }, async (client) => {
        await projectEdit(client, request.params.projectId);
        if (request.body.type === "decision") {
          const isPage = (await client.query("SELECT id FROM tantu.records WHERE id=$1 AND kind='page' FOR SHARE", [request.body.recordId])).rowCount;
          const isDecision = (await client.query("SELECT id FROM tantu.decisions WHERE id=$1 AND workspace_id=$2 FOR SHARE", [request.body.recordId, scope.workspaceId])).rowCount;
          if (!isPage && !isDecision) throw new Failure(404, "not_found", "Source decision or page is unavailable.");
        } else if (!(await client.query("SELECT id FROM tantu.records WHERE id=$1 AND kind='page' FOR SHARE", [request.body.recordId])).rowCount) {
          throw new Failure(404, "not_found", "Source page is unavailable.");
        }
      }, async (client) => {
        if (request.body.linked) await client.query("INSERT INTO tantu.project_references VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [scope.workspaceId, request.params.projectId, request.body.recordId, request.body.type]);
        else await client.query("DELETE FROM tantu.project_references WHERE project_id=$1 AND record_id=$2 AND type=$3", [request.params.projectId, request.body.recordId, request.body.type]);
        return { id: request.params.projectId, version: 1 };
      });
    },
  );
}
