import * as React from "react";
import PublicShell from "@/components/layout/PublicShell";
import { Shield } from "lucide-react";

export const metadata = {
  title: "Privacy Policy | Panoptes",
  description: "Learn how Panoptes collects, uses, and secures your data.",
};

export default function PrivacyPolicyPage() {
  return (
    <PublicShell width="narrow">

      {/* Content */}
      <div>
        <div className="mb-12 flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-muted border border-border">
            <Shield className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-foreground tracking-tight">Privacy Policy</h1>
            <p className="mt-1 text-muted-foreground">Last updated: {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
          </div>
        </div>

        <div className="prose dark:prose-invert prose-headings:text-foreground prose-p:text-muted-foreground prose-a:text-primary max-w-none prose-li:text-muted-foreground">
          <p className="text-lg">
            At Panoptes, your privacy and the security of your cloud infrastructure are our highest priorities. 
            This Privacy Policy explains how we collect, use, and protect your information when you use our multi-cloud management platform.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">1. Data We Collect</h2>
          <ul className="space-y-2 list-disc pl-5">
            <li><strong>Account Information:</strong> Name, email address, and organization details when you register.</li>
            <li><strong>Cloud Metadata:</strong> Read-only metadata regarding your cloud resources on AWS, GCP, Azure, DigitalOcean, Hetzner and Linode (e.g., resource IDs, statuses, IP addresses, tags) to generate your dashboard.</li>
            <li><strong>Billing Metrics:</strong> Cost and usage data fetched from your cloud provider to provide FinOps recommendations.</li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">2. How We Protect Your IAM Credentials</h2>
          <div className="rounded-lg border border-border bg-muted p-5 my-6">
            <h3 className="text-primary font-semibold mt-0 mb-2">Cloud credential storage</h3>
            <p className="mb-0 text-sm">
              We never store your cloud credentials (AWS Access Keys, GCP Service Accounts, Azure Secrets) in plain text. 
              <strong> Cloud credentials, saved kubeconfigs and uploaded state are encrypted with AES-256-GCM before database storage.</strong>{" "}
              They reach the Panoptes backend and are decrypted for provider operations. Cloud-account responses exclude the stored credential value. This does not establish identical encryption for every integration secret or timed memory erasure.
            </p>
          </div>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">3. How We Use Your Information</h2>
          <p>We use your information exclusively to:</p>
          <ul className="space-y-2 list-disc pl-5">
            <li>Provide and maintain the Panoptes platform.</li>
            <li>Generate cost optimization insights and security drift alerts.</li>
            <li>Respond to AI questions by sending the question and selected stored workspace context to Groq. Credential fields and raw provider payloads are excluded, but labels and selected identifiers can be included. Do not put secrets in questions or labels.</li>
            <li>Send critical system notifications (e.g., budget alerts, security warnings).</li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">4. Data Sharing and Disclosure</h2>
          <p>
            Platform operation can involve configured hosting/database/email providers, Groq for AI inference and Slack/webhook receivers you configure. A shared report URL grants access to its report to anyone holding that active URL. Contact us for deployment-specific processor, residency and retention details; a generic confidentiality agreement for every service is not established here.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">5. Your Rights</h2>
          <p>
            Contact us for account-data access, export or deletion fulfilment. A complete personal-account purge worker and backup-erasure lifecycle are not implemented, so the older API&apos;s 30-day message must not be treated as a guaranteed deletion schedule. The newer owner-only organization-deletion API is a separate destructive cascade workflow; it does not establish deletion from every backup or external processor.
          </p>
          <p>
            Disconnecting a cloud account removes selected active connection records and related data through its handler. It is not a guarantee of immediate erasure from every related collection, backup, audit record or external receiver.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">6. Contact Us</h2>
          <p>
            If you have any questions about this Privacy Policy or our security practices, please contact our security team at <a href="mailto:panoptes.cloud@gmail.com">panoptes.cloud@gmail.com</a>.
          </p>
        </div>
      </div>
    </PublicShell>
  );
}
