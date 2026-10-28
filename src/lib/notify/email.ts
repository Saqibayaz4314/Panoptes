/**
 * Best-effort email notification helper.
 *
 * Email is strictly OPTIONAL: when SMTP_HOST is unset the helper is a no-op,
 * and every failure is swallowed + logged. A broken SMTP server must never
 * take down a sync or an alert evaluation.
 */

import nodemailer from "nodemailer";

export interface NotifyEmail {
  to: string;
  subject: string;
  /** Plain-text fallback (always required). */
  text: string;
  /** Optional HTML body. When provided it is sent as the HTML part of a
   *  multipart/alternative message so clients that can't render HTML still
   *  get the plain-text version. */
  html?: string;
  /** Optional attachments (nodemailer shape) — used for report PDFs. */
  attachments?: Array<{ filename: string; content: Buffer }>;
}

/** True when SMTP delivery is configured (SMTP_HOST present). */
export function emailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST);
}

let cachedTransporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter | null {
  if (!process.env.SMTP_HOST) return null;
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: Number(process.env.SMTP_PORT ?? 587) === 465,
      auth:
        process.env.SMTP_USER && process.env.SMTP_PASS
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
    });
  }
  return cachedTransporter;
}

/**
 * Send a notification email if SMTP is configured. Never throws — delivery
 * problems are logged and ignored. Returns true only when the send call
 * succeeded (false when unconfigured or on failure).
 */
export async function sendNotificationEmail(
  email: NotifyEmail
): Promise<boolean> {
  try {
    const transporter = getTransporter();
    if (!transporter) return false;

    await transporter.sendMail({
      from: process.env.SMTP_FROM || "Panoptes <panoptes.cloud@gmail.com>",
      to: email.to,
      subject: email.subject,
      text: email.text,
      ...(email.html ? { html: email.html } : {}),
      ...(email.attachments ? { attachments: email.attachments } : {}),
    });
    return true;
  } catch (err) {
    console.error("[notify] email send failed (ignored):", err);
    return false;
  }
}
