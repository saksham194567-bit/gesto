import "server-only";
import { getDb } from "@/lib/server/db";
import { newId } from "./tokens";

export type EmailTransport = "smtp" | "resend" | "console" | "disabled";

/**
 * Resolves the email transport at call time:
 *  1. explicit EMAIL_TRANSPORT (smtp | resend | console | disabled)
 *  2. SMTP_HOST set → smtp
 *  3. RESEND_API_KEY set → resend
 *  4. development/test → console (dev outbox), production → disabled
 */
export function resolveEmailTransport(): EmailTransport {
  const explicit = process.env.EMAIL_TRANSPORT?.trim().toLowerCase();
  if (explicit === "smtp" || explicit === "resend" || explicit === "console" || explicit === "disabled") {
    return explicit;
  }
  if (process.env.SMTP_HOST) return "smtp";
  if (process.env.RESEND_API_KEY) return "resend";
  return process.env.NODE_ENV === "production" ? "disabled" : "console";
}

export function appUrl(): string {
  return (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

/** True when the configured transport has everything it needs to deliver mail. */
export function emailTransportReady(): boolean {
  const transport = resolveEmailTransport();
  if (transport === "console") return true;
  if (transport === "smtp") return Boolean(process.env.SMTP_HOST);
  if (transport === "resend") return Boolean(process.env.RESEND_API_KEY);
  return false;
}

function fromAddress(): string {
  return process.env.EMAIL_FROM?.trim() || "Gesto <no-reply@gesto.local>";
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailResult {
  delivered: boolean;
  transport: EmailTransport;
}

export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const transport = resolveEmailTransport();
  try {
    if (transport === "disabled") {
      console.warn("[email] EMAIL_TRANSPORT is disabled; message not sent.");
      return { delivered: false, transport };
    }
    if (transport === "console") {
      // Development/demo only: store in the dev outbox and print to the server log.
      getDb()
        .prepare("INSERT INTO email_outbox (id, to_email, subject, body, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(newId(), message.to, message.subject, message.text, Date.now());
      console.log(`\n[email:console] To: ${message.to}\n[email:console] Subject: ${message.subject}\n${message.text}\n`);
      return { delivered: true, transport };
    }
    if (transport === "smtp") {
      const host = process.env.SMTP_HOST;
      if (!host) {
        console.error("[email] SMTP_HOST is not configured.");
        return { delivered: false, transport };
      }
      const nodemailer = (await import("nodemailer")).default;
      const port = Number(process.env.SMTP_PORT || 587);
      const user = process.env.SMTP_USER;
      const pass = process.env.SMTP_PASS;
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: process.env.SMTP_SECURE === "true" || port === 465,
        auth: user ? { user, pass: pass ?? "" } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
      await transporter.sendMail({
        from: fromAddress(),
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      return { delivered: true, transport };
    }
    if (transport === "resend") {
      const apiKey = process.env.RESEND_API_KEY;
      if (!apiKey) {
        console.error("[email] RESEND_API_KEY is not configured.");
        return { delivered: false, transport };
      }
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddress(),
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        console.error(`[email] Resend responded with ${res.status}.`);
        return { delivered: false, transport };
      }
      return { delivered: true, transport };
    }
  } catch (err) {
    // Never log message bodies or credentials.
    console.error(`[email] Delivery via ${transport} failed:`, err instanceof Error ? err.message : "unknown error");
  }
  return { delivered: false, transport };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function emailShell(opts: { heading: string; intro: string; code: string; link: string; linkLabel: string; footer: string }): string {
  const { heading, intro, code, link, linkLabel, footer } = opts;
  return `<!doctype html>
<html><body style="margin:0;padding:32px 16px;background:#050806;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#F2FFF6;">
  <div style="max-width:520px;margin:0 auto;background:#0A100D;border:1px solid rgba(140,255,176,0.18);border-radius:20px;padding:36px 32px;">
    <div style="font-size:13px;letter-spacing:0.32em;color:#00E676;font-weight:700;">GESTO</div>
    <h1 style="margin:18px 0 10px;font-size:24px;line-height:1.25;color:#F2FFF6;">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#91A99A;">${escapeHtml(intro)}</p>
    <div style="text-align:center;padding:18px 12px;border-radius:14px;background:#101A14;border:1px solid rgba(0,230,118,0.3);font-size:34px;letter-spacing:0.28em;font-weight:700;color:#8CFFB0;">${escapeHtml(code)}</div>
    <p style="margin:26px 0 14px;font-size:14px;color:#91A99A;">Or use this secure link (valid for 30 minutes):</p>
    <a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#00E676;color:#04140B;font-weight:700;text-decoration:none;font-size:14px;">${escapeHtml(linkLabel)}</a>
    <p style="margin:28px 0 0;font-size:12px;line-height:1.6;color:#6F8F7D;">${escapeHtml(footer)}</p>
  </div>
</body></html>`;
}

export function buildVerificationEmail(displayName: string, code: string, token: string): EmailMessage {
  const link = `${appUrl()}/auth/verify-email?token=${encodeURIComponent(token)}`;
  const intro = `Hi ${displayName}, welcome to Gesto. Enter this code to verify your email address, or simply tap the button below.`;
  const footer = "This code expires in 30 minutes and can only be used once. If you didn't create a Gesto account, you can safely ignore this email.";
  return {
    to: "",
    subject: `${code} is your Gesto verification code`,
    text: `Hi ${displayName},\n\nWelcome to Gesto. Your verification code is ${code}\n\nOr open this link: ${link}\n\nThis code expires in 30 minutes and can only be used once. If you didn't create a Gesto account, ignore this email.`,
    html: emailShell({ heading: "Verify your email", intro, code, link, linkLabel: "Verify email", footer }),
  };
}

export function buildPasswordResetEmail(displayName: string, code: string, token: string): EmailMessage {
  const link = `${appUrl()}/auth/reset-password?token=${encodeURIComponent(token)}`;
  const intro = `Hi ${displayName}, we received a request to reset your Gesto password. Enter this code on the reset page, or tap the button below.`;
  const footer = "This code expires in 30 minutes and can only be used once. If you didn't request a password reset, no action is needed — your password stays unchanged.";
  return {
    to: "",
    subject: `${code} is your Gesto password reset code`,
    text: `Hi ${displayName},\n\nYour Gesto password reset code is ${code}\n\nOr open this link: ${link}\n\nThis code expires in 30 minutes and can only be used once. If you didn't request a reset, ignore this email.`,
    html: emailShell({ heading: "Reset your password", intro, code, link, linkLabel: "Reset password", footer }),
  };
}

/** Number of recent messages in the dev outbox for an address (testing helper). */
export function getDevOutbox(to: string, limit = 5): { subject: string; body: string; created_at: number }[] {
  return getDb()
    .prepare("SELECT subject, body, created_at FROM email_outbox WHERE to_email = ? ORDER BY created_at DESC LIMIT ?")
    .all(to, limit) as { subject: string; body: string; created_at: number }[];
}
