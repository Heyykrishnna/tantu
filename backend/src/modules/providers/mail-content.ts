import { addressParser } from "postal-mime";
import type { PoolClient } from "pg";
import { Failure } from "../../platform/failure.js";
import { array, object, string } from "../../platform/value.js";
import { digest } from "../workspace-access/credentials.js";
import { FileStore } from "../files/store.js";
import type { Providers, Connection } from "./service.js";

export interface MailAttachment { id: string; name: string; bytes: number; mediaType: string; digest: string; version: number }

export async function attachments(client: PoolClient, ids: string[], provider: "google" | "microsoft"): Promise<{ items: MailAttachment[]; fingerprint: string }> {
  const items: MailAttachment[] = [];
  for (const id of [...ids].sort()) {
    const file = (await client.query<MailAttachment>('SELECT id,name,bytes,media_type AS "mediaType",digest,version FROM tantu.files WHERE id=$1 AND state=\'clean\' FOR SHARE', [id])).rows[0];
    if (!file) throw new Failure(409, "attachment_unavailable", "A selected file is unavailable, unscanned or no longer authorized.");
    items.push(file);
  }
  if (items.length > 10 || items.reduce((sum, file) => sum + file.bytes, 0) > (provider === "google" ? 10 * 1024 * 1024 : 2 * 1024 * 1024)) {
    throw new Failure(413, "attachment_limit", provider === "google" ? "Google attachments are limited to 10 MiB total." : "Microsoft attachments are limited to 2 MiB total in this workflow.");
  }
  return { items, fingerprint: digest(JSON.stringify(items)) };
}

export function addresses(value: string): string[] {
  const parsed = addressParser(value, { flatten: true });
  return parsed.flatMap((entry) => ("address" in entry && entry.address ? [entry.address.toLowerCase()] : [])).filter((address) => /^[^\s<>@\r\n]+@[^\s<>@\r\n]+\.[^\s<>@\r\n]+$/.test(address));
}

export interface DraftContent {
  recipients: string[];
  subject: string;
  body: string;
  mode?: "new" | "reply" | "replyAll" | "forward";
  sourceId?: string | null;
  attachmentIds?: string[];
}

export async function draftContent(client: PoolClient, providers: Providers, account: Connection, input: DraftContent, derive = true) {
  const mode = input.mode ?? "new";
  let recipients = input.recipients;
  let subject = input.subject;
  let body = input.body;
  let source: Record<string, unknown> = {};
  if (mode !== "new") {
    if (!input.sourceId) throw new Failure(400, "source_required", "Choose a source message for reply or forward.");
    const projection = (await client.query<{ data: unknown }>("SELECT data FROM tantu.provider_projections WHERE connection_id=$1 AND kind='mail' AND external_id=$2", [account.id, input.sourceId])).rows[0];
    if (!projection) throw new Failure(404, "source_unavailable", "The source message is outside your synchronized mailbox coverage.");
    const token = await providers.access(client, account);
    const message = object(await providers.http.request(account.provider, token, account.provider === "google" ? `/gmail/v1/users/me/messages/${encodeURIComponent(input.sourceId)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Reply-To&metadataHeaders=Message-ID&metadataHeaders=References&metadataHeaders=Subject` : `/v1.0/me/messages/${encodeURIComponent(input.sourceId)}?$select=id,subject,from,replyTo,toRecipients,ccRecipients,internetMessageId,conversationId`));
    if (account.provider === "google") {
      const headers = array(object(message.payload).headers).map(object);
      const header = (name: string) => { const value = headers.find((row) => String(row.name).toLowerCase() === name)?.value; return typeof value === "string" ? value : ""; };
      const rfcId = header("message-id");
      if (/[\r\n]/.test(rfcId) || rfcId.length > 1000) throw new Failure(400, "invalid_source_headers", "The source message has unsupported reply headers.");
      source = { threadId: string(message.threadId), messageId: rfcId, references: header("references").replace(/[\r\n]/g, " ").slice(0, 2000), from: header("reply-to") || header("from"), to: header("to"), cc: header("cc"), subject: header("subject") };
    } else {
      const recipient = (value: unknown) => { const address = object(object(value).emailAddress).address; return typeof address === "string" ? address : ""; };
      const rfcId = typeof message.internetMessageId === "string" ? message.internetMessageId : "";
      if (/[\r\n]/.test(rfcId) || rfcId.length > 1000) throw new Failure(400, "invalid_source_headers", "The source message has unsupported reply headers.");
      source = { messageId: rfcId, from: Array.isArray(message.replyTo) && message.replyTo.length ? message.replyTo.map(recipient).join(",") : recipient(message.from), to: array(message.toRecipients ?? []).map(recipient).join(","), cc: array(message.ccRecipients ?? []).map(recipient).join(","), subject: string(message.subject) };
    }
    if (!recipients.length && mode !== "forward") recipients = [...new Set(addresses(String(source.from) + (mode === "replyAll" ? "," + String(source.to) + "," + String(source.cc) : "")))].filter((address) => address !== account.address.toLowerCase());
    if (!subject.trim()) subject = (mode === "forward" ? "Fwd: " : /^re:/i.test(String(source.subject)) ? "" : "Re: ") + String(source.subject);
    if (mode === "forward" && derive) {
      const original = object(projection.data);
      body = body + "\n\n--- Forwarded message ---\nFrom: " + String(source.from) + "\nSubject: " + String(source.subject) + "\n\n" + (typeof original.body === "string" ? original.body : "");
    }
  }
  if (!recipients.length || recipients.length > 20 || subject.length > 200 || /[\r\n]/.test(subject) || body.length > 100000) {
    throw new Failure(400, "invalid_draft", "Review up to twenty recipients, a one-line subject and a bounded plain-text body.");
  }
  const files = await attachments(client, input.attachmentIds ?? [], account.provider);
  return { recipients, subject, body, mode, sourceId: input.sourceId ?? null, source, files };
}

