'use client';

import { useRouter } from 'next/navigation';

export default function PrivacyPage() {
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
              <h1 className="text-[16px] font-semibold text-[#1A1A1A]">Privacy Policy</h1>
              <p className="text-[13px] text-[#6B7280]">Last updated: January 2025</p>
            </div>
          </div>
        </div>
      </header>

      {/* Content */}
      <div className="max-w-[680px] mx-auto px-[26px] py-[42px]">
        <div className="prose prose-gray max-w-none">
          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Overview</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              NiceRec (&quot;we&quot;, &quot;our&quot;, or &quot;us&quot;) is committed to protecting your privacy. This Privacy Policy explains how we collect, use, and safeguard your information when you use our service.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Information We Collect</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed mb-[12px]">
              We collect the following types of information:
            </p>
            <ul className="list-disc list-inside text-[15px] text-[#6B7280] space-y-[8px]">
              <li><strong>Account Information:</strong> Email address and authentication data when you create an account</li>
              <li><strong>Usage Data:</strong> YouTube URLs you submit for processing and extracted location lists</li>
              <li><strong>Payment Information:</strong> Processed securely through Stripe; we do not store card details</li>
              <li><strong>Device Information:</strong> Browser type, device type, and general usage analytics</li>
            </ul>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">How We Use Your Information</h2>
            <ul className="list-disc list-inside text-[15px] text-[#6B7280] space-y-[8px]">
              <li>To provide and maintain our service</li>
              <li>To process your video extraction requests</li>
              <li>To save your location lists and preferences</li>
              <li>To process payments and manage subscriptions</li>
              <li>To communicate with you about your account or service updates</li>
              <li>To improve our service and develop new features</li>
            </ul>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Data Storage and Security</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              Your data is stored securely using industry-standard practices. We use Firebase for authentication and data storage, and Stripe for payment processing. Both services maintain strong security measures and compliance certifications.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Third-Party Services</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed mb-[12px]">
              We use the following third-party services:
            </p>
            <ul className="list-disc list-inside text-[15px] text-[#6B7280] space-y-[8px]">
              <li><strong>Firebase:</strong> Authentication and database services</li>
              <li><strong>Stripe:</strong> Payment processing</li>
              <li><strong>Google Maps:</strong> Location mapping and geocoding</li>
              <li><strong>Vercel:</strong> Website hosting</li>
            </ul>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Your Rights</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              You have the right to access, update, or delete your personal information. You can delete your account at any time, which will remove your saved lists and account data. Contact us if you need assistance with any data requests.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Cookies</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              We use essential cookies to maintain your session and remember your preferences. We do not use tracking cookies for advertising purposes.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Children&apos;s Privacy</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              Our service is not directed to children under 13. We do not knowingly collect personal information from children under 13. If you believe we have collected such information, please contact us.
            </p>
          </section>

          <section className="mb-[32px]">
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Changes to This Policy</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              We may update this Privacy Policy from time to time. We will notify you of any significant changes by posting the new policy on this page with an updated revision date.
            </p>
          </section>

          <section>
            <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[12px]">Contact Us</h2>
            <p className="text-[15px] text-[#6B7280] leading-relaxed">
              If you have any questions about this Privacy Policy, please contact us at support@nicerec.app.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
