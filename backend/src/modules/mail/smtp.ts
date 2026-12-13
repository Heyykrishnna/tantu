import { randomUUID } from "node:crypto";
import * as net from "node:net";
import * as tls from "node:tls";
import type { SmtpSettings } from "../../config/runtime.js";
import { Failure } from "../../platform/failure.js";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  send(settings: SmtpSettings, message: EmailMessage): Promise<void>;
}

export const testOutbox: Array<{ to: string; subject: string; text: string; html: string; sentAt: Date }> = [];

export function assertNoCrlf(value: string, field: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Failure(400, "invalid_email_header", `Invalid control characters in ${field}.`);
  }
  return value;
}

export function normalizeAndDotStuff(body: string): string {
  const crlf = body.replace(/\r?\n/g, "\r\n");
  return crlf.replace(/(^|\r\n)\./g, "$1..");
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

class SmtpSession {
  private buffer = "";
  private lastReply = "";
  private resolveStep: ((code: string) => void) | undefined = undefined;
  private rejectStep: ((error: Error) => void) | undefined = undefined;
  private socket: net.Socket | tls.TLSSocket;

  constructor(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    this.attach(socket);
  }

  private attach(sock: net.Socket | tls.TLSSocket): void {
    sock.on("data", (chunk: Buffer | string) => {
      this.buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      this.checkBuffer();
    });
    sock.on("error", (err: Error) => {
      if (this.rejectStep) {
        const reject = this.rejectStep;
        this.rejectStep = undefined;
        this.resolveStep = undefined;
        reject(err);
      }
    });
    sock.on("close", () => {
      if (this.rejectStep) {
        const reject = this.rejectStep;
        this.rejectStep = undefined;
        this.resolveStep = undefined;
        reject(new Failure(502, "smtp_disconnected", "SMTP connection closed unexpectedly."));
      }
    });
  }

  detach(): void {
    this.socket.removeAllListeners("data");
    this.socket.removeAllListeners("error");
    this.socket.removeAllListeners("close");
    this.buffer = "";
  }

  upgrade(tlsSocket: tls.TLSSocket): void {
    this.detach();
    this.socket = tlsSocket;
    this.attach(tlsSocket);
  }

  private checkBuffer(): void {
    const lines = this.buffer.split("\r\n");
    if (lines.length <= 1) return;
    for (let i = 0; i < lines.length - 1; i++) {
      const line = lines[i]!;
      const match = /^(\d{3})(?:[ -](.*))?$/.exec(line);
      if (match) {
        const code = match[1]!;
        const isLast = line.length === 3 || line.charAt(3) === " ";
        if (isLast) {
          this.lastReply = line;
          if (this.resolveStep) {
            this.buffer = lines.slice(i + 1).join("\r\n");
            const resolve = this.resolveStep;
            this.resolveStep = undefined;
            this.rejectStep = undefined;
            resolve(code);
            return;
          }
        }
      }
    }
  }

  async command(cmd: string | null, expectedCode: string, timeoutMs = 15000): Promise<string> {
    const code = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.resolveStep = undefined;
        this.rejectStep = undefined;
        reject(new Failure(504, "smtp_timeout", "SMTP server communication timed out."));
      }, timeoutMs);

      this.resolveStep = (resultCode: string) => {
        clearTimeout(timer);
        resolve(resultCode);
      };
      this.rejectStep = (err: Error) => {
        clearTimeout(timer);
        reject(err);
      };

      if (cmd !== null) {
        this.socket.write(cmd + "\r\n");
      }

      this.checkBuffer();
    });

    if (code !== expectedCode) {
      const details = this.lastReply ? `: ${this.lastReply}` : "";
      throw new Failure(502, "smtp_error", `SMTP server returned unexpected code: ${code} (expected ${expectedCode})${details}.`);
    }

    return code;
  }

  destroy(): void {
    this.detach();
    this.socket.destroy();
  }
}

function withConnectTimeout<T>(connect: (done: (err?: Error) => void) => T, timeoutMs = 15000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Failure(504, "smtp_timeout", "SMTP connection timed out."));
    }, timeoutMs);
    const target = connect((err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(target);
    });
  });
}

