import type { FastifyInstance } from "fastify";
import { object, text, uuid, workspaceParams } from "../../http/schema.js";
import type { Identity } from "../workspace-access/service.js";
import {
  createAuditExport,
  evaluateModel,
  getAuditExportFile,
  getEnterprisePolicy,
  listAuditExportsPage,
  listDlpLogsPage,
  scanAndRedactText,
  updatePolicy
} from "./service.js";
import type { DlpRule } from "./service.js";

const dlpRuleSchema = object(
  {
    id: text(50),
    name: text(100),
    pattern: text(300),
    category: { type: "string", enum: ["pii", "financial", "credentials", "custom"] },
    action: { type: "string", enum: ["redact", "flag"] },
    replacement: text(100)
  },
  ["id", "name", "pattern", "category", "action", "replacement"]
);

export function enterpriseRoutes(app: FastifyInstance, identity: Identity): void {
  const db = identity.database;
  const root = "/api/v1/workspaces/:workspaceId";

  app.get<{ Params: { workspaceId: string; exportId: string } }>(
    root + "/audit-exports/:exportId/file",
    { schema: { params: object({ workspaceId: uuid, exportId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        return getAuditExportFile(client, scope.workspaceId, request.params.exportId);
      });
    }
  );

  app.get<{
    Params: { workspaceId: string };
  }>(
    root + "/enterprise-policy",
    { schema: { params: workspaceParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const policy = await getEnterprisePolicy(client, scope.workspaceId);
        return { policy };
      });
    }
  );

  app.put<{
    Params: { workspaceId: string };
    Body: {
      ssoEnforced?: boolean;
      ssoProvider?: "saml" | "oidc" | "none";
      sessionDurationMinutes?: number;
      allowedIpRanges?: string[];
      dlpEnabled?: boolean;
      dlpRules?: DlpRule[];
      retentionDays?: number;
    };
  }>(
    root + "/enterprise-policy",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            ssoEnforced: { type: "boolean" },
            ssoProvider: { type: "string", enum: ["saml", "oidc", "none"] },
            sessionDurationMinutes: { type: "integer", minimum: 15, maximum: 10080 },
            allowedIpRanges: { type: "array", maxItems: 50, items: { type: "string", minLength: 3, maxLength: 60 } },
            dlpEnabled: { type: "boolean" },
            dlpRules: { type: "array", maxItems: 50, items: dlpRuleSchema },
            retentionDays: { type: "integer", minimum: 30, maximum: 3650 }
          },
          []
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const policy = await updatePolicy(client, scope.workspaceId, {
          ...request.body,
          updatedBy: scope.userId
        });
        return { policy };
      });
    }
  );

  app.post<{
    Params: { workspaceId: string };
    Body: {
      content: string;
    };
  }>(
    root + "/dlp/scan",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            content: { type: "string", maxLength: 50000 }
          },
          ["content"]
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const policy = await getEnterprisePolicy(client, scope.workspaceId);
        const result = scanAndRedactText(request.body.content, policy.dlpRules, policy.dlpEnabled);
        return { scan: result };
      });
    }
  );

  app.get<{
    Params: { workspaceId: string };
    Querystring: { limit?: string; cursor?: string };
  }>(
    root + "/dlp/logs",
    {
      schema: {
        params: workspaceParams,
        querystring: object(
          {
            limit: { type: "string", pattern: "^[0-9]+$" },
            cursor: { type: "string" }
          },
          []
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = request.query.limit ? Number.parseInt(request.query.limit, 10) : undefined;
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const page = await listDlpLogsPage(client, scope.workspaceId, limit, request.query.cursor);
        return { logs: page.items, nextCursor: page.nextCursor };
      });
    }
  );

  app.post<{
    Params: { workspaceId: string };
    Body?: {
      format?: "ndjson" | "csv";
    };
  }>(
    root + "/audit-exports",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            format: { type: "string", enum: ["ndjson", "csv"] }
          },
          []
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const exportRecord = await createAuditExport(
          client,
          scope.workspaceId,
          request.body?.format ?? "ndjson"
        );
        return { export: exportRecord };
      });
    }
  );

  app.get<{
    Params: { workspaceId: string };
    Querystring: { limit?: string; cursor?: string };
  }>(
    root + "/audit-exports",
    {
      schema: {
        params: workspaceParams,
        querystring: object(
          {
            limit: { type: "string", pattern: "^[0-9]+$" },
            cursor: { type: "string" }
          },
          []
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = request.query.limit ? Number.parseInt(request.query.limit, 10) : undefined;
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const page = await listAuditExportsPage(client, scope.workspaceId, limit, request.query.cursor);
        return { exports: page.items, nextCursor: page.nextCursor };
      });
    }
  );

  app.get<{
    Params: { workspaceId: string };
  }>(
    root + "/operating-model/evaluation",
    { schema: { params: workspaceParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const evaluation = await evaluateModel(client, scope.workspaceId);
        return { evaluation };
      });
    }
  );
}
