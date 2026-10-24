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
            <li><strong>Cloud Metadata:</strong> Read-only metadata regarding your AWS, GCP, and Azure resources (e.g., resource IDs, statuses, IP addresses, tags) to generate your dashboard.</li>
            <li><strong>Billing Metrics:</strong> Cost and usage data fetched from your cloud provider to provide FinOps recommendations.</li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">2. How We Protect Your IAM Credentials</h2>
          <div className="rounded-lg border border-border bg-muted p-5 my-6">
            <h3 className="text-primary font-semibold mt-0 mb-2">Enterprise-Grade Security for Credentials</h3>
            <p className="mb-0 text-sm">
              We never store your cloud credentials (AWS Access Keys, GCP Service Accounts, Azure Secrets) in plain text. 
              <strong> All credentials are encrypted at rest using AES-256-GCM encryption</strong> in our isolated MongoDB database. 
              The encryption keys are stored securely via environment variables and are completely separate from the database. 
              When our backend makes a request to your cloud, the credentials are decrypted in-memory for milliseconds and immediately cleared. 
              <strong>No credential is ever sent back to your browser or the frontend API.</strong>
            </p>
          </div>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">3. How We Use Your Information</h2>
          <p>We use your information exclusively to:</p>
          <ul className="space-y-2 list-disc pl-5">
            <li>Provide and maintain the Panoptes platform.</li>
            <li>Generate cost optimization insights and security drift alerts.</li>
            <li>Respond to your AI Copilot queries using sanitized context (we never send your raw keys or sensitive data to third-party AI models).</li>
            <li>Send critical system notifications (e.g., budget alerts, security warnings).</li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">4. Data Sharing and Disclosure</h2>
          <p>
            We do not sell your personal data or cloud metadata. We only share information with trusted third-party services necessary for operating the platform (e.g., MongoDB Atlas for hosting, Vercel for computing, Groq for AI inference), all of which are bound by strict confidentiality agreements.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">5. Your Rights</h2>
          <p>
            You may request access to (export) or deletion of your data by contacting us. Exports are provided as structured JSON; deletion is a soft-delete with a 30-day grace period, after which your data is permanently removed.
          </p>
          <p>
            Disconnecting a cloud account erases its credentials, resources, schedules and cost records <strong>immediately</strong> — no grace period applies to data you remove yourself.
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
