import { Temporal } from "@js-temporal/polyfill";
import type { Scope } from "../../platform/database/database.js";
import { Failure } from "../../platform/failure.js";
import { object, string, array } from "../../platform/value.js";
import type { Providers } from "./service.js";
import { ProviderFailure } from "./http.js";
import { civilInstant, expandRecurrence } from "../scheduling/time.js";

export interface CalendarEdit {
  action: "create" | "update" | "delete";
  externalId: string | null;
  etag: string | null;
  scope: "single" | "occurrence" | "series";
  title: string;
  start: string;
  end: string;
  timezone: string;
  allDay: boolean;
  attendees: string[];
  frequency: "none" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  count: number;
  interval: number;
}

export function calendarEdit(value: unknown): CalendarEdit {
  const row = object(value);
  const action = row.action;
  const scope = row.scope;
  const frequency = row.frequency;
  if (
    !(action === "create" || action === "update" || action === "delete") ||
    !(scope === "single" || scope === "occurrence" || scope === "series") ||
    !(frequency === "none" || frequency === "DAILY" || frequency === "WEEKLY" || frequency === "MONTHLY" || frequency === "YEARLY") ||
    typeof row.allDay !== "boolean" ||
    typeof row.count !== "number" ||
    typeof row.interval !== "number"
  ) {
    throw new Failure(400, "invalid_event", "The calendar edit is invalid.");
  }
  const result: CalendarEdit = {
    action,
    scope,
    frequency,
    externalId: row.externalId === null ? null : string(row.externalId),
    etag: row.etag === null ? null : string(row.etag),
    title: string(row.title),
    start: string(row.start),
    end: string(row.end),
    timezone: string(row.timezone),
    allDay: row.allDay,
    attendees: array(row.attendees).map(string),
    count: row.count,
    interval: row.interval,
  };
  if (action !== "create" && !result.externalId) throw new Failure(400, "event_required", "Select an existing event.");
  if (action !== "delete" && !result.title.trim()) throw new Failure(400, "title_required", "Event title is required.");
  if (action === "delete") return result;
  if (result.allDay) {
    let start: Temporal.PlainDate;
    let end: Temporal.PlainDate;
    try {
      start = Temporal.PlainDate.from(result.start);
      end = Temporal.PlainDate.from(result.end);
    } catch {
      throw new Failure(400, "invalid_date_range", "All-day events require valid date-only boundaries.");
    }
    if (Temporal.PlainDate.compare(start, end) >= 0 || start.until(end).days > 366) {
      throw new Failure(400, "invalid_date_range", "All-day end is exclusive and must be after the start, within one year.");
    }
    civilInstant(result.start + "T00:00", result.timezone);
  } else {
    const duration = Date.parse(civilInstant(result.end, result.timezone)) - Date.parse(civilInstant(result.start, result.timezone));
    if (duration < 60000 || duration > 7 * 86400000) throw new Failure(400, "invalid_duration", "Timed events must last one minute to seven days.");
  }
  if (frequency !== "none") {
    const start = (result.allDay ? result.start + "T00:00:00" : result.start.length === 16 ? result.start + ":00" : result.start).replace(/[-:]/g, "");
    expandRecurrence(`DTSTART:${start}\nRRULE:FREQ=${frequency};COUNT=${result.count};INTERVAL=${result.interval}`, result.timezone);
    if (scope === "occurrence") throw new Failure(400, "occurrence_recurrence", "An occurrence edit cannot replace the series recurrence.");
  }
  return result;
}

export function calendarBody(input: CalendarEdit, provider: "google" | "microsoft", intentId: string): object {
  const date = Temporal.PlainDate.from(input.start.slice(0, 10));
  const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const start = input.allDay ? input.start + "T00:00:00" : input.start;
  const end = input.allDay ? input.end + "T00:00:00" : input.end;
  if (provider === "google") {
    return {
      ...(input.action === "create" ? { id: intentId.replaceAll("-", "") } : {}),
      summary: input.title,
      start: input.allDay ? { date: input.start } : { dateTime: civilInstant(start, input.timezone), timeZone: input.timezone },
      end: input.allDay ? { date: input.end } : { dateTime: civilInstant(end, input.timezone), timeZone: input.timezone },
      attendees: input.attendees.map((email) => ({ email })),
      ...(input.scope === "occurrence" ? {} : { recurrence: input.frequency === "none" ? [] : [`RRULE:FREQ=${input.frequency};COUNT=${input.count};INTERVAL=${input.interval}`] }),
    };
  }
  const pattern = {
    type: input.frequency === "WEEKLY" ? "weekly" : input.frequency === "MONTHLY" ? "absoluteMonthly" : input.frequency === "YEARLY" ? "absoluteYearly" : "daily",
    interval: input.interval,
    ...(input.frequency === "WEEKLY" ? { daysOfWeek: [weekdays[date.dayOfWeek - 1]], firstDayOfWeek: "monday" } : {}),
    ...(["MONTHLY", "YEARLY"].includes(input.frequency) ? { dayOfMonth: date.day } : {}),
    ...(input.frequency === "YEARLY" ? { month: date.month } : {}),
  };
  return {
    ...(input.action === "create" ? { transactionId: intentId } : {}),
    subject: input.title,
    start: { dateTime: start, timeZone: input.timezone },
    end: { dateTime: end, timeZone: input.timezone },
    isAllDay: input.allDay,
    attendees: input.attendees.map((address) => ({ emailAddress: { address }, type: "required" })),
    ...(input.scope === "occurrence" ? {} : { recurrence: input.frequency === "none" ? null : { pattern, range: { type: "numbered", startDate: date.toString(), numberOfOccurrences: input.count, recurrenceTimeZone: input.timezone } } }),
  };
}

