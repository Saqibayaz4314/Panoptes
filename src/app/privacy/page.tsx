import * as React from "react";
import Link from "next/link";
import { Cloud, ArrowLeft, Shield } from "lucide-react";

export const metadata = {
  title: "Privacy Policy | Panoptes",
  description: "Learn how Panoptes collects, uses, and secures your data.",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[#060A14] text-[#E2E8F0] selection:bg-[#2DD4BF]/30">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#060A14]/80 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-4xl items-center px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 hover:opacity-80 transition-opacity">
            <ArrowLeft className="h-4 w-4 text-[#94A3B8]" />
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2DD4BF]/10 ring-1 ring-[#2DD4BF]/20">
              <Cloud className="h-3.5 w-3.5 text-[#2DD4BF]" strokeWidth={2} />
            </div>
            <span className="text-[14px] font-semibold tracking-tight text-white">Back to Home</span>
          </Link>
        </div>
      </header>

      {/* Content */}
      <main className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <div className="mb-12 flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#2DD4BF]/10 ring-1 ring-[#2DD4BF]/20">
            <Shield className="h-6 w-6 text-[#2DD4BF]" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight">Privacy Policy</h1>
            <p className="mt-1 text-[#64748B]">Last updated: {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
          </div>
        </div>

        <div className="prose prose-invert prose-headings:text-white prose-p:text-[#94A3B8] prose-a:text-[#2DD4BF] max-w-none prose-li:text-[#94A3B8]">
          <p className="text-lg">
            At Panoptes, your privacy and the security of your cloud infrastructure are our highest priorities. 
            This Privacy Policy explains how we collect, use, and protect your information when you use our multi-cloud management platform.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">1. Data We Collect</h2>
          <ul className="space-y-2 list-disc pl-5">
            <li><strong>Account Information:</strong> Name, email address, and organization details when you register.</li>
            <li><strong>Cloud Metadata:</strong> Read-only metadata regarding your AWS, GCP, and Azure resources (e.g., resource IDs, statuses, IP addresses, tags) to generate your dashboard.</li>
            <li><strong>Billing Metrics:</strong> Cost and usage data fetched from your cloud provider to provide FinOps recommendations.</li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">2. How We Protect Your IAM Credentials</h2>
          <div className="rounded-xl border border-[#2DD4BF]/20 bg-[#2DD4BF]/5 p-5 my-6">
            <h3 className="text-[#2DD4BF] font-semibold mt-0 mb-2">Enterprise-Grade Security for Credentials</h3>
            <p className="mb-0 text-sm">
              We never store your cloud credentials (AWS Access Keys, GCP Service Accounts, Azure Secrets) in plain text. 
              <strong> All credentials are encrypted at rest using AES-256-GCM encryption</strong> in our isolated MongoDB database. 
              The encryption keys are stored securely via environment variables and are completely separate from the database. 
              When our backend makes a request to your cloud, the credentials are decrypted in-memory for milliseconds and immediately cleared. 
              <strong>No credential is ever sent back to your browser or the frontend API.</strong>
            </p>
          </div>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">3. How We Use Your Information</h2>
          <p>We use your information exclusively to:</p>
          <ul className="space-y-2 list-disc pl-5">
            <li>Provide and maintain the Panoptes platform.</li>
            <li>Generate cost optimization insights and security drift alerts.</li>
            <li>Respond to your AI Copilot queries using sanitized context (we never send your raw keys or sensitive data to third-party AI models).</li>
            <li>Send critical system notifications (e.g., budget alerts, security warnings).</li>
          </ul>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">4. Data Sharing and Disclosure</h2>
          <p>
            We do not sell your personal data or cloud metadata. We only share information with trusted third-party services necessary for operating the platform (e.g., MongoDB Atlas for hosting, Vercel for computing, Groq for AI inference), all of which are bound by strict confidentiality agreements.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">5. Your Rights</h2>
          <p>
            You have the right to access, update, or delete your data at any time. When you delete a cloud account from Panoptes, all associated credentials and metadata are permanently erased from our systems within 30 days.
          </p>

          <h2 className="text-xl font-semibold mt-10 mb-4 border-b border-white/10 pb-2">6. Contact Us</h2>
          <p>
            If you have any questions about this Privacy Policy or our security practices, please contact our security team at <a href="mailto:panoptes.cloud@gmail.com">panoptes.cloud@gmail.com</a>.
          </p>
        </div>
      </main>
    </div>
  );
}
