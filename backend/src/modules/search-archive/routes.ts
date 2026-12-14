import type { FastifyInstance } from "fastify";
import { object, text, uuid, workspaceParams } from "../../http/schema.js";
import { readLimit, decodeCursor, pageRows } from "../../platform/pagination.js";
import type { Identity } from "../workspace-access/service.js";
import type {
  ArchiveEntryInput,
  ArchiveManifestRecord,
  SearchTargetType,
} from "./service.js";
import {
  addArchiveTombstone,
  queryArchive,
  registerArchive,
  searchLiveRecords,
} from "./service.js";

export function searchArchiveRoutes(app: FastifyInstance, identity: Identity): void {
  const db = identity.database;
  const root = "/api/v1/workspaces/:workspaceId";

  app.get<{
    Params: { workspaceId: string };
    Querystring: { q: string; type?: string; limit?: string };
  }>(
    root + "/search",
    {
      schema: {
        params: workspaceParams,
        querystring: object(
          {
            q: { type: "string", maxLength: 200 },
            type: { type: "string", maxLength: 100 },
            limit: { type: "string", pattern: "^(?:[1-9]|[1-4][0-9]|50)$" },
          },
          ["q"],
        ),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const queryText = request.query.q;
      const parsedTypes = request.query.type
        ? (request.query.type.split(",").filter((t) =>
          ["task", "page", "project", "mail", "promise"].includes(t),
        ) as SearchTargetType[])
        : undefined;
      const limit = readLimit(request.query.limit, 25, 50);

      return db.transaction(scope, async (client) => {
        const { results, freshness } = await searchLiveRecords(client, scope.workspaceId, queryText, parsedTypes, limit);
        return {
          results,
          freshness,
          coverage: "authoritative live index with current-access and deletion revalidation",
        };
      });
    },
  );

  app.get<{ Params: { workspaceId: string }; Querystring: { cursor?: string; limit?: string } }>(
    root + "/archives",
    {
      schema: {
        params: workspaceParams,
        querystring: object({ cursor: text(512), limit: { type: "string", pattern: "^(?:[1-9]|[1-9][0-9]|100)$" } }, []),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 50, 100);
      const decoded = decodeCursor(request.query.cursor);
      const cursorCreatedAt = typeof decoded?.createdAt === "string" ? decoded.createdAt : null;
      const cursorId = typeof decoded?.id === "string" ? decoded.id : null;
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const manifests = await client.query<ArchiveManifestRecord>(
          `SELECT
            id,
            workspace_id AS "workspaceId",
            generation,
            stream_hash AS "streamHash",
            sidecar_hash AS "sidecarHash",
            record_count AS "recordCount",
            compressed_bytes AS "compressedBytes",
            uncompressed_bytes AS "uncompressedBytes",
            privacy_compartment AS "privacyCompartment",
            encryption_key_id AS "encryptionKeyId",
            status,
            created_at::text AS "createdAt"
          FROM tantu.archive_manifests
          WHERE workspace_id = $1
            AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
          ORDER BY created_at DESC, id DESC
          LIMIT $4`,
          [scope.workspaceId, cursorCreatedAt, cursorId, limit + 1],
        );
        const page = pageRows(manifests.rows, limit, (item) => ({ createdAt: item.createdAt, id: item.id }));
        return { archives: page.items, nextCursor: page.nextCursor, hasMore: page.hasMore };
      });
    },
  );

  app.post<{
    Params: { workspaceId: string };
    Body: {
      generation: string;
      streamHash: string;
      sidecarHash: string;
      recordCount: number;
      compressedBytes: number;
      uncompressedBytes: number;
      privacyCompartment?: "standard" | "restricted";
      encryptionKeyId?: string | null;
      entries?: ArchiveEntryInput[];
    };
  }>(
    root + "/archives",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            generation: { ...text(64), pattern: "^[a-zA-Z0-9_-]{3,64}$" },
            streamHash: { type: "string", minLength: 64, maxLength: 64, pattern: "^[0-9a-fA-F]{64}$" },
            sidecarHash: { type: "string", minLength: 64, maxLength: 64, pattern: "^[0-9a-fA-F]{64}$" },
            recordCount: { type: "integer", minimum: 0 },
            compressedBytes: { type: "integer", minimum: 0 },
            uncompressedBytes: { type: "integer", minimum: 0 },
            privacyCompartment: { enum: ["standard", "restricted"] },
            encryptionKeyId: { anyOf: [{ type: "string", maxLength: 100 }, { type: "null" }] },
            entries: {
              type: "array",
              maxItems: 500,
              items: object({
                recordId: uuid,
                targetType: { enum: ["task", "page", "project", "mail", "promise"] },
                title: { ...text(200), pattern: "\\S" },
                snippet: { type: "string", maxLength: 2000 },
              }, ["recordId", "targetType", "title"]),
            },
          },
          ["generation", "streamHash", "sidecarHash", "recordCount", "compressedBytes", "uncompressedBytes"],
        ),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const manifest = await registerArchive(client, scope.workspaceId, request.body, scope.userId);
        return { manifest };
      });
    },
  );

  app.post<{
    Params: { workspaceId: string; generation: string };
    Body: { recordId: string };
  }>(
    root + "/archives/:generation/tombstone",
    {
      schema: {
        params: object({ workspaceId: uuid, generation: { ...text(64), pattern: "^[a-zA-Z0-9_-]{3,64}$" } }),
        body: object({ recordId: uuid }, ["recordId"]),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        await addArchiveTombstone(client, scope.workspaceId, request.params.generation, request.body.recordId);
        return { success: true };
      });
    },
  );

  app.post<{
    Params: { workspaceId: string; generation: string };
    Body: { pattern: string };
  }>(
    root + "/archives/:generation/search",
    {
      schema: {
        params: object({ workspaceId: uuid, generation: { ...text(64), pattern: "^[a-zA-Z0-9_-]{3,64}$" } }),
        body: object({ pattern: { ...text(200), pattern: "\\S" } }, ["pattern"]),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        return queryArchive(client, scope.workspaceId, request.params.generation, request.body.pattern);
      });
    },
  );
}
