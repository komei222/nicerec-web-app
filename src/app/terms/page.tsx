'use client';

import { useRouter } from 'next/navigation';

export default function TermsPage() {
  const router = useRouter();

  return (
    <main className="min-h-screen bg-white">
      {/* Header */}
      <header className="sticky top-0 bg-white/80 backdrop-blur-md border-b border-[#E8E8E8] z-10">
        <div className="max-w-[680px] mx-auto px-[26px] py-[16px]">
          <div className="flex items-center gap-[16px]">
            <button
              onClick={() => router.push('/')}
              className="w-[42px] h-[42px] rounded-xl bg-[#FAF9F6] border border-[#E8E8E8] flex items-center justify-center hover:border-[#D1D5DB] transition-colors"
            >
              <svg className="w-[20px] h-[20px] text-[#6B7280]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div>
              <h1 className="text-[16px] font-semibold text-[#1A1A1A]">Terms of Service</h1>
              <p className="text-[13px] text-[#6B7280]">Last updated: January 2025</p>
            </div>
          </div>
        </div>
      </header>

      {/* Content */}
      <div className="max-w-[680px] mx-auto px-[26px] py-[42px]">
        <div className="prose prose-gray max-w-none">
          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">1. Acceptance of Terms</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              By accessing and using NiceRec, you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not use our service.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">2. Description of Service</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              NiceRec is a tool that extracts location information from YouTube travel videos and presents them in a mapped list format. We analyze video content to identify places, restaurants, attractions, and other locations mentioned by content creators.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">3. User Accounts</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              You may create an account to save lists and access additional features. You are responsible for maintaining the confidentiality of your account credentials and for all activities that occur under your account.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">4. Payments and Refunds</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              Paid features are billed through Stripe. Subscription plans renew automatically unless cancelled. Refund requests are handled on a case-by-case basis. Contact us if you have any billing concerns.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">5. Acceptable Use</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              You agree not to misuse our service, including attempting to access it through automated means beyond normal usage, interfering with other users, or using extracted data for unlawful purposes.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">6. Intellectual Property</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              The NiceRec service, including its design and functionality, is owned by us. Video content analyzed through our service remains the property of the original creators. We do not claim ownership of any YouTube content.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">7. Disclaimer</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              Location information extracted by NiceRec is provided for informational purposes only. We do not guarantee the accuracy, completeness, or current status of any location data. Always verify information before visiting any location.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">8. Limitation of Liability</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              NiceRec is provided &quot;as is&quot; without warranties of any kind. We shall not be liable for any indirect, incidental, special, or consequential damages arising from your use of the service.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">9. Changes to Terms</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              We reserve the right to modify these terms at any time. Continued use of the service after changes constitutes acceptance of the new terms.
            </p>
          </section>

          <section>
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">10. Contact</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              For questions about these Terms of Service, please contact us at support@nicerec.app.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