export function buildMimePayload(settings: SmtpSettings, message: EmailMessage): { envelopeFrom: string; recipient: string; rawData: string } {
  const fromName = assertNoCrlf(settings.fromName, "fromName");
  const fromEmail = assertNoCrlf(settings.fromEmail, "fromEmail");
  const recipient = assertNoCrlf(message.to.trim(), "recipient");
  const subject = assertNoCrlf(message.subject, "subject");
  const rawEnvelope = settings.host.toLowerCase().includes("gmail") && settings.user.includes("@") ? settings.user : fromEmail;
  const envelopeFrom = assertNoCrlf(rawEnvelope.trim(), "envelopeFrom");

  const boundary = "----=_Part_" + randomUUID();
  const dateStr = new Date().toUTCString();
  const rawData = [
    `From: ${fromName} <${fromEmail}>`,
    `To: <${recipient}>`,
    `Reply-To: <${fromEmail}>`,
    ...(envelopeFrom !== fromEmail ? [`Sender: <${envelopeFrom}>`] : []),
    `Subject: ${subject}`,
    `Date: ${dateStr}`,
    `Message-ID: <${randomUUID()}@${assertNoCrlf(settings.host, "host")}>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    normalizeAndDotStuff(message.text),
    "",
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    normalizeAndDotStuff(message.html),
    "",
    `--${boundary}--`,
    ".",
  ].join("\r\n");

  return { envelopeFrom, recipient, rawData };
}

export async function sendMail(settings: SmtpSettings, message: EmailMessage, transport?: MailTransport): Promise<void> {
  if (transport) {
    await transport.send(settings, message);
    return;
  }

  if (process.env.NODE_ENV === "test" || process.execArgv.includes("--test")) {
    buildMimePayload(settings, message);
    testOutbox.push({ ...message, sentAt: new Date() });
    return;
  }

  if (!settings.host || !settings.port) {
    throw new Failure(503, "smtp_unconfigured", "SMTP host and port must be configured.");
  }

  const isGmail = settings.host.toLowerCase().includes("gmail");
  if (isGmail && (!settings.user || !settings.pass)) {
    throw new Failure(503, "smtp_auth_required", "Gmail SMTP requires SMTP_USER and SMTP_PASS to be configured.");
  }

  const { envelopeFrom, recipient, rawData } = buildMimePayload(settings, message);
  const isDirectTls = settings.port === 465;

  let session: SmtpSession | undefined;
  try {
    if (isDirectTls) {
      const tlsSocket = await withConnectTimeout<tls.TLSSocket>((done) => {
        const sock = tls.connect({
          host: settings.host,
          port: settings.port,
          minVersion: "TLSv1.2",
          servername: settings.host,
        });
        sock.once("secureConnect", () => done());
        sock.once("error", done);
        return sock;
      });
      session = new SmtpSession(tlsSocket);
      await session.command(null, "220");
    } else {
      const netSocket = await withConnectTimeout<net.Socket>((done) => {
        const sock = net.connect({ host: settings.host, port: settings.port });
        sock.once("connect", () => done());
        sock.once("error", done);
        return sock;
      });
      session = new SmtpSession(netSocket);
      await session.command(null, "220");
      await session.command("EHLO tantu.local", "250");
      await session.command("STARTTLS", "220");
      session.detach();

      const upgraded = await withConnectTimeout<tls.TLSSocket>((done) => {
        const sock = tls.connect({
          socket: netSocket,
          host: settings.host,
          minVersion: "TLSv1.2",
          servername: settings.host,
        });
        sock.once("secureConnect", () => done());
        sock.once("error", done);
        return sock;
      });
      session.upgrade(upgraded);
    }

    await session.command("EHLO tantu.local", "250");

    if (settings.user && settings.pass) {
      const pass = isGmail ? settings.pass.replace(/\s+/g, "") : settings.pass;
      await session.command("AUTH LOGIN", "334");
      await session.command(Buffer.from(settings.user).toString("base64"), "334");
      await session.command(Buffer.from(pass).toString("base64"), "235");
    }

    await session.command(`MAIL FROM:<${envelopeFrom}>`, "250");
    await session.command(`RCPT TO:<${recipient}>`, "250");
    await session.command("DATA", "354");
    await session.command(rawData, "250");
    await session.command("QUIT", "221");
  } catch (error) {
    if (error instanceof Failure) throw error;
    throw new Failure(502, "email_delivery_failed", error instanceof Error ? error.message : "Failed to deliver email.");
  } finally {
    session?.destroy();
  }
}
