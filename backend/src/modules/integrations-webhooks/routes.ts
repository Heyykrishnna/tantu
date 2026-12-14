import type { FastifyInstance } from "fastify";
import { object, text, uuid, workspaceParams } from "../../http/schema.js";
import { Failure } from "../../platform/failure.js";
import type { Identity } from "../workspace-access/service.js";
import {
  createApiKey,
  createWebhook,
  deleteWebhook,
  integrationProviders,
  listApiKeysPage,
  deliveriesPage,
  listWebhooksPage,
  revokeApiKey,
  rotateWebhookSecret,
  sendWebhookTest,
  updateWebhook
} from "./service.js";

const apiKeyParams = object({ workspaceId: uuid, keyId: uuid });
const webhookParams = object({ workspaceId: uuid, webhookId: uuid });

export function integrationRoutes(app: FastifyInstance, identity: Identity): void {
  const db = identity.database;
  const root = "/api/v1/workspaces/:workspaceId";

  app.get<{
    Params: { workspaceId: string };
    Querystring: { limit?: string; cursor?: string };
  }>(
    root + "/api-keys",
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
        const page = await listApiKeysPage(client, scope.workspaceId, limit, request.query.cursor);
        return { apiKeys: page.items, nextCursor: page.nextCursor };
      });
    }
  );

  app.post<{
    Params: { workspaceId: string };
    Body: {
      name: string;
      scopes: string[];
      expiresInDays?: number;
    };
  }>(
    root + "/api-keys",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            name: text(100),
            scopes: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", minLength: 1, maxLength: 60 } },
            expiresInDays: { type: "integer", minimum: 1, maximum: 365 }
          },
          ["name", "scopes"]
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        return createApiKey(
          client,
          scope.workspaceId,
          request.body.name,
          request.body.scopes,
          request.body.expiresInDays
        );
      });
    }
  );

  app.delete<{
    Params: { workspaceId: string; keyId: string };
  }>(
    root + "/api-keys/:keyId",
    { schema: { params: apiKeyParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const revoked = await revokeApiKey(client, scope.workspaceId, request.params.keyId);
        if (!revoked) {
          throw new Failure(404, "not_found", "API key not found or already revoked");
        }
        return { success: true };
      });
    }
  );

  app.get<{
    Params: { workspaceId: string };
    Querystring: { limit?: string; cursor?: string };
  }>(
    root + "/webhooks",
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
        const page = await listWebhooksPage(client, scope.workspaceId, limit, request.query.cursor);
        return { webhooks: page.items, nextCursor: page.nextCursor };
      });
    }
  );

  app.post<{
    Params: { workspaceId: string };
    Body: {
      targetUrl: string;
      subscribedEvents: string[];
    };
  }>(
    root + "/webhooks",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            targetUrl: { type: "string", minLength: 8, maxLength: 500 },
            subscribedEvents: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", minLength: 1, maxLength: 80 } }
          },
          ["targetUrl", "subscribedEvents"]
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        return createWebhook(
          client,
          scope.workspaceId,
          request.body.targetUrl,
          request.body.subscribedEvents
        );
      });
    }
  );

  app.patch<{
    Params: { workspaceId: string; webhookId: string };
    Body: {
      isActive: boolean;
      subscribedEvents?: string[];
    };
  }>(
    root + "/webhooks/:webhookId",
    {
      schema: {
        params: webhookParams,
        body: object(
          {
            isActive: { type: "boolean" },
            subscribedEvents: { type: "array", maxItems: 50, items: { type: "string", minLength: 1, maxLength: 80 } }
          },
          ["isActive"]
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const webhook = await updateWebhook(
          client,
          scope.workspaceId,
          request.params.webhookId,
          request.body.isActive,
          request.body.subscribedEvents
        );
        return { webhook };
      });
    }
  );

  app.post<{
    Params: { workspaceId: string; webhookId: string };
  }>(
    root + "/webhooks/:webhookId/rotate-secret",
    { schema: { params: webhookParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        return rotateWebhookSecret(client, scope.workspaceId, request.params.webhookId);
      });
    }
  );

  app.delete<{
    Params: { workspaceId: string; webhookId: string };
  }>(
    root + "/webhooks/:webhookId",
    { schema: { params: webhookParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const deleted = await deleteWebhook(client, scope.workspaceId, request.params.webhookId);
        if (!deleted) {
          throw new Failure(404, "not_found", "Webhook not found");
        }
        return { success: true };
      });
    }
  );

  app.post<{
    Params: { workspaceId: string; webhookId: string };
    Body?: {
      eventType?: string;
    };
  }>(
    root + "/webhooks/:webhookId/test",
    {
      schema: {
        params: webhookParams,
        body: object(
          {
            eventType: { type: "string", minLength: 1, maxLength: 80 }
          },
          []
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const eventType = request.body?.eventType || "ping";
        const { delivery, simulated } = await sendWebhookTest(
          client,
          scope.workspaceId,
          request.params.webhookId,
          eventType
        );
        return { delivery, simulated };
      });
    }
  );

  app.get<{
    Params: { workspaceId: string; webhookId: string };
    Querystring: { limit?: string; cursor?: string };
  }>(
    root + "/webhooks/:webhookId/deliveries",
    {
      schema: {
        params: webhookParams,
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
        const page = await deliveriesPage(
          client,
          scope.workspaceId,
          request.params.webhookId,
          limit,
          request.query.cursor
        );
        return { deliveries: page.items, nextCursor: page.nextCursor };
      });
    }
  );

  app.get<{
    Params: { workspaceId: string };
  }>(
    root + "/integrations/providers",
    { schema: { params: workspaceParams } },
    async (request) => {
      await identity.scope(request, request.params.workspaceId);
      return { providers: integrationProviders() };
    }
  );
}
