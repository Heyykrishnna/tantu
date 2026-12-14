import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { object, text, uuid, workspaceParams } from "../../http/schema.js";
import { Failure } from "../../platform/failure.js";
import type { Identity } from "../workspace-access/service.js";
import type { Records } from "../work-management/service.js";
import type {
  ExportJobRecord,
  UserPreferencesInfo,
  WorkspaceQuotaInfo,
} from "./service.js";
import {
  checkQuotaAllowance,
  createExportJob,
  getUserPreferences,
  getWorkspaceQuota,
  updatePreferences,
} from "./service.js";

const themeEnum = { enum: ["system", "light", "dark"] };
const densityEnum = { enum: ["comfortable", "compact"] };
const weekStartEnum = { enum: ["sunday", "monday"] };

function operationUuid(seed: string): string {
  const bytes = createHash("sha256").update(seed).digest();
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function portabilityRoutes(app: FastifyInstance, identity: Identity, records?: Records): void {
  const db = identity.database;
  const root = "/api/v1/workspaces/:workspaceId";

  app.get<{ Params: { workspaceId: string } }>(root + "/quotas", { schema: { params: workspaceParams } }, async (request) => {
    const scope = await identity.scope(request, request.params.workspaceId);
    return db.transaction(scope, async (client) => {
      const quota: WorkspaceQuotaInfo = await getWorkspaceQuota(client, scope.workspaceId);
      return { quota };
    });
  });

  app.get<{ Params: { workspaceId: string } }>(root + "/preferences", { schema: { params: workspaceParams } }, async (request) => {
    const scope = await identity.scope(request, request.params.workspaceId);
    return db.transaction(scope, async (client) => {
      const preferences: UserPreferencesInfo = await getUserPreferences(client, scope.userId, scope.workspaceId);
      return { preferences };
    });
  });

  app.patch<{
    Params: { workspaceId: string };
    Body: {
      theme?: "system" | "light" | "dark";
      density?: "comfortable" | "compact";
      timezone?: string;
      weekStart?: "sunday" | "monday";
      locale?: string;
      defaultCalendar?: string | null;
      accent?: "neutral" | "indigo" | "sage";
      reduceMotion?: boolean;
    };
  }>(
    root + "/preferences",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            theme: themeEnum,
            density: densityEnum,
            timezone: { type: "string", maxLength: 50 },
            weekStart: weekStartEnum,
            locale: { type: "string", maxLength: 10 },
            defaultCalendar: { anyOf: [{ type: "string", maxLength: 100 }, { type: "null" }] },
            accent: { enum: ["neutral", "indigo", "sage"] },
            reduceMotion: { type: "boolean" },
          },
          [],
        ),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        const preferences = await updatePreferences(client, scope.userId, scope.workspaceId, request.body);
        return { preferences };
      });
    },
  );

  app.post<{ Params: { workspaceId: string }; Body: { format?: "json" | "zip" } }>(
    root + "/export",
    { schema: { params: workspaceParams, body: object({ format: { enum: ["json", "zip"] } }, []) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        const job: ExportJobRecord = await createExportJob(client, scope.workspaceId, scope.userId, request.body.format ?? "json");
        return { job };
      });
    },
  );

  app.get<{ Params: { workspaceId: string; jobId: string } }>(
    root + "/export/:jobId",
    { schema: { params: object({ workspaceId: uuid, jobId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return db.transaction(scope, async (client) => {
        const result = await client.query<ExportJobRecord>(
          `SELECT
            id,
            workspace_id AS "workspaceId",
            user_id AS "userId",
            status,
            format,
            payload,
            bytes,
            expires_at::text AS "expiresAt",
            created_at::text AS "createdAt"
          FROM tantu.export_jobs
          WHERE id = $1 AND workspace_id = $2 AND user_id = $3 AND expires_at > now()`,
          [request.params.jobId, scope.workspaceId, scope.userId],
        );
        const job = result.rows[0];
        if (!job) throw new Failure(404, "not_found", "Export job not found or expired.");
        return { job };
      });
    },
  );

  app.post<{
    Params: { workspaceId: string };
    Body: { version: string; operationId?: string; records: { kind: "task" | "page"; title: string; status?: "open" | "done" }[] };
  }>(
    root + "/import",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            version: { enum: ["1.0"] },
            operationId: uuid,
            records: {
              type: "array",
              items: object(
                {
                  kind: { enum: ["task", "page"] },
                  title: { ...text(200), pattern: "\\S" },
                  status: { enum: ["open", "done"] },
                },
                ["kind", "title"],
              ),
              minItems: 1,
              maxItems: 50,
            },
          },
          ["version", "records"],
        ),
      },
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireContributor(client, scope);
        await checkQuotaAllowance(client, scope.workspaceId, "record", request.body.records.length);
        const importedIds: string[] = [];
        for (const [index, item] of request.body.records.entries()) {
          if (records) {
            const opId = request.body.operationId
              ? operationUuid(`${request.body.operationId}:${index}`)
              : operationUuid(`${scope.workspaceId}:${scope.userId}:${Date.now()}:${index}:${item.title}`);
            const created = await records.mutateIn(client, scope, item.kind, opId, {
              title: item.title.trim(),
              visibility: "private",
              status: item.status ?? "open",
            });
            importedIds.push(created.id);
          } else {
            if (!(await client.query("UPDATE tantu.workspaces SET record_count=record_count+1 WHERE id=$1 AND record_count<10000 RETURNING id", [scope.workspaceId])).rowCount) {
              throw new Failure(409, "quota_exceeded", "Workspace record limit reached.");
            }
            const res = await client.query<{ id: string }>(
              "INSERT INTO tantu.records(workspace_id, owner_id, kind, visibility, title, status) VALUES($1, $2, $3, 'private', $4, $5) RETURNING id",
              [scope.workspaceId, scope.userId, item.kind, item.title.trim(), item.status ?? "open"],
            );
            if (res.rows[0]) importedIds.push(res.rows[0].id);
          }
        }
        return {
          importedCount: importedIds.length,
          importedIds,
          report: "Import validated under schema v1.0. Records created in private visibility.",
        };
      });
    },
  );
}
