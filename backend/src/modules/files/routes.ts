import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { object, text, uuid } from "../../http/schema.js";
import { Failure } from "../../platform/failure.js";
import { readLimit, decodeCursor, pageRows } from "../../platform/pagination.js";
import type { Identity } from "../workspace-access/service.js";
import { fileColumns } from "./service.js";
import type { FileMetadata, Files, Upload } from "./service.js";
import { scanQueue } from "../../workers/queue.js";

export function fileRoutes(app: FastifyInstance, identity: Identity, files: Files): void {
  const db = identity.database;
  const base = "/api/v1/workspaces/:workspaceId/records/:recordId/files";
  const params = object({ workspaceId: uuid, recordId: uuid });
  const fileParams = object({ workspaceId: uuid, recordId: uuid, fileId: uuid });

  app.post<{ Params: { workspaceId: string; recordId: string }; Body: Upload }>(
    base,
    { bodyLimit: 7_100_000, schema: { params, body: object({ operationId: uuid, name: { ...text(200), pattern: "^(?!\\.{1,2}$)(?!.*\\s$)(?!^\\s)[^\\x00-\\x1f/\\\\]+$" }, mediaType: { enum: ["text/plain", "application/pdf", "application/octet-stream"] }, content: text(6_990_508) }) } },
    async (request, reply) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return reply.code(201).send(await files.upload(scope, request.params.recordId, request.body));
    },
  );

  app.get<{ Params: { workspaceId: string; recordId: string }; Querystring: { cursor?: string; limit?: string } }>(
    base,
    { schema: { params, querystring: object({ cursor: text(512), limit: { type: "string", pattern: "^(?:[1-9]|[1-9][0-9]|100)$" } }, []) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 100, 100);
      const decoded = decodeCursor(request.query.cursor);
      const cursorId = typeof decoded?.id === "string" ? decoded.id : null;
      return db.transaction(scope, async (client) => {
        if (!(await client.query("SELECT id FROM tantu.records WHERE id=$1", [request.params.recordId])).rowCount) throw new Failure(404, "not_found", "Record is unavailable.");
        const rows = (await client.query<FileMetadata>(
          `SELECT ${fileColumns} FROM tantu.files WHERE record_id=$1 AND state<>'deleted' AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3`,
          [request.params.recordId, cursorId, limit + 1],
        )).rows;
        return pageRows(rows, limit, (item) => ({ id: item.id }));
      });
    },
  );

  app.post<{ Params: { workspaceId: string; recordId: string; fileId: string } }>(
    base + "/:fileId/access",
    { schema: { params: fileParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        const result = await client.query<FileMetadata>(`SELECT ${fileColumns} FROM tantu.files WHERE id=$1 AND record_id=$2 AND state='clean'`, [request.params.fileId, request.params.recordId]);
        const file = result.rows[0];
        if (!file) throw new Failure(404, "file_unavailable", "File is unavailable or has not passed scanning.");
        return { token: files.signature(scope, file), expiresInSeconds: 60 };
      });
    },
  );

  app.get<{ Params: { workspaceId: string; recordId: string; fileId: string }; Querystring: { token: string } }>(
    base + "/:fileId/content",
    { schema: { params: fileParams, querystring: object({ token: text(100) }) } },
    async (request, reply) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const file = await db.transaction(scope, async (client) => {
        const result = await client.query<FileMetadata>(`SELECT ${fileColumns} FROM tantu.files WHERE id=$1 AND record_id=$2 AND state='clean'`, [request.params.fileId, request.params.recordId]);
        const metadata = result.rows[0];
        if (!metadata || !files.verify(scope, metadata, request.query.token)) throw new Failure(404, "file_unavailable", "File access is unavailable or expired.");
        return metadata;
      });
      let bytes: Buffer;
      try {
        bytes = await files.store.read(file.id);
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") {
          throw new Failure(404, "file_unavailable", "Stored file content is unavailable.");
        }
        throw error;
      }
      reply.header("content-type", "application/octet-stream").header("content-disposition", `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(file.name)}`).header("content-security-policy", "default-src 'none'; sandbox");
      return reply.send(bytes);
    },
  );

  app.delete<{ Params: { workspaceId: string; recordId: string; fileId: string } }>(
    base + "/:fileId",
    { schema: { params: fileParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      await db.transaction(scope, async (client) => {
        const existing = await client.query<{ state: string }>("SELECT state FROM tantu.files WHERE id=$1 AND record_id=$2 FOR UPDATE", [request.params.fileId, request.params.recordId]);
        if (!existing.rows[0]) throw new Failure(404, "not_found", "File is unavailable.");
        if (existing.rows[0].state === "deleted") return;
        await client.query("UPDATE tantu.files SET state='deleted',version=version+1 WHERE id=$1 AND record_id=$2", [request.params.fileId, request.params.recordId]);
        await client.query("INSERT INTO tantu.deletions(file_id,workspace_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [request.params.fileId, scope.workspaceId]);
        await files.queue.enqueue(client, scanQueue, randomUUID(), { ...scope, recordId: request.params.recordId, fileId: request.params.fileId });
      });
      return { deleted: true };
    },
  );

  app.post<{ Params: { workspaceId: string; recordId: string; fileId: string } }>(
    base + "/:fileId/rescan",
    { schema: { params: fileParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      await db.transaction(scope, async (client) => {
        const updated = await client.query("UPDATE tantu.files SET state='pending',version=version+1 WHERE id=$1 AND record_id=$2 AND state='unavailable' RETURNING id", [request.params.fileId, request.params.recordId]);
        if (!updated.rowCount) throw new Failure(409, "rescan_unavailable", "Only an unavailable scan can be retried.");
        await files.queue.enqueue(client, scanQueue, randomUUID(), { ...scope, recordId: request.params.recordId, fileId: request.params.fileId });
      });
      return { pending: true };
    },
  );
}
