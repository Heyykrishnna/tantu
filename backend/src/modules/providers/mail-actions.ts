import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Scope } from "../../platform/database/database.js";
import { object, text, uuid } from "../../http/schema.js";
import { object as valueObject, string, array } from "../../platform/value.js";
import { Failure } from "../../platform/failure.js";
import { readLimit, decodeCursor, pageRows } from "../../platform/pagination.js";
import type { Identity } from "../workspace-access/service.js";
import type { Providers } from "./service.js";
import type { Queue } from "../../workers/queue.js";
import { effectQueue } from "../../workers/queue.js";
import { change } from "../connected-work/change.js";
import { ProviderFailure } from "./http.js";
import { runCalendarEffect } from "./calendar-effects.js";

interface MailAction { kind: "mail"; messageId: string; action: "read" | "unread" | "label" | "move"; targetId: string | null; etag: string | null }

function mailAction(value: unknown): MailAction {
  const row = valueObject(value);
  const action = row.action;
  if (!(action === "read" || action === "unread" || action === "label" || action === "move")) throw new Error("Invalid stored mailbox action.");
  return { kind: "mail", messageId: string(row.messageId), action, targetId: typeof row.targetId === "string" ? row.targetId : null, etag: typeof row.etag === "string" ? row.etag : null };
}

export async function runProviderEffect(providers: Providers, scope: Scope, id: string): Promise<{ state: string }> {
  const kind = await providers.database.transaction(scope, async (client) => (await client.query<{ request: unknown }>("SELECT r.request FROM tantu.provider_effects e JOIN tantu.provider_effect_reviews r ON r.id=e.review_id WHERE e.id=$1", [id])).rows[0]);
  if (!kind) throw new Failure(404, "not_found", "Provider operation unavailable.");
  if (valueObject(kind.request).kind !== "mail") return runCalendarEffect(providers, scope, id);
  const claimed = await providers.database.transaction(scope, async (client) => {
    const result = await client.query("UPDATE tantu.provider_effects SET state='unknown' WHERE id=$1 AND state='pending' RETURNING id", [id]);
    return result.rowCount === 1;
  });
  return providers.database.transaction(scope, async (client) => {
    const row = (await client.query<{ state: string; connection_id: string; connection_version: number; request: unknown; expires_at: Date }>(
      "SELECT e.state,e.connection_id,r.connection_version,r.request,r.expires_at FROM tantu.provider_effects e JOIN tantu.provider_effect_reviews r ON r.id=e.review_id WHERE e.id=$1 FOR UPDATE OF e",
      [id],
    )).rows[0];
    if (!row) throw new Failure(404, "not_found", "Provider operation unavailable.");
    if (!claimed) return { state: row.state };
    let attempted = false;
    try {
      if (!(await client.query("SELECT 1 FROM tantu.memberships WHERE workspace_id=$1 AND user_id=$2 AND active FOR SHARE", [scope.workspaceId, scope.userId])).rowCount) throw new Failure(403, "forbidden", "Membership changed.");
      const account = await providers.connection(client, row.connection_id);
      if (account.version !== row.connection_version || row.expires_at.getTime() < Date.now()) throw new Failure(409, "review_expired", "Review the mailbox action again.");
      const input = mailAction(row.request);
      const token = await providers.access(client, account);
      attempted = true;
      if (account.provider === "google") {
        const body = input.action === "read" ? { removeLabelIds: ["UNREAD"] } : input.action === "unread" ? { addLabelIds: ["UNREAD"] } : { addLabelIds: [input.targetId] };
        await providers.http.request(account.provider, token, `/gmail/v1/users/me/messages/${encodeURIComponent(input.messageId)}/modify`, "POST", body);
      } else {
        await providers.http.request(
          account.provider,
          token,
          `/v1.0/me/messages/${encodeURIComponent(input.messageId)}` + (input.action === "move" ? "/move" : ""),
          input.action === "move" ? "POST" : "PATCH",
          input.action === "move" ? { destinationId: input.targetId } : { isRead: input.action === "read" },
          input.etag ?? undefined,
        );
      }
      await client.query("UPDATE tantu.provider_effects SET state='confirmed' WHERE id=$1", [id]);
      return { state: "confirmed" };
    } catch (error) {
      if (error instanceof ProviderFailure) {
        await providers.recordFailure(client, row.connection_id, error.providerStatus, error.retrySeconds);
      }
      const rejected = error instanceof ProviderFailure && [400, 401, 403, 404, 409, 412, 429].includes(error.providerStatus);
      const state = !attempted || rejected ? "failed" : "unknown";
      await client.query("UPDATE tantu.provider_effects SET state=$2 WHERE id=$1", [id, state]);
      return { state };
    }
  });
}