export function eventPath(provider: "google" | "microsoft", id?: string): string {
  return provider === "google" ? "https://www.googleapis.com/calendar/v3/calendars/primary/events" + (id ? "/" + encodeURIComponent(id) : "") : "/v1.0/me/events" + (id ? "/" + encodeURIComponent(id) : "");
}

export async function runCalendarEffect(providers: Providers, scope: Scope, id: string): Promise<{ state: string }> {
  const claimed = await providers.database.transaction(scope, async (client) => {
    const row = (await client.query<{ state: string }>("SELECT state FROM tantu.provider_effects WHERE id=$1 FOR UPDATE", [id])).rows[0];
    if (!row) throw new Failure(404, "not_found", "Calendar operation is unavailable.");
    if (row.state !== "pending") return false;
    await client.query("UPDATE tantu.provider_effects SET state='unknown' WHERE id=$1", [id]);
    return true;
  });
  if (!claimed) {
    return providers.database.transaction(scope, async (client) => ({ state: (await client.query<{ state: string }>("SELECT state FROM tantu.provider_effects WHERE id=$1", [id])).rows[0]?.state ?? "unknown" }));
  }
  return providers.database.transaction(scope, async (client) => {
    if (!(await client.query("SELECT 1 FROM tantu.memberships WHERE workspace_id=$1 AND user_id=$2 AND active FOR SHARE", [scope.workspaceId, scope.userId])).rowCount) return { state: "unknown" };
    const effect = (await client.query<{ connection_id: string; connection_version: number; request: unknown; expires_at: Date }>("SELECT e.connection_id,r.connection_version,r.request,r.expires_at FROM tantu.provider_effects e JOIN tantu.provider_effect_reviews r ON r.id=e.review_id WHERE e.id=$1 FOR UPDATE OF e", [id])).rows[0];
    if (!effect) return { state: "unknown" };
    let attempted = false;
    try {
      const account = await providers.connection(client, effect.connection_id);
      if (account.version !== effect.connection_version || effect.expires_at.getTime() < Date.now()) throw new Failure(409, "review_expired", "Review the calendar action again.");
      const input = calendarEdit(effect.request);
      const token = await providers.access(client, account);
      const providerId = input.action === "create" && account.provider === "google" ? id.replaceAll("-", "") : input.externalId;
      if (providerId) await client.query("UPDATE tantu.provider_effects SET provider_id=$2 WHERE id=$1", [id, providerId]);
      attempted = true;
      const result = await providers.http.request(
        account.provider,
        token,
        eventPath(account.provider, input.action === "create" ? undefined : input.externalId ?? undefined) + (account.provider === "google" ? "?sendUpdates=all" : ""),
        input.action === "create" ? "POST" : input.action === "delete" ? "DELETE" : "PATCH",
        input.action === "delete" ? undefined : calendarBody(input, account.provider, id),
        input.etag ?? undefined,
      );
      if (input.action !== "delete") await client.query("UPDATE tantu.provider_effects SET provider_id=$2 WHERE id=$1", [id, string(object(result).id)]);
      await client.query("UPDATE tantu.provider_effects SET state='confirmed' WHERE id=$1", [id]);
      return { state: "confirmed" };
    } catch (error) {
      if (error instanceof ProviderFailure) {
        await providers.recordFailure(client, effect.connection_id, error.providerStatus, error.retrySeconds);
      }
      const rejected = error instanceof ProviderFailure && [400, 401, 403, 404, 409, 410, 412, 413, 429].includes(error.providerStatus);
      const state = !attempted || rejected ? "failed" : "unknown";
      await client.query("UPDATE tantu.provider_effects SET state=$2 WHERE id=$1", [id, state]);
      return { state };
    }
  });
}
