import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Identity } from "../workspace-access/service.js";
import type { Records } from "../work-management/service.js";
import { object, text, uuid, workspaceParams } from "../../http/schema.js";
import { Failure } from "../../platform/failure.js";
import { change, receipt, versionConflict } from "../connected-work/change.js";
import { templateSource } from "./templates.js";

interface Template { id: string; source_id: string; include_rows: boolean; source_fingerprint: string; version: number }

function operationUuid(seed: string): string {
  const bytes = createHash("sha256").update(seed).digest();
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function templateRoutes(app: FastifyInstance, identity: Identity, records: Records): void {
  const base = "/api/v1/workspaces/:workspaceId/knowledge-templates";
  const params = object({ workspaceId: uuid, templateId: uuid });

  app.get<{ Params: { workspaceId: string } }>(base, { schema: { params: workspaceParams } }, async (request) => {
    const scope = await identity.scope(request, request.params.workspaceId);
    return identity.database.transaction(scope, async (client) => ({
      items: (await client.query('SELECT id,name,version,source_id AS "sourceId",include_rows AS "includeRows",tantu.can_access(source_id) AS available FROM tantu.knowledge_templates ORDER BY name LIMIT 50')).rows,
    }));
  });

  app.post<{ Params: { workspaceId: string }; Body: { sourceId: string; name: string; includeRows: boolean; expectedVersion: number; operationId: string } }>(
    base,
    { schema: { params: workspaceParams, body: object({ sourceId: uuid, name: { ...text(100), pattern: "\\S" }, includeRows: { type: "boolean" }, expectedVersion: { type: "integer", minimum: 0 }, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      const cleanName = request.body.name.trim();
      return change(identity.database, scope, request.body.operationId, { command: "template.save", ...request.body, name: cleanName }, async (client) => {
        await identity.requireContributor(client, scope);
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,72))", [scope.workspaceId + scope.userId]);
      }, async (client) => {
        const source = await templateSource(client, request.body.sourceId, request.body.includeRows);
        const previous = (await client.query<{ version: number }>("SELECT version FROM tantu.knowledge_templates WHERE name=$1 FOR UPDATE", [cleanName])).rows[0];
        if ((previous?.version ?? 0) !== request.body.expectedVersion) versionConflict();
        if (!previous && Number((await client.query<{ count: string }>("SELECT count(*) FROM tantu.knowledge_templates")).rows[0]?.count) >= 50) throw new Failure(409, "quota_exceeded", "Template limit reached.");
        return receipt((await client.query(
          "INSERT INTO tantu.knowledge_templates(workspace_id,user_id,source_id,name,include_rows,source_fingerprint) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(workspace_id,user_id,name) DO UPDATE SET source_id=excluded.source_id,include_rows=excluded.include_rows,source_fingerprint=excluded.source_fingerprint,version=tantu.knowledge_templates.version+1 RETURNING id,version",
          [scope.workspaceId, scope.userId, request.body.sourceId, cleanName, request.body.includeRows, source.fingerprint],
        )).rows[0]);
      });
    },
  );

  app.post<{ Params: { workspaceId: string; templateId: string } }>(base + "/:templateId/review", { schema: { params } }, async (request) => {
    const scope = await identity.scope(request, request.params.workspaceId, true);
    return identity.database.transaction(scope, async (client) => {
      await identity.requireContributor(client, scope);
      const template = (await client.query<Template>("SELECT * FROM tantu.knowledge_templates WHERE id=$1 FOR SHARE", [request.params.templateId])).rows[0];
      if (!template) throw new Failure(404, "not_found", "Template unavailable.");
      const source = await templateSource(client, template.source_id, template.include_rows);
      if (source.fingerprint !== template.source_fingerprint) throw new Failure(409, "template_source_changed", "The source changed. Explicitly refresh the saved template before reviewing it again.");
      await client.query("DELETE FROM tantu.template_reviews WHERE expires_at<now()");
      if (Number((await client.query<{ count: string }>("SELECT count(*) FROM tantu.template_reviews")).rows[0]?.count) >= 50) throw new Failure(429, "review_limit", "Template review limit reached.");
      const row = (await client.query<{ id: string }>(
        "INSERT INTO tantu.template_reviews(workspace_id,user_id,template_id,template_version,fingerprint) VALUES($1,$2,$3,$4,$5) RETURNING id",
        [scope.workspaceId, scope.userId, template.id, template.version, source.fingerprint],
      )).rows[0];
      if (!row) throw new Error("Review missing.");
      return {
        id: row.id,
        title: source.record.title,
        properties: source.properties.map((property) => property.name),
        records: source.items.map((item) => ({ title: item.record.title, kind: item.record.kind })),
        permissions: "All new records are private to you. Sharing, links, files and source grants are not copied.",
      };
    });
  });

  app.post<{ Params: { workspaceId: string; templateId: string }; Body: { reviewId: string; title: string; operationId: string } }>(
    base + "/:templateId/apply",
    { schema: { params, body: object({ reviewId: uuid, title: { ...text(200), pattern: "\\S" }, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(identity.database, scope, request.body.operationId, { command: "template.apply", ...request.params, ...request.body }, async (client) => {
        await identity.requireContributor(client, scope);
        if (!(await client.query("SELECT id FROM tantu.knowledge_templates WHERE id=$1", [request.params.templateId])).rowCount) throw new Failure(404, "not_found", "Template unavailable.");
      }, async (client) => {
        const template = (await client.query<Template>("SELECT * FROM tantu.knowledge_templates WHERE id=$1 FOR SHARE", [request.params.templateId])).rows[0];
        if (!template) throw new Failure(404, "not_found", "Template unavailable.");
        const review = (await client.query<{ template_version: number; fingerprint: string }>(
          "SELECT template_version,fingerprint FROM tantu.template_reviews WHERE id=$1 AND template_id=$2 AND expires_at>now() FOR UPDATE",
          [request.body.reviewId, template.id],
        )).rows[0];
        if (!review || review.template_version !== template.version) versionConflict();
        const source = await templateSource(client, template.source_id, template.include_rows);
        if (review.fingerprint !== source.fingerprint) throw new Failure(409, "template_source_changed", "Source changed after review.");
        const page = await records.mutateIn(client, scope, "page", operationUuid(`${request.body.operationId}:page`), { title: request.body.title.trim(), body: source.record.body, visibility: "private" });
        await client.query("INSERT INTO tantu.collections(workspace_id,record_id,properties) VALUES($1,$2,$3)", [scope.workspaceId, page.id, JSON.stringify(source.properties)]);
        for (const [index, item] of source.items.entries()) {
          const record = await records.mutateIn(client, scope, item.record.kind, operationUuid(`${request.body.operationId}:item:${index}:${item.record.id}`), { title: item.record.title, body: item.record.body, priority: item.record.priority, estimateMinutes: item.record.estimateMinutes, visibility: "private" });
          await client.query("INSERT INTO tantu.collection_items(workspace_id,collection_id,record_id,values) VALUES($1,$2,$3,$4)", [scope.workspaceId, page.id, record.id, JSON.stringify(item.values)]);
        }
        await client.query("DELETE FROM tantu.template_reviews WHERE id=$1", [request.body.reviewId]);
        return { id: page.id, version: 1 };
      });
    },
  );
}