export function mailActionRoutes(app: FastifyInstance, identity: Identity, providers: Providers, queue: Queue): void {
  const base = "/api/v1/workspaces/:workspaceId/providers/:connectionId/mail-actions";
  const params = object({ workspaceId: uuid, connectionId: uuid });

  app.post<{ Params: { workspaceId: string; connectionId: string; effectId: string } }>(
    base + "/:effectId/reconcile",
    { schema: { params: object({ workspaceId: uuid, connectionId: uuid, effectId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return identity.database.transaction(scope, async (client) => {
        const effect = (await client.query<{ state: string; request: unknown }>(
          "SELECT e.state,r.request FROM tantu.provider_effects e JOIN tantu.provider_effect_reviews r ON r.id=e.review_id WHERE e.id=$1 AND e.connection_id=$2 AND r.request->>'kind'='mail' FOR UPDATE OF e",
          [request.params.effectId, request.params.connectionId],
        )).rows[0];
        if (!effect) throw new Failure(404, "not_found", "Mailbox operation unavailable.");
        if (effect.state !== "unknown") return { state: effect.state };
        const account = await providers.connection(client, request.params.connectionId);
        const input = mailAction(effect.request);
        const token = await providers.access(client, account);
        try {
          const current = valueObject(await providers.http.request(account.provider, token, account.provider === "google" ? `/gmail/v1/users/me/messages/${encodeURIComponent(input.messageId)}?format=metadata` : `/v1.0/me/messages/${encodeURIComponent(input.messageId)}?$select=id,isRead,parentFolderId`));
          const labels = Array.isArray(current.labelIds) ? array(current.labelIds) : [];
          const confirmed = account.provider === "google"
            ? Array.isArray(current.labelIds) && (input.action === "read" ? !labels.includes("UNREAD") : input.action === "unread" ? labels.includes("UNREAD") : labels.includes(input.targetId))
            : input.action === "move" ? current.parentFolderId === input.targetId : current.isRead === (input.action === "read");
          if (confirmed) await client.query("UPDATE tantu.provider_effects SET state='confirmed' WHERE id=$1", [request.params.effectId]);
          return { state: confirmed ? "confirmed" : "unknown" };
        } catch (error) {
          if (error instanceof ProviderFailure && (error.providerStatus === 429 || error.providerStatus >= 500)) {
            await providers.recordFailure(client, account.id, error.providerStatus, error.retrySeconds);
            return { state: "unknown" };
          }
          throw error;
        }
      });
    },
  );

  app.get<{ Params: { workspaceId: string; connectionId: string } }>(base + "/targets", { schema: { params } }, async (request) => {
    const scope = await identity.scope(request, request.params.workspaceId);
    return identity.database.transaction(scope, async (client) => {
      const account = await providers.connectionForRead(client, request.params.connectionId);
      const token = await providers.access(client, account);
      const result = valueObject(await providers.http.request(account.provider, token, account.provider === "google" ? "/gmail/v1/users/me/labels" : "/v1.0/me/mailFolders?$top=100"));
      return {
        provider: account.provider,
        items: array(account.provider === "google" ? result.labels : result.value).slice(0, 100).map((value) => {
          const row = valueObject(value);
          return { id: string(row.id), name: typeof row.name === "string" ? row.name : string(row.displayName) };
        }),
        truncated: !!result["@odata.nextLink"],
      };
    });
  });

  app.post<{ Params: { workspaceId: string; connectionId: string }; Body: { messageId: string; action: MailAction["action"]; targetId: string | null } }>(
    base + "/review",
    { schema: { params, body: object({ messageId: { ...text(1024), pattern: "\\S" }, action: { enum: ["read", "unread", "label", "move"] }, targetId: { anyOf: [text(1024), { type: "null" }] } }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return identity.database.transaction(scope, async (client) => {
        const account = await providers.connection(client, request.params.connectionId);
        if (account.provider === "google" && (request.body.action === "move" || !account.scopes.includes("https://www.googleapis.com/auth/gmail.modify"))) {
          throw new Failure(403, "capability_unavailable", "Google supports reviewed labels/read state with Gmail modify consent; folders are not Gmail labels.");
        }
        if (account.provider === "microsoft" && (request.body.action === "label" || !account.scopes.some((value) => value.toLowerCase() === "mail.readwrite"))) {
          throw new Failure(403, "capability_unavailable", "Microsoft supports read state and folder moves with Mail.ReadWrite consent.");
        }
        const token = await providers.access(client, account);
        const current = valueObject(await providers.http.request(account.provider, token, account.provider === "google" ? `/gmail/v1/users/me/messages/${encodeURIComponent(request.body.messageId)}?format=metadata` : `/v1.0/me/messages/${encodeURIComponent(request.body.messageId)}?$select=id,subject,isRead,parentFolderId`));
        if (["label", "move"].includes(request.body.action)) {
          if (!request.body.targetId) throw new Failure(400, "target_required", "Choose an existing provider label or folder.");
          await providers.http.request(account.provider, token, account.provider === "google" ? `/gmail/v1/users/me/labels/${encodeURIComponent(request.body.targetId)}` : `/v1.0/me/mailFolders/${encodeURIComponent(request.body.targetId)}`);
        }
        await client.query("DELETE FROM tantu.provider_effect_reviews WHERE expires_at<now()");
        const edit = { kind: "mail", ...request.body, etag: typeof current["@odata.etag"] === "string" ? current["@odata.etag"] : null };
        const row = (await client.query<{ id: string }>("INSERT INTO tantu.provider_effect_reviews(workspace_id,connection_id,connection_version,request) VALUES($1,$2,$3,$4) RETURNING id", [scope.workspaceId, account.id, account.version, JSON.stringify(edit)])).rows[0];
        if (!row) throw new Error("Mailbox review missing.");
        return { id: row.id, request: edit, current, warning: "This changes the provider mailbox only. Labels and folders retain their provider-specific meaning.", expiresInSeconds: 600 };
      });
    },
  );

  app.post<{ Params: { workspaceId: string; connectionId: string }; Body: { reviewId: string; operationId: string } }>(
    base + "/apply",
    { schema: { params, body: object({ reviewId: uuid, operationId: uuid }) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId, true);
      return change(identity.database, scope, request.body.operationId, { command: "mail.action", ...request.params, ...request.body }, async (client) => {
        await providers.connection(client, request.params.connectionId);
      }, async (client) => {
        const account = await providers.connection(client, request.params.connectionId);
        const review = (await client.query<{ request: unknown; connection_version: number }>("SELECT request,connection_version FROM tantu.provider_effect_reviews WHERE id=$1 AND connection_id=$2 AND expires_at>now() FOR UPDATE", [request.body.reviewId, account.id])).rows[0];
        if (!review || valueObject(review.request).kind !== "mail" || review.connection_version !== account.version) throw new Failure(409, "review_expired", "Review the mailbox action again.");
        const candidate = randomUUID();
        await client.query("INSERT INTO tantu.provider_effects(id,workspace_id,connection_id,review_id) VALUES($1,$2,$3,$4) ON CONFLICT(review_id) DO NOTHING", [candidate, scope.workspaceId, account.id, request.body.reviewId]);
        const id = (await client.query<{ id: string }>("SELECT id FROM tantu.provider_effects WHERE review_id=$1", [request.body.reviewId])).rows[0]?.id;
        if (!id) throw new Error("Mailbox intent missing.");
        await queue.enqueue(client, effectQueue, id, { ...scope, recordId: account.id, effectId: id });
        return { id, version: 1 };
      });
    },
  );

  app.get<{ Params: { workspaceId: string; connectionId: string }; Querystring: { cursor?: string; limit?: string } }>(
    base + "/operations",
    { schema: { params, querystring: object({ cursor: text(512), limit: { type: "string", pattern: "^(?:[1-9]|[1-9][0-9]|100)$" } }, []) } },
    async (request) => {
      const scope = await identity.scope(request, request.params.workspaceId);
      const limit = readLimit(request.query.limit, 50, 100);
      const decoded = decodeCursor(request.query.cursor);
      const cursorCreatedAt = typeof decoded?.createdAt === "string" ? decoded.createdAt : null;
      const cursorId = typeof decoded?.id === "string" ? decoded.id : null;
      return identity.database.transaction(scope, async (client) => {
        const rows = (await client.query<{ id: string; state: string; request: unknown; createdAt: string }>(
          "SELECT e.id,e.state,r.request,e.created_at::text AS \"createdAt\" FROM tantu.provider_effects e JOIN tantu.provider_effect_reviews r ON r.id=e.review_id WHERE e.connection_id=$1 AND r.request->>'kind'='mail' AND ($2::timestamptz IS NULL OR (e.created_at,e.id)<($2::timestamptz,$3::uuid)) ORDER BY e.created_at DESC,e.id DESC LIMIT $4",
          [request.params.connectionId, cursorCreatedAt, cursorId, limit + 1],
        )).rows;
        return pageRows(rows, limit, (item) => ({ createdAt: item.createdAt, id: item.id }));
      });
    },
  );
}
