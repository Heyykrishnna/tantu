import type { PoolClient } from "pg";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface JobScope { workspaceId: string; userId: string; recordId: string; fileId?: string }

export interface PublishedEventContext {
  readonly scope: JobScope;
  readonly eventIds: string[];
  readonly eventTypes: string[];
}

export interface EventPublishHooks {
  readonly onPublished?: (client: PoolClient, context: PublishedEventContext) => Promise<void>;
}

export function jobScope(data: unknown): JobScope {
  if (
    typeof data !== "object" ||
    data === null ||
    !("workspaceId" in data) ||
    !("userId" in data) ||
    !("recordId" in data) ||
    typeof data.workspaceId !== "string" ||
    typeof data.userId !== "string" ||
    typeof data.recordId !== "string" ||
    !uuidPattern.test(data.workspaceId) ||
    !uuidPattern.test(data.userId) ||
    !uuidPattern.test(data.recordId)
  ) {
    throw new Error("Invalid job envelope.");
  }
  const fileId = "fileId" in data ? data.fileId : undefined;
  if (fileId !== undefined && (typeof fileId !== "string" || !uuidPattern.test(fileId))) throw new Error("Invalid job file.");
  return { workspaceId: data.workspaceId, userId: data.userId, recordId: data.recordId, ...(fileId === undefined ? {} : { fileId }) };
}

export async function currentJobAccess(client: PoolClient, scope: JobScope): Promise<boolean> {
  await client.query("SELECT set_config('tantu.actor',$1,true),set_config('tantu.tenant',$2,true)", [scope.userId, scope.workspaceId]);
  const member = await client.query("SELECT user_id FROM tantu.memberships WHERE workspace_id=$1 AND user_id=$2 AND active FOR SHARE", [scope.workspaceId, scope.userId]);
  return member.rowCount === 1;
}

export function publishEvents(hooks: EventPublishHooks = {}) {
  return async (client: PoolClient, data: unknown): Promise<void> => {
    const scope = jobScope(data);
    const member = await currentJobAccess(client, scope);
    const pending = await client.query<{ id: string; type: string }>(
      "SELECT id,type FROM tantu.events WHERE workspace_id=$1 AND actor_id=$2 AND record_id=$3 AND published_at IS NULL ORDER BY created_at,id",
      [scope.workspaceId, scope.userId, scope.recordId],
    );
    if (!pending.rowCount) return;

    const recordExists = member && (await client.query("SELECT id FROM tantu.records WHERE id=$1", [scope.recordId])).rowCount === 1;
    const isDeleteOnly = pending.rows.every((row) => row.type.endsWith(".deleted"));
    const publishable = member && (recordExists || isDeleteOnly);

    const eventIds = pending.rows.map((row) => row.id);
    const eventTypes = pending.rows.map((row) => row.type);

    await client.query(
      "UPDATE tantu.events SET published_at=now(),delivery_state=$2 WHERE id = ANY($1::uuid[]) AND published_at IS NULL",
      [eventIds, publishable ? "published" : "discarded"],
    );

    if (publishable && hooks.onPublished) {
      await hooks.onPublished(client, { scope, eventIds, eventTypes });
    }
  };
}
