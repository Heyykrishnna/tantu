import type { FastifyInstance } from "fastify";
import { object, text, workspaceParams } from "../../http/schema.js";
import { Failure } from "../../platform/failure.js";
import type { Identity } from "../workspace-access/service.js";
import {
  generateMeetingBrief,
  getAiSettings,
  getMeetingBrief,
  briefsPage,
  updateAiSettings
} from "./service.js";

export function aiMeetingRoutes(app: FastifyInstance, identity: Identity): void {
  const db = identity.database;
  const root = "/api/v1/workspaces/:workspaceId";

  app.get<{
    Params: { workspaceId: string };
  }>(
    root + "/ai/settings",
    { schema: { params: workspaceParams } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return db.transaction(scope, async (client) => {
        const settings = await getAiSettings(client, scope.workspaceId);
        return { settings };
      });
    }
  );

  app.put<{
    Params: { workspaceId: string };
    Body: {
      isEnabled: boolean;
      provider?: "local-deterministic" | "openai" | "gemini" | "anthropic";
      allowedScopes?: string[];
      maxMonthlyTokens?: number;
    };
  }>(
    root + "/ai/settings",
    {
      schema: {
        params: workspaceParams,
        body: object(
          {
            isEnabled: { type: "boolean" },
            provider: { type: "string", enum: ["local-deterministic", "openai", "gemini", "anthropic"] },
            allowedScopes: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 60 } },
            maxMonthlyTokens: { type: "integer", minimum: 1000, maximum: 10000000 }
          },
          ["isEnabled"]
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireManager(client, scope);
        const settings = await updateAiSettings(client, scope.workspaceId, scope.userId, request.body);
        return { settings };
      });
    }
  );

  app.get<{
    Params: { workspaceId: string };
    Querystring: { limit?: string; cursor?: string };
  }>(
    root + "/meetings/briefs",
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
        const page = await briefsPage(client, scope.workspaceId, limit, request.query.cursor);
        return { briefs: page.items, nextCursor: page.nextCursor };
      });
    }
  );

  app.get<{
    Params: { workspaceId: string; eventId: string };
  }>(
    root + "/meetings/:eventId/brief",
    {
      schema: {
        params: object({
          workspaceId: workspaceParams.properties.workspaceId,
          eventId: text(200)
        })
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return db.transaction(scope, async (client) => {
        const brief = await getMeetingBrief(client, scope.workspaceId, request.params.eventId);
        if (!brief) {
          throw new Failure(404, "not_found", "Meeting brief not found.");
        }
        return { brief };
      });
    }
  );

  app.post<{
    Params: { workspaceId: string; eventId: string };
    Body: {
      title: string;
      meetingDate?: string;
      attendees?: Array<{ name: string; email: string }>;
      expectedVersion?: number;
    };
  }>(
    root + "/meetings/:eventId/brief",
    {
      schema: {
        params: object({
          workspaceId: workspaceParams.properties.workspaceId,
          eventId: text(200)
        }),
        body: object(
          {
            title: text(200),
            meetingDate: { type: "string", format: "date" },
            attendees: {
              type: "array",
              maxItems: 50,
              items: object({
                name: text(120),
                email: { type: "string", format: "email", maxLength: 254 }
              })
            },
            expectedVersion: { type: "integer", minimum: 1 }
          },
          ["title"]
        )
      }
    },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return db.transaction(scope, async (client) => {
        await identity.requireContributor(client, scope);
        const brief = await generateMeetingBrief(
          client,
          scope.workspaceId,
          request.params.eventId,
          request.body,
          scope.userId
        );
        return { brief };
      });
    }
  );
}
