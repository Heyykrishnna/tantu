import type { FastifyInstance } from "fastify";
import type { Identity } from "../workspace-access/service.js";
import { object, uuid } from "../../http/schema.js";
import { Failure } from "../../platform/failure.js";
import { change } from "../connected-work/change.js";

export function sourceRoutes(app: FastifyInstance, identity: Identity): void {
  const base = "/api/v1/workspaces/:workspaceId/records/:recordId";
  const params = object({ workspaceId: uuid, recordId: uuid });

  app.get<{ Params: { workspaceId: string; recordId: string } }>(base + "/mention-options", { schema: { params } }, async (request) => {
    const scope = await identity.scope(request, request.params.workspaceId);
    return identity.database.transaction(scope, async (client) => {
      if (!(await client.query("SELECT id FROM tantu.records WHERE id=$1 AND tantu.can_access(id,true)", [request.params.recordId])).rowCount) throw new Failure(404, "not_found", "Source unavailable.");
      return { items: (await client.query('SELECT u.id,u.display_name AS name FROM tantu.memberships m JOIN tantu.users u ON u.id=m.user_id WHERE m.workspace_id=$1 AND m.active AND tantu.can_access_as($2,m.user_id) ORDER BY u.display_name,u.id LIMIT 50', [scope.workspaceId, request.params.recordId])).rows };
    });
  });

  app.get<{ Params: { workspaceId: string; recordId: string } }>(base + "/embeds", { schema: { params } }, async (request) => {
    const scope = await identity.scope(request, request.params.workspaceId);
    return identity.database.transaction(scope, async (client) => {
      if (!(await client.query("SELECT id FROM tantu.records WHERE id=$1", [request.params.recordId])).rowCount) throw new Failure(404, "not_found", "Source unavailable.");
      return { items: (await client.query('SELECT e.id,r.id AS "targetId",r.title,r.kind,r.status,r.version FROM tantu.knowledge_embeds e LEFT JOIN tantu.records r ON r.id=e.target_id WHERE e.record_id=$1 ORDER BY e.id LIMIT 20', [request.params.recordId])).rows };
    });
  });

  app.post<{ Params: { workspaceId: string; recordId: string }; Body: { targetId: string; operationId: string } }>(base + "/embeds", { schema: { params, body: object({ targetId: uuid, operationId: uuid }) } }, async (request) => {
    const scope = await identity.scope(request, request.params.workspaceId, true);
    if (request.params.recordId === request.body.targetId) throw new Failure(400, "invalid_source", "Choose a different source.");
    return change(identity.database, scope, request.body.operationId, { command: "embed.link", ...request.params, ...request.body }, async (client) => {
      if (!(await client.query("SELECT id FROM tantu.records WHERE id=$1 AND tantu.can_access(id,true) FOR UPDATE", [request.params.recordId])).rowCount || !(await client.query("SELECT id FROM tantu.records WHERE id=$1", [request.body.targetId])).rowCount) {
        throw new Failure(404, "not_found", "Source unavailable.");
      }
    }, async (client) => {
      if (Number((await client.query<{ count: string }>("SELECT count(*) FROM tantu.knowledge_embeds WHERE record_id=$1", [request.params.recordId])).rows[0]?.count) >= 20) {
        throw new Failure(409, "quota_exceeded", "At most twenty source previews are supported.");
      }
      await client.query("INSERT INTO tantu.knowledge_embeds(workspace_id,record_id,target_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [scope.workspaceId, request.params.recordId, request.body.targetId]);
      return { id: request.params.recordId, version: 1 };
    });
  });

  app.delete<{ Params: { workspaceId: string; recordId: string; embedId: string }; Body: { operationId: string } }>(
    base + "/embeds/:embedId",
    { schema: { params: object({ workspaceId: uuid, recordId: uuid, embedId: uuid }), body: object({ operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(identity.database, scope, request.body.operationId, { command: "embed.unlink", ...request.params }, async (client) => {
        if (!(await client.query("SELECT id FROM tantu.records WHERE id=$1 AND tantu.can_access(id,true) FOR UPDATE", [request.params.recordId])).rowCount) {
          throw new Failure(404, "not_found", "Source unavailable.");
        }
      }, async (client) => {
        const removed = await client.query("DELETE FROM tantu.knowledge_embeds WHERE id=$1 AND record_id=$2 RETURNING id", [request.params.embedId, request.params.recordId]);
        if (!removed.rowCount) throw new Failure(404, "not_found", "Source preview is unavailable.");
        return { id: request.params.recordId, version: 1 };
      });
    },
  );
}
