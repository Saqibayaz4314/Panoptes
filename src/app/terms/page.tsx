import * as React from "react";
import Link from "next/link";
import { Cloud, ArrowLeft, BookOpen } from "lucide-react";

export const metadata = {
  title: "Terms of Service | Panoptes",
  description: "Terms and conditions for using Panoptes.",
};

export default function TermsOfServicePage() {
  return (
    <div className="min-h-screen bg-[#060A14] text-[#E2E8F0] selection:bg-[#A78BFA]/30">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#060A14]/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 hover:opacity-80 transition-opacity">
            <ArrowLeft className="h-4 w-4 text-[#94A3B8]" />
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#A78BFA]/10 ring-1 ring-[#A78BFA]/20">
              <Cloud className="h-3.5 w-3.5 text-[#A78BFA]" strokeWidth={2} />
            </div>
            <span className="text-[14px] font-semibold tracking-tight text-white">Back to Home</span>
          </Link>
        </div>
      </header>

      {/* Content */}
      <main className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <div className="mb-12 flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#A78BFA]/10 ring-1 ring-[#A78BFA]/20">
            <BookOpen className="h-6 w-6 text-[#A78BFA]" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight">Terms of Service</h1>
            <p className="mt-1 text-[#64748B]">Effective Date: {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
          </div>
        </div>

        <div className="prose prose-invert prose-headings:text-white prose-p:text-[#94A3B8] prose-a:text-[#A78BFA] max-w-none prose-li:text-[#94A3B8]">
          <p className="text-lg">
            Welcome to Panoptes. By accessing or using our platform, you agree to be bound by these Terms of Service. 
            Please read them carefully before creating an organization workspace.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">1. Acceptance of Terms</h2>
          <p>
            By registering for an account, you represent that you are authorized to bind your organization to these terms. 
            If you do not agree to these terms, you may not use Panoptes.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">2. Use of Service</h2>
          <ul className="space-y-2 list-disc pl-5">
            <li><strong>Authorized Access:</strong> You agree to provide only authorized read-only or limited-action IAM roles to Panoptes.</li>
            <li><strong>Prohibited Uses:</strong> You may not use Panoptes to monitor infrastructure you do not own, reverse-engineer our platform, or attempt to bypass billing entitlements.</li>
            <li><strong>AI Copilot:</strong> Our AI features are provided "as-is". While we strive for accuracy, Panoptes is not liable for infrastructure decisions made solely based on AI-generated suggestions.</li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">3. Subscriptions and Billing</h2>
          <p>
            Panoptes offers Free, Starter, Growth, and Enterprise tiers. Subscriptions are billed on a recurring monthly or annual basis.
            All fees are non-refundable unless otherwise required by law. If a payment fails, we reserve the right to downgrade your workspace to the Free tier until payment is resolved.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">4. Warranties and Limitation of Liability</h2>
          <p>
            Panoptes provides its services on an "AS IS" and "AS AVAILABLE" basis. We do not warrant that the service will be uninterrupted, error-free, or completely secure.
          </p>
          <p>
            IN NO EVENT SHALL PANOPTES BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES, INCLUDING LOSS OF PROFITS, DATA, OR USE, INCURRED BY YOU OR ANY THIRD PARTY ARISING FROM YOUR USE OF THE SERVICE.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">5. Termination</h2>
          <p>
            You may terminate your account at any time via the Settings page. Upon termination, all cloud credentials and fetched metadata will be securely destroyed. 
            Panoptes reserves the right to suspend or terminate accounts that violate these Terms.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">6. Changes to Terms</h2>
          <p>
            We may update these terms occasionally. We will notify you of material changes via email or an in-app banner. Continued use of the service after such changes constitutes your acceptance of the new terms.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">7. Contact Information</h2>
          <p>
            For legal inquiries, please contact <a href="mailto:panoptes.cloud@gmail.com">panoptes.cloud@gmail.com</a>.
          </p>
        </div>
      </main>
    </div>
  );
}
