import type { FastifyInstance } from "fastify";
import { object, text, uuid } from "../../http/schema.js";
import type { Identity } from "../workspace-access/service.js";
import type { Providers } from "./service.js";
import { change, receipt, versionConflict } from "../connected-work/change.js";
import { Failure } from "../../platform/failure.js";
import { draftFields } from "./mail-contracts.js";
import { draftContent } from "./mail-content.js";
import type { DraftContent } from "./mail-content.js";

export function mailWorkflowRoutes(app: FastifyInstance, identity: Identity, providers: Providers): void {
  const base = "/api/v1/workspaces/:workspaceId/providers/:connectionId";
  const params = object({ workspaceId: uuid, connectionId: uuid });

  app.patch<{ Params: { workspaceId: string; connectionId: string; draftId: string }; Body: DraftContent & { expectedVersion: number; operationId: string } }>(
    base + "/drafts/:draftId",
    { schema: { params: object({ workspaceId: uuid, connectionId: uuid, draftId: uuid }), body: object({ ...draftFields, expectedVersion: { type: "integer", minimum: 1 } }, ["recipients", "subject", "body", "expectedVersion", "operationId"]) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(identity.database, scope, request.body.operationId, { command: "mail.edit-draft", ...request.params, ...request.body }, async (client) => {
        await providers.connection(client, request.params.connectionId);
      }, async (client) => {
        const draft = (await client.query<{ version: number }>("SELECT version FROM tantu.mail_drafts WHERE id=$1 AND connection_id=$2 FOR UPDATE", [request.params.draftId, request.params.connectionId])).rows[0];
        if (!draft || draft.version !== request.body.expectedVersion) versionConflict();
        const account = await providers.connection(client, request.params.connectionId);
        const content = await draftContent(client, providers, account, request.body, false);
        if ((await client.query("SELECT id FROM tantu.send_intents WHERE draft_id=$1 AND state IN('pending','unknown')", [request.params.draftId])).rowCount) throw new Failure(409, "send_in_progress", "Resolve the pending or unknown send before editing its draft.");
        return receipt((await client.query("UPDATE tantu.mail_drafts SET recipients=$2,subject=$3,body=$4,mode=$5,source_id=$6,source_meta=$7,attachment_ids=$8,version=version+1 WHERE id=$1 RETURNING id,version", [request.params.draftId, content.recipients, content.subject, content.body, content.mode, content.sourceId, JSON.stringify(content.source), request.body.attachmentIds ?? []])).rows[0]);
      });
    },
  );

  app.delete<{ Params: { workspaceId: string; connectionId: string; draftId: string }; Body: { expectedVersion: number; operationId: string } }>(
    base + "/drafts/:draftId",
    { schema: { params: object({ workspaceId: uuid, connectionId: uuid, draftId: uuid }), body: object({ expectedVersion: { type: "integer", minimum: 1 }, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(identity.database, scope, request.body.operationId, { command: "mail.delete-draft", ...request.params, ...request.body }, async (client) => {
        await providers.connection(client, request.params.connectionId);
      }, async (client) => {
        const draft = (await client.query<{ version: number }>("SELECT version FROM tantu.mail_drafts WHERE id=$1 AND connection_id=$2 FOR UPDATE", [request.params.draftId, request.params.connectionId])).rows[0];
        if (!draft) throw new Failure(404, "not_found", "Draft is unavailable.");
        if (draft.version !== request.body.expectedVersion) versionConflict();
        if ((await client.query("SELECT id FROM tantu.send_intents WHERE draft_id=$1 AND state IN('pending','unknown')", [request.params.draftId])).rowCount) {
          throw new Failure(409, "send_in_progress", "Resolve the pending or unknown send before deleting its draft.");
        }
        await client.query("DELETE FROM tantu.send_reviews WHERE draft_id=$1", [request.params.draftId]);
        await client.query("DELETE FROM tantu.mail_drafts WHERE id=$1 AND connection_id=$2", [request.params.draftId, request.params.connectionId]);
        return { id: request.params.draftId, version: draft.version + 1 };
      });
    },
  );

  app.get<{ Params: { workspaceId: string; connectionId: string } }>(
    base + "/attachment-options",
    { schema: { params } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return identity.database.transaction(scope, async (client) => {
        await providers.connectionForRead(client, request.params.connectionId);
        return { items: (await client.query("SELECT id,name,bytes FROM tantu.files WHERE state='clean' ORDER BY id LIMIT 50")).rows };
      });
    },
  );

  app.get<{ Params: { workspaceId: string; connectionId: string } }>(
    base + "/mail-preferences",
    { schema: { params } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      return identity.database.transaction(scope, async (client) => ({
        items: (await client.query('SELECT message_id AS "messageId",snoozed_until AS "snoozedUntil",tag,version FROM tantu.mail_preferences WHERE connection_id=$1 ORDER BY message_id LIMIT 1000', [request.params.connectionId])).rows,
        rules: (await client.query('SELECT id,name,field,contains,tag,enabled,version FROM tantu.mail_rules WHERE connection_id=$1 ORDER BY id LIMIT 50', [request.params.connectionId])).rows,
      }));
    },
  );

  app.post<{ Params: { workspaceId: string; connectionId: string }; Body: { messageId: string; snoozedUntil: string | null; expectedVersion: number; operationId: string } }>(
    base + "/snooze",
    { schema: { params, body: object({ messageId: { ...text(1024), pattern: "\\S" }, snoozedUntil: { anyOf: [{ type: "string", format: "date-time" }, { type: "null" }] }, expectedVersion: { type: "integer", minimum: 0 }, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      const until = request.body.snoozedUntil ? Date.parse(request.body.snoozedUntil) : null;
      if (until !== null && (until <= Date.now() || until > Date.now() + 90 * 86400000)) throw new Failure(400, "invalid_snooze", "Snooze must be within the next ninety days.");
      return change(identity.database, scope, request.body.operationId, { command: "mail.snooze", ...request.params, ...request.body }, async (client) => {
        await providers.connection(client, request.params.connectionId);
        if (!(await client.query("SELECT external_id FROM tantu.provider_projections WHERE connection_id=$1 AND kind='mail' AND external_id=$2", [request.params.connectionId, request.body.messageId])).rowCount) throw new Failure(404, "not_found", "Message unavailable.");
      }, async (client) => {
        const current = (await client.query<{ version: number }>("SELECT version FROM tantu.mail_preferences WHERE connection_id=$1 AND message_id=$2 FOR UPDATE", [request.params.connectionId, request.body.messageId])).rows[0];
        if ((current?.version ?? 0) !== request.body.expectedVersion) versionConflict();
        await client.query("INSERT INTO tantu.mail_preferences(workspace_id,connection_id,message_id,snoozed_until) VALUES($1,$2,$3,$4) ON CONFLICT(connection_id,message_id) DO UPDATE SET snoozed_until=excluded.snoozed_until,version=tantu.mail_preferences.version+1", [scope.workspaceId, request.params.connectionId, request.body.messageId, request.body.snoozedUntil]);
        return { id: request.params.connectionId, version: (current?.version ?? 0) + 1 };
      });
    },
  );

  app.post<{ Params: { workspaceId: string; connectionId: string }; Body: { id?: string; name: string; field: "from" | "subject"; contains: string; tag: string; enabled: boolean; expectedVersion: number; operationId: string } }>(
    base + "/rules",
    { schema: { params, body: object({ id: uuid, name: { ...text(100), pattern: "\\S" }, field: { enum: ["from", "subject"] }, contains: { ...text(200), pattern: "\\S" }, tag: { ...text(100), pattern: "\\S" }, enabled: { type: "boolean" }, expectedVersion: { type: "integer", minimum: 0 }, operationId: uuid }, ["name", "field", "contains", "tag", "enabled", "expectedVersion", "operationId"]) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      const input = request.body;
      return change(identity.database, scope, input.operationId, { command: "mail.personal-rule", ...request.params, ...input }, async (client) => {
        await providers.connection(client, request.params.connectionId);
      }, async (client) => {
        const result = input.id
          ? await client.query("UPDATE tantu.mail_rules SET name=$3,field=$4,contains=$5,tag=$6,enabled=$7,version=version+1 WHERE id=$1 AND connection_id=$2 AND version=$8 RETURNING id,version", [input.id, request.params.connectionId, input.name.trim(), input.field, input.contains.trim(), input.tag.trim(), input.enabled, input.expectedVersion])
          : await client.query("INSERT INTO tantu.mail_rules(workspace_id,connection_id,name,field,contains,tag,enabled) SELECT $1,$2,$3,$4,$5,$6,$7 WHERE (SELECT count(*) FROM tantu.mail_rules WHERE connection_id=$2)<50 RETURNING id,version", [scope.workspaceId, request.params.connectionId, input.name.trim(), input.field, input.contains.trim(), input.tag.trim(), input.enabled]);
        if (!result.rows[0]) versionConflict();
        return receipt(result.rows[0]);
      });
    },
  );

  app.delete<{ Params: { workspaceId: string; connectionId: string; ruleId: string }; Body: { expectedVersion: number; operationId: string } }>(
    base + "/rules/:ruleId",
    { schema: { params: object({ workspaceId: uuid, connectionId: uuid, ruleId: uuid }), body: object({ expectedVersion: { type: "integer", minimum: 1 }, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(identity.database, scope, request.body.operationId, { command: "mail.delete-rule", ...request.params, ...request.body }, async (client) => {
        await providers.connection(client, request.params.connectionId);
      }, async (client) => {
        const deleted = await client.query<{ version: number }>("DELETE FROM tantu.mail_rules WHERE id=$1 AND connection_id=$2 AND version=$3 RETURNING version", [request.params.ruleId, request.params.connectionId, request.body.expectedVersion]);
        if (!deleted.rowCount) versionConflict();
        return { id: request.params.ruleId, version: (deleted.rows[0]?.version ?? 1) + 1 };
      });
    },
  );
}
