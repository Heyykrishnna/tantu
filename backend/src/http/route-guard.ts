import type { FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { Scope } from "../platform/database/database.js";
import type { Identity } from "../modules/workspace-access/service.js";

export type WorkspacePermission = "read" | "contributor" | "manager" | "owner";

export async function workspaceScope(
  identity: Identity,
  request: FastifyRequest,
  workspaceId: string,
  permission: WorkspacePermission,
): Promise<Scope> {
  const mutation = request.method !== "GET" && request.method !== "HEAD";
  const scope = await identity.scope(request, workspaceId, mutation);
  if (permission === "read") return scope;
  await identity.database.transaction(scope, async (client) => {
    await requireRole(identity, client, scope, permission);
  });
  return scope;
}

export async function requireRole(
  identity: Identity,
  client: PoolClient,
  scope: Scope,
  permission: WorkspacePermission,
): Promise<void> {
  if (permission === "contributor") {
    await identity.requireContributor(client, scope);
  } else if (permission === "manager") {
    await identity.requireManager(client, scope, false);
  } else if (permission === "owner") {
    await identity.requireManager(client, scope, true);
  }
}

export async function workspaceTx<T>(
  identity: Identity,
  request: FastifyRequest,
  workspaceId: string,
  permission: WorkspacePermission,
  fn: (client: PoolClient, scope: Scope) => Promise<T>,
): Promise<T> {
  const mutation = request.method !== "GET" && request.method !== "HEAD";
  const scope = await identity.scope(request, workspaceId, mutation);
  return identity.database.transaction(scope, async (client) => {
    await requireRole(identity, client, scope, permission);
    return fn(client, scope);
  });
}
