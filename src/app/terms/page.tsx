import * as React from "react";
import PublicShell from "@/components/layout/PublicShell";
import { BookOpen } from "lucide-react";

export const metadata = {
  title: "Terms of Service | Panoptes",
  description: "Terms and conditions for using Panoptes.",
};

export default function TermsOfServicePage() {
  return (
    <PublicShell width="narrow">

      {/* Content */}
      <div>
        <div className="mb-12 flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-muted border border-border">
            <BookOpen className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-foreground tracking-tight">Terms of Service</h1>
            <p className="mt-1 text-muted-foreground">Effective Date: {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
          </div>
        </div>

        <div className="prose dark:prose-invert prose-headings:text-foreground prose-p:text-muted-foreground prose-a:text-primary max-w-none prose-li:text-muted-foreground">
          <p className="text-lg">
            Welcome to Panoptes. By accessing or using our platform, you agree to be bound by these Terms of Service. 
            Please read them carefully before creating an organization workspace.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">1. Acceptance of Terms</h2>
          <p>
            By registering for an account, you represent that you are authorized to bind your organization to these terms. 
            If you do not agree to these terms, you may not use Panoptes.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">2. Use of Service</h2>
          <ul className="space-y-2 list-disc pl-5">
            <li><strong>Authorized Access:</strong> You agree to provide only authorized read-only or limited-action IAM roles to Panoptes.</li>
            <li><strong>Prohibited Uses:</strong> You may not use Panoptes to monitor infrastructure you do not own, reverse-engineer our platform, or attempt to bypass billing entitlements.</li>
            <li><strong>AI Copilot:</strong> Our AI features are provided &quot;as-is&quot;. While we strive for accuracy, Panoptes is not liable for infrastructure decisions made solely based on AI-generated suggestions.</li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">3. Subscriptions and Billing</h2>
          <p>
            Panoptes offers Free, Pro, and Enterprise plans. Every new workspace starts with a 14-day Pro trial — no credit card required.
            Pro is billed monthly in advance; annual billing is not currently available.
          </p>
          <p>
            All fees are non-refundable unless otherwise required by law. If a payment fails, Pro features are paused and the workspace falls back to the Free tier until payment is resolved.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">4. Warranties and Limitation of Liability</h2>
          <p>
            Panoptes provides its services on an &quot;AS IS&quot; and &quot;AS AVAILABLE&quot; basis. We do not warrant that the service will be uninterrupted, error-free, or completely secure.
          </p>
          <p>
            IN NO EVENT SHALL PANOPTES BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES, INCLUDING LOSS OF PROFITS, DATA, OR USE, INCURRED BY YOU OR ANY THIRD PARTY ARISING FROM YOUR USE OF THE SERVICE.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">5. Termination</h2>
          <p>
            Disconnecting a cloud account removes selected active records through its handler and does not guarantee complete backup or external-processor erasure.
            Contact us for personal-account deletion fulfilment. The older endpoint&apos;s 30-day message is not backed by a complete purge worker. The separate owner-only organization-deletion API performs a destructive cascade; it does not establish complete backup erasure.
            Panoptes reserves the right to suspend or terminate accounts that violate these Terms.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">6. Changes to Terms</h2>
          <p>
            We may update these terms occasionally. We will notify you of material changes via email or an in-app banner. Continued use of the service after such changes constitutes your acceptance of the new terms.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-border pb-2">7. Contact Information</h2>
          <p>
            For legal inquiries, please contact <a href="mailto:panoptes.cloud@gmail.com">panoptes.cloud@gmail.com</a>.
          </p>
        </div>
      </div>
    </PublicShell>
  );
}
