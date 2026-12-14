import type { FastifyInstance } from "fastify";
import type { Identity } from "../workspace-access/service.js";
import { object, text, uuid, workspaceParams } from "../../http/schema.js";
import { change, editableTask, receipt, versionConflict } from "../connected-work/change.js";
import { Failure } from "../../platform/failure.js";
import { readLimit, decodeCursor, pageRows } from "../../platform/pagination.js";
import { recordColumns } from "../work-management/contracts.js";
import type { CanonicalRecord } from "../work-management/contracts.js";

interface Project { id: string; title: string; ownerId: string; visibility: "private" | "workspace"; state: string; deadline: string | null; version: number }
const columns = 'id,title,owner_id AS "ownerId",visibility,state,deadline::text,version,tantu.can_project(id,true) AS "canEdit"';
const projectParams = object({ workspaceId: uuid, projectId: uuid });
const version = { type: "integer", minimum: 1 };
const createFields = {
  title: { ...text(200), pattern: "\\S" },
  visibility: { enum: ["private", "workspace"] },
  state: { enum: ["planning", "active", "at-risk", "completed", "archived"] },
  deadline: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
  operationId: uuid,
};
const patchFields = {
  ...createFields,
  expectedVersion: version,
};

export function projectRoutes(app: FastifyInstance, identity: Identity): void {
  const db = identity.database;
  const base = "/api/v1/workspaces/:workspaceId/projects";

  app.get<{ Params: { workspaceId: string }; Querystring: { cursor?: string; limit?: string } }>(
    base,
    { schema: { params: workspaceParams, querystring: object({ cursor: uuid, limit: { type: "string", pattern: "^(?:[1-9]|[1-4][0-9]|50)$" } }, []) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 50, 50);
      return db.transaction(scope, async (client) => {
        const rows = (await client.query<Project>(
          `SELECT ${columns} FROM tantu.projects WHERE ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT $2`,
          [request.query.cursor ?? null, limit + 1],
        )).rows;
        const items = rows.slice(0, limit);
        return { items, nextCursor: rows.length > limit ? items.at(-1)?.id ?? null : null };
      });
    },
  );

  app.post<{ Params: { workspaceId: string }; Body: { title: string; visibility: "private" | "workspace"; state: string; deadline: string | null; operationId: string } }>(
    base,
    { schema: { params: workspaceParams, body: object(createFields) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      const input = request.body;
      return change(db, scope, input.operationId, { action: "project.create", input }, async (client) => {
        await identity.requireContributor(client, scope);
        const counts = (await client.query<{ project_count: number }>("SELECT project_count FROM tantu.workspace_counts($1)", [scope.workspaceId])).rows[0];
        if ((counts?.project_count ?? 0) >= 1000) throw new Failure(409, "quota_exceeded", "Project limit reached.");
      }, async (client) => {
        const result = await client.query(
          "INSERT INTO tantu.projects(workspace_id,owner_id,title,visibility,state,deadline) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,version",
          [scope.workspaceId, scope.userId, input.title.trim(), input.visibility, input.state, input.deadline],
        );
        return receipt(result.rows[0]);
      });
    },
  );

  app.patch<{ Params: { workspaceId: string; projectId: string }; Body: { title?: string; visibility?: "private" | "workspace"; state?: string; deadline?: string | null; operationId: string; expectedVersion: number } }>(
    base + "/:projectId",
    { schema: { params: projectParams, body: { ...object(patchFields, ["operationId", "expectedVersion"]), minProperties: 3 } } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      const input = request.body;
      return change(db, scope, input.operationId, { action: "project.update", id: request.params.projectId, input }, async (client) => {
        if (!(await client.query("SELECT id FROM tantu.projects WHERE id=$1 AND tantu.can_project(id,true) FOR UPDATE", [request.params.projectId])).rowCount) {
          throw new Failure(404, "not_found", "Project is unavailable.");
        }
      }, async (client) => {
        if (input.visibility !== undefined && (await client.query("SELECT id FROM tantu.projects WHERE id=$1 AND owner_id<>$2 AND visibility<>$3", [request.params.projectId, scope.userId, input.visibility])).rowCount) {
          throw new Failure(403, "forbidden", "Only the project owner can change visibility.");
        }
        const current = (await client.query<Project>(`SELECT ${columns} FROM tantu.projects WHERE id=$1 FOR UPDATE`, [request.params.projectId])).rows[0];
        if (!current || current.version !== input.expectedVersion) versionConflict();
        const nextTitle = input.title !== undefined ? input.title.trim() : current.title;
        const nextVisibility = input.visibility ?? current.visibility;
        const nextState = input.state ?? current.state;
        const nextDeadline = input.deadline === undefined ? current.deadline : input.deadline;
        const result = await client.query(
          "UPDATE tantu.projects SET title=$2,visibility=$3,state=$4,deadline=$5,version=version+1 WHERE id=$1 AND version=$6 RETURNING id,version",
          [request.params.projectId, nextTitle, nextVisibility, nextState, nextDeadline, input.expectedVersion],
        );
        if (!result.rows[0]) versionConflict();
        return receipt(result.rows[0]);
      });
    },
  );

  app.get<{ Params: { workspaceId: string; projectId: string }; Querystring: { cursor?: string; limit?: string } }>(
    base + "/:projectId",
    { schema: { params: projectParams, querystring: object({ cursor: text(512), limit: { type: "string", pattern: "^(?:[1-9]|[1-9][0-9]|[1-4][0-9]{2}|500)$" } }, []) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 500, 500);
      const decoded = decodeCursor(request.query.cursor);
      const cursorId = typeof decoded?.id === "string" ? decoded.id : null;
      return db.transaction(scope, async (client) => {
        const project = (await client.query<Project>(`SELECT ${columns} FROM tantu.projects WHERE id=$1`, [request.params.projectId])).rows[0];
        if (!project) throw new Failure(404, "not_found", "Project is unavailable.");
        const tasks = (await client.query<CanonicalRecord>(
          `SELECT ${recordColumns} FROM tantu.records WHERE kind='task' AND NOT EXISTS(SELECT 1 FROM tantu.task_coordination c WHERE c.task_id=records.id AND c.archived) AND id IN (SELECT task_id FROM tantu.project_tasks WHERE project_id=$1) AND ($2::uuid IS NULL OR id>$2) ORDER BY deadline NULLS LAST,id LIMIT $3`,
          [project.id, cursorId, limit + 1],
        )).rows;
        const counts = (await client.query<{ total: number; done: number; estimated: number; minutes: number }>(
          "SELECT count(*)::int AS total,count(*) FILTER(WHERE status='done')::int AS done,count(estimate_minutes)::int AS estimated,coalesce(sum(estimate_minutes),0)::int AS minutes FROM tantu.records WHERE kind='task' AND NOT EXISTS(SELECT 1 FROM tantu.task_coordination c WHERE c.task_id=records.id AND c.archived) AND id IN (SELECT task_id FROM tantu.project_tasks WHERE project_id=$1)",
          [project.id],
        )).rows[0];
        const dependencies = (await client.query(
          'SELECT prerequisite_id AS "prerequisiteId",dependent_id AS "dependentId" FROM tantu.task_dependencies WHERE dependent_id IN (SELECT task_id FROM tantu.project_tasks WHERE project_id=$1) ORDER BY prerequisite_id,dependent_id LIMIT 1001',
          [project.id],
        )).rows;
        const paged = pageRows(tasks, limit, (item) => ({ id: item.id }));
        return {
          project,
          items: paged.items,
          nextCursor: paged.nextCursor,
          truncated: paged.hasMore,
          dependenciesTruncated: dependencies.length > 1000,
          rollup: counts,
          coverage: "current-access-only",
          dependencies: dependencies.slice(0, 1000),
        };
      });
    },
  );

  app.post<{ Params: { workspaceId: string; projectId: string }; Body: { taskId: string; linked: boolean; operationId: string; expectedVersion: number } }>(
    base + "/:projectId/tasks",
    { schema: { params: projectParams, body: object({ taskId: uuid, linked: { type: "boolean" }, operationId: uuid, expectedVersion: version }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(db, scope, request.body.operationId, { action: "project.link", ...request.params, ...request.body }, async (client) => {
        if (!(await client.query("SELECT id FROM tantu.projects WHERE id=$1 AND tantu.can_project(id,true) FOR UPDATE", [request.params.projectId])).rowCount) throw new Failure(404, "not_found", "Project is unavailable.");
        await editableTask(client, request.body.taskId);
      }, async (client) => {
        const updated = (await client.query("UPDATE tantu.projects SET version=version+1 WHERE id=$1 AND version=$2 RETURNING id,version", [request.params.projectId, request.body.expectedVersion])).rows[0];
        if (!updated) versionConflict();
        if (request.body.linked) await client.query("INSERT INTO tantu.project_tasks VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [scope.workspaceId, request.params.projectId, request.body.taskId]);
        else await client.query("DELETE FROM tantu.project_tasks WHERE project_id=$1 AND task_id=$2", [request.params.projectId, request.body.taskId]);
        return receipt(updated);
      });
    },
  );

  app.post<{ Params: { workspaceId: string }; Body: { prerequisiteId: string; dependentId: string; linked: boolean; operationId: string } }>(
    "/api/v1/workspaces/:workspaceId/dependencies",
    { schema: { params: workspaceParams, body: object({ prerequisiteId: uuid, dependentId: uuid, linked: { type: "boolean" }, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      try {
        return await change(db, scope, request.body.operationId, { action: "dependency", ...request.body }, async (client) => {
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,123))", [scope.workspaceId]);
          for (const id of [request.body.prerequisiteId, request.body.dependentId].sort()) await editableTask(client, id);
        }, async (client) => {
          if (request.body.linked) await client.query("INSERT INTO tantu.task_dependencies VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [scope.workspaceId, request.body.prerequisiteId, request.body.dependentId]);
          else await client.query("DELETE FROM tantu.task_dependencies WHERE prerequisite_id=$1 AND dependent_id=$2", [request.body.prerequisiteId, request.body.dependentId]);
          return { id: request.body.dependentId, version: 1 };
        });
      } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "23514") throw new Failure(409, "dependency_cycle", "This dependency would create a cycle.");
        throw error;
      }
    },
  );
}