export async function attachmentBytes(providers: Providers, files: MailAttachment[]): Promise<{ file: MailAttachment; bytes: Buffer }[]> {
  const store = new FileStore(providers.runtime.storagePath);
  const result: { file: MailAttachment; bytes: Buffer }[] = [];
  for (const file of files) {
    let bytes: Buffer;
    try {
      bytes = await store.read(file.id);
    } catch {
      throw new Failure(409, "attachment_unavailable", "An attachment file is no longer available on disk.");
    }
    if (bytes.length !== file.bytes || digest(bytes) !== file.digest) throw new Failure(409, "attachment_changed", "An attachment changed after review.");
    result.push({ file, bytes });
  }
  return result;
}

function assertHeaderSafe(value: string): string {
  if (/[\r\n\0]/.test(value)) throw new Failure(400, "invalid_header", "Message headers cannot contain line breaks.");
  return value;
}

export function mimeMessage(sender: string, recipients: string[], subject: string, body: string, messageId: string, source: Record<string, unknown>, files: { file: MailAttachment; bytes: Buffer }[]): string {
  const safeSender = assertHeaderSafe(sender);
  const safeRecipients = recipients.map(assertHeaderSafe);
  const safeMessageId = assertHeaderSafe(messageId);
  const encoded = (value: string) => "=?UTF-8?B?" + Buffer.from(value).toString("base64") + "?=";
  const base64 = (bytes: Buffer) => bytes.toString("base64").match(/.{1,76}/g)?.join("\r\n") ?? "";
  const boundary = "tantu-" + safeMessageId.replace(/[^a-z0-9]/gi, "");
  const headers = [`From: ${safeSender}`, `To: ${safeRecipients.join(", ")}`, `Subject: ${encoded(subject)}`, `Message-ID: <${safeMessageId}>`, "MIME-Version: 1.0"];
  if (typeof source.messageId === "string" && source.messageId) {
    const safeReply = assertHeaderSafe(source.messageId);
    const safeRefs = typeof source.references === "string" ? assertHeaderSafe(source.references) : "";
    headers.push("In-Reply-To: " + safeReply);
    headers.push("References: " + (safeRefs ? safeRefs + " " : "") + safeReply);
  }
  if (!files.length) return [...headers, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", base64(Buffer.from(body))].join("\r\n");
  const parts = [...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", base64(Buffer.from(body))];
  for (const { file, bytes } of files) {
    parts.push(`--${boundary}`, `Content-Type: ${file.mediaType}`, "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename="${encoded(file.name)}"`, "", base64(bytes));
  }
  parts.push(`--${boundary}--`, "");
  return parts.join("\r\n");
}
