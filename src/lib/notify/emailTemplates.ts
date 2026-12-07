/**
 * emailTemplates.ts — Responsive HTML email templates for Panoptes.
 *
 * All templates share a common wrapper (dark header, white body, footer).
 * Plain-text fallbacks are built alongside each HTML template so that email
 * clients that don't render HTML still get a readable message.
 *
 * Usage:
 *   import { invitationEmail } from "@/lib/notify/emailTemplates";
 *   await sendNotificationEmail(invitationEmail({ ... }));
 */

import type { NotifyEmail } from "./email";
import { DEFAULT_APP_URL, publicAppUrl } from "@/lib/appUrl";

// ---------------------------------------------------------------------------
// Shared constants
// ---------------------------------------------------------------------------

const BRAND_COLOR = "#2DD4BF";
const BRAND_DARK = "#0B1120";
const BRAND_SURFACE = "#131B2E";
const TEXT_MUTED = "#8B98B8";

// Outbound email links must NEVER point at localhost — real recipients get
// the canonical public origin (see lib/appUrl.ts).
const appUrl = () => publicAppUrl() ?? DEFAULT_APP_URL;

// ---------------------------------------------------------------------------
// Shared HTML wrapper
// ---------------------------------------------------------------------------

function htmlWrapper(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;">
          <!-- Header -->
          <tr>
            <td style="background:${BRAND_DARK};border-radius:12px 12px 0 0;padding:24px 32px;">
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="background:${BRAND_SURFACE};border-radius:10px;width:36px;height:36px;text-align:center;vertical-align:middle;">
                    <span style="font-size:18px;line-height:36px;">&#9729;</span>
                  </td>
                  <td style="padding-left:12px;">
                    <span style="color:#E8ECF4;font-size:17px;font-weight:600;letter-spacing:-0.3px;">Panoptes</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="background:#ffffff;padding:32px;border-radius:0 0 12px 12px;border:1px solid #E5E7EB;border-top:none;">
              ${bodyHtml}
              <!-- Footer -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:32px;padding-top:24px;border-top:1px solid #E5E7EB;">
                <tr>
                  <td style="color:${TEXT_MUTED};font-size:12px;line-height:1.6;">
                    This email was sent by Panoptes, your multi-cloud management console.<br/>
                    If you did not expect this email, you can safely ignore it.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// CTA button helper
// ---------------------------------------------------------------------------

function ctaButton(href: string, label: string): string {
  return `<table cellpadding="0" cellspacing="0" style="margin:24px 0;">
    <tr>
      <td style="border-radius:8px;background:${BRAND_COLOR};">
        <a href="${href}" target="_blank"
           style="display:inline-block;padding:12px 28px;color:#0B1120;font-size:14px;font-weight:600;text-decoration:none;border-radius:8px;">
          ${label}
        </a>
      </td>
    </tr>
  </table>`;
}

// ---------------------------------------------------------------------------
// 1. Invitation email
// ---------------------------------------------------------------------------

export interface InvitationEmailParams {
  to: string;
  inviterName: string;
  orgName: string;
  role: string;
  inviteToken: string;
}

export function invitationEmail(p: InvitationEmailParams): NotifyEmail {
  const joinUrl = `${appUrl()}/register?invite=${p.inviteToken}`;
  const roleLabel = p.role.charAt(0).toUpperCase() + p.role.slice(1);

  const html = htmlWrapper(
    `You've been invited to join ${p.orgName} on Panoptes`,
    `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#111827;letter-spacing:-0.3px;">
      You're invited to join <span style="color:${BRAND_COLOR};">${p.orgName}</span>
    </h1>
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      <strong>${p.inviterName}</strong> has invited you to join their organization on Panoptes
      as a <strong>${roleLabel}</strong>.
    </p>
    <p style="margin:0 0 4px;font-size:14px;color:#6B7280;">
      Panoptes is a unified multi-cloud console for AWS, GCP, Azure, DigitalOcean, Hetzner and Linode — giving your team
      a single view of cloud costs, resources, security and compliance.
    </p>
    ${ctaButton(joinUrl, "Accept invitation")}
    <p style="margin:16px 0 0;font-size:12px;color:#9CA3AF;">
      Or copy this link into your browser:<br/>
      <a href="${joinUrl}" style="color:${BRAND_COLOR};word-break:break-all;">${joinUrl}</a>
    </p>
    <p style="margin:16px 0 0;font-size:12px;color:#9CA3AF;">
      This invitation expires in 7 days.
    </p>
    `
  );

  const text = [
    `You've been invited to join ${p.orgName} on Panoptes`,
    "",
    `${p.inviterName} has invited you to join their organization as a ${roleLabel}.`,
    "",
    `Accept your invitation here (expires in 7 days):`,
    joinUrl,
    "",
    "If you did not expect this invitation, you can ignore this email.",
    "",
    "— The Panoptes Team",
  ].join("\n");

  return {
    to: p.to,
    subject: `${p.inviterName} invited you to join ${p.orgName} on Panoptes`,
    html,
    text,
  };
}

// ---------------------------------------------------------------------------
// 2. Welcome email (on registration)
// ---------------------------------------------------------------------------

export interface WelcomeEmailParams {
  to: string;
  name: string;
  orgName: string;
}

export function welcomeEmail(p: WelcomeEmailParams): NotifyEmail {
  const dashUrl = `${appUrl()}/`;
  const docsUrl = `${appUrl()}/docs`;

  const html = htmlWrapper(
    "Welcome to Panoptes",
    `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#111827;letter-spacing:-0.3px;">
      Welcome to Panoptes, ${p.name}! 👋
    </h1>
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      Your organization <strong>${p.orgName}</strong> is ready. You can now connect your
      cloud accounts and start monitoring costs, resources, security and drift — all in one place.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;background:#F9FAFB;border-radius:8px;border:1px solid #E5E7EB;">
      <tr>
        <td style="padding:20px;">
          <p style="margin:0 0 12px;font-size:14px;font-weight:600;color:#111827;">Get started in 3 steps:</p>
          <table cellpadding="0" cellspacing="0" width="100%">
            ${["Connect your AWS, GCP, Azure, DigitalOcean, Hetzner or Linode account","Run your first resource sync","Explore costs, optimization and security findings"].map((step, i) => `
            <tr>
              <td style="width:28px;vertical-align:top;padding-top:1px;">
                <span style="display:inline-block;width:22px;height:22px;border-radius:50%;background:${BRAND_COLOR};color:#0B1120;font-size:12px;font-weight:700;text-align:center;line-height:22px;">${i + 1}</span>
              </td>
              <td style="padding-left:10px;padding-bottom:10px;font-size:14px;color:#374151;line-height:1.5;">${step}</td>
            </tr>`).join("")}
          </table>
        </td>
      </tr>
    </table>
    ${ctaButton(dashUrl, "Go to Dashboard")}
    <p style="margin:0;font-size:13px;color:#9CA3AF;">
      Need help? Read the <a href="${docsUrl}" style="color:${BRAND_COLOR};">documentation</a> or reply to this email.
    </p>
    `
  );

  const text = [
    `Welcome to Panoptes, ${p.name}!`,
    "",
    `Your organization "${p.orgName}" is ready.`,
    "",
    "Get started:",
    "1. Connect your AWS, GCP, Azure, DigitalOcean, Hetzner or Linode account",
    "2. Run your first resource sync",
    "3. Explore costs, optimization and security findings",
    "",
    `Open your dashboard: ${dashUrl}`,
    "",
    "— The Panoptes Team",
  ].join("\n");

  return {
    to: p.to,
    subject: `Welcome to Panoptes, ${p.name}!`,
    html,
    text,
  };
}

// ---------------------------------------------------------------------------
// 3. Password reset email
// ---------------------------------------------------------------------------

export interface PasswordResetEmailParams {
  to: string;
  name: string;
  resetToken: string;
  email: string;
}

export function passwordResetEmail(p: PasswordResetEmailParams): NotifyEmail {
  const resetUrl = `${appUrl()}/reset-password?token=${p.resetToken}&email=${encodeURIComponent(p.email)}`;

  const html = htmlWrapper(
    "Reset your Panoptes password",
    `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#111827;letter-spacing:-0.3px;">
      Reset your password
    </h1>
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${p.name}, we received a request to reset the password for your Panoptes account
      (<strong>${p.email}</strong>).
    </p>
    <p style="margin:0 0 4px;font-size:14px;color:#6B7280;">
      Click the button below to choose a new password. This link expires in <strong>1 hour</strong>.
    </p>
    ${ctaButton(resetUrl, "Reset password")}
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;background:#FEF3C7;border-radius:8px;border:1px solid #FDE68A;">
      <tr>
        <td style="padding:14px 16px;font-size:13px;color:#92400E;">
          ⚠️ If you did not request a password reset, you can safely ignore this email.
          Your password will not change.
        </td>
      </tr>
    </table>
    <p style="margin:0;font-size:12px;color:#9CA3AF;">
      Or copy this link:<br/>
      <a href="${resetUrl}" style="color:${BRAND_COLOR};word-break:break-all;">${resetUrl}</a>
    </p>
    `
  );

  const text = [
    `Reset your Panoptes password`,
    "",
    `Hi ${p.name},`,
    "",
    "We received a request to reset your password. Click the link below (expires in 1 hour):",
    resetUrl,
    "",
    "If you did not request this, ignore this email — your password will not change.",
    "",
    "— The Panoptes Team",
  ].join("\n");

  return {
    to: p.to,
    subject: "Reset your Panoptes password",
    html,
    text,
  };
}

// ---------------------------------------------------------------------------
// 4. Budget alert triggered email
// ---------------------------------------------------------------------------

export interface AlertTriggeredEmailParams {
  to: string;
  userName: string;
  provider: string | null;
  thresholdAmount: number;
  currentSpend: number;
  month: string; // e.g. "September 2026"
}

export function alertTriggeredEmail(p: AlertTriggeredEmailParams): NotifyEmail {
  const alertsUrl = `${appUrl()}/alerts`;
  const billingUrl = `${appUrl()}/billing`;
  const providerLabel = p.provider
    ? p.provider.toUpperCase()
    : "All providers";
  const formatUsd = (n: number) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

  const html = htmlWrapper(
    "Budget alert triggered — Panoptes",
    `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;background:#FEF2F2;border-radius:8px;border:1px solid #FECACA;">
      <tr>
        <td style="padding:14px 16px;">
          <span style="font-size:13px;font-weight:600;color:#DC2626;">🔔 Budget threshold exceeded</span>
        </td>
      </tr>
    </table>
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#111827;letter-spacing:-0.3px;">
      Spend alert triggered
    </h1>
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${p.userName}, a budget alert you set has been triggered for <strong>${providerLabel}</strong>.
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;background:#F9FAFB;border-radius:8px;border:1px solid #E5E7EB;">
      <tr>
        <td style="padding:20px;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="font-size:13px;color:#6B7280;padding-bottom:6px;">Period</td>
              <td style="font-size:13px;color:#6B7280;padding-bottom:6px;text-align:right;">${p.month}</td>
            </tr>
            <tr>
              <td style="font-size:13px;color:#6B7280;padding-bottom:6px;">Provider</td>
              <td style="font-size:13px;color:#374151;font-weight:600;padding-bottom:6px;text-align:right;">${providerLabel}</td>
            </tr>
            <tr>
              <td style="font-size:13px;color:#6B7280;padding-bottom:6px;">Your threshold</td>
              <td style="font-size:13px;color:#374151;padding-bottom:6px;text-align:right;">${formatUsd(p.thresholdAmount)}</td>
            </tr>
            <tr>
              <td style="font-size:15px;font-weight:700;color:#111827;">Current spend</td>
              <td style="font-size:15px;font-weight:700;color:#DC2626;text-align:right;">${formatUsd(p.currentSpend)}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
    ${ctaButton(billingUrl, "View billing details")}
    <p style="margin:0;font-size:13px;color:#9CA3AF;">
      Manage your alert rules in <a href="${alertsUrl}" style="color:${BRAND_COLOR};">Alerts</a>.
    </p>
    `
  );

  const text = [
    `Budget alert triggered — ${providerLabel}`,
    "",
    `Hi ${p.userName},`,
    "",
    `Your spending threshold of ${formatUsd(p.thresholdAmount)} for ${providerLabel} has been exceeded.`,
    `Current spend this month (${p.month}): ${formatUsd(p.currentSpend)}`,
    "",
    `View billing details: ${billingUrl}`,
    `Manage alerts: ${alertsUrl}`,
    "",
    "— The Panoptes Team",
  ].join("\n");

  return {
    to: p.to,
    subject: `⚠️ Budget alert: ${providerLabel} spend exceeded ${formatUsd(p.thresholdAmount)}`,
    html,
    text,
  };
}

// ---------------------------------------------------------------------------
// Billing emails — trial lifecycle + payment problems
// ---------------------------------------------------------------------------

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface TrialEndingEmailParams {
  to: string;
  name: string;
  orgName: string;
  daysLeft: number;
}

export function trialEndingEmail(p: TrialEndingEmailParams): NotifyEmail {
  const url = `${appUrl()}/plans`;
  const days = `${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"}`;
  const html = htmlWrapper(
    "Your Panoptes Pro trial is ending soon",
    `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#111827;">Your Pro trial ends in ${days}</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${esc(p.name)}, the free Pro trial for <strong>${esc(p.orgName)}</strong> ends in ${days}.
      Subscribe now to keep AI Copilot, Kubernetes, IaC drift, savings recommendations and
      unlimited cloud accounts. If you do nothing, your organization moves to the Free plan —
      nothing is deleted, but Pro features and limits stop applying.
    </p>
    ${ctaButton(url, "Keep Pro")}
    `
  );
  const text = [
    `Hi ${p.name},`,
    "",
    `The free Pro trial for ${p.orgName} ends in ${days}.`,
    "Subscribe to keep AI Copilot, Kubernetes, IaC drift, savings recommendations and unlimited accounts.",
    "If you do nothing, your organization moves to the Free plan. Nothing is deleted.",
    "",
    `Keep Pro: ${url}`,
    "",
    "— The Panoptes Team",
  ].join("\n");
  return { to: p.to, subject: `Your Panoptes Pro trial ends in ${days}`, html, text };
}

export interface TrialEndedEmailParams {
  to: string;
  name: string;
  orgName: string;
}

export function trialEndedEmail(p: TrialEndedEmailParams): NotifyEmail {
  const url = `${appUrl()}/plans`;
  const html = htmlWrapper(
    "Your Panoptes Pro trial has ended",
    `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#111827;">Your Pro trial has ended</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${esc(p.name)}, <strong>${esc(p.orgName)}</strong> is now on the Free plan. Your data is safe —
      you can upgrade at any time to turn Pro features back on.
    </p>
    ${ctaButton(url, "Upgrade to Pro")}
    `
  );
  const text = [
    `Hi ${p.name},`,
    "",
    `${p.orgName} is now on the Free plan. Your data is safe.`,
    `Upgrade any time: ${url}`,
    "",
    "— The Panoptes Team",
  ].join("\n");
  return { to: p.to, subject: "Your Panoptes Pro trial has ended", html, text };
}

export interface PaymentFailedEmailParams {
  to: string;
  name: string;
  orgName: string;
}

export function paymentFailedEmail(p: PaymentFailedEmailParams): NotifyEmail {
  const url = `${appUrl()}/settings`;
  const html = htmlWrapper(
    "We couldn't process your Panoptes payment",
    `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#111827;">Payment failed</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${esc(p.name)}, we couldn't charge the card on file for <strong>${esc(p.orgName)}</strong>.
      Update your payment method to keep Pro active — Stripe will retry automatically, but until the
      payment succeeds your organization is limited to Free plan features.
    </p>
    ${ctaButton(url, "Update payment method")}
    `
  );
  const text = [
    `Hi ${p.name},`,
    "",
    `We couldn't charge the card on file for ${p.orgName}.`,
    "Update your payment method to keep Pro active. Until payment succeeds, Free plan limits apply.",
    "",
    `Update payment method: ${url}`,
    "",
    "— The Panoptes Team",
  ].join("\n");
  return { to: p.to, subject: "Action needed: Panoptes payment failed", html, text };
}

export interface SubscriptionStartedEmailParams {
  to: string;
  name: string;
  orgName: string;
}

export function subscriptionStartedEmail(p: SubscriptionStartedEmailParams): NotifyEmail {
  const url = `${appUrl()}/`;
  const html = htmlWrapper(
    "Welcome to Panoptes Pro",
    `
    <h1 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#111827;">You're on Pro 🎉</h1>
    <p style="margin:0 0 16px;font-size:15px;color:#374151;line-height:1.6;">
      Hi ${esc(p.name)}, thanks for subscribing. <strong>${esc(p.orgName)}</strong> now has Pro:
      unlimited cloud accounts and resources, AI Copilot, Kubernetes, IaC drift, savings
      recommendations and up to 25 team members. Manage your plan and invoices any time from Settings.
    </p>
    ${ctaButton(url, "Open dashboard")}
    `
  );
  const text = [
    `Hi ${p.name},`,
    "",
    `Thanks for subscribing — ${p.orgName} is now on Pro.`,
    "Manage your plan and invoices from Settings.",
    "",
    `Open dashboard: ${url}`,
    "",
    "— The Panoptes Team",
  ].join("\n");
  return { to: p.to, subject: "Welcome to Panoptes Pro", html, text };
}
