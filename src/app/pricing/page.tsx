'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { getUserCredits, isUnlimited } from '@/lib/credits-service';

const FREE_EXTRACTIONS_KEY = 'nicerec-free-extractions';

function PricingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const [loading, setLoading] = useState<string | null>(null);
  const [credits, setCredits] = useState<number>(2);
  const [showSuccess, setShowSuccess] = useState(false);

  useEffect(() => {
    // Check for success parameter
    if (searchParams.get('success') === 'true') {
      setShowSuccess(true);
      const newCredits = searchParams.get('credits');
      if (newCredits) {
        // Update local storage with new credits
        const creditsNum = parseInt(newCredits);
        if (creditsNum === -1) {
          localStorage.setItem(FREE_EXTRACTIONS_KEY, '-1');
        } else {
          const current = parseInt(localStorage.getItem(FREE_EXTRACTIONS_KEY) || '0');
          localStorage.setItem(FREE_EXTRACTIONS_KEY, (current + creditsNum).toString());
        }
      }
    }

    // Load credits
    loadCredits();
  }, [searchParams, user]);

  const loadCredits = async () => {
    if (user) {
      const userCredits = await getUserCredits(user.uid, user.email || undefined);
      setCredits(userCredits.credits);
      localStorage.setItem(FREE_EXTRACTIONS_KEY, userCredits.credits.toString());
    } else {
      const stored = localStorage.getItem(FREE_EXTRACTIONS_KEY);
      if (stored !== null) {
        setCredits(parseInt(stored, 10));
      }
    }
  };

  const handlePurchase = async (productKey: string) => {
    if (!user) {
      router.push('/login?redirect=/pricing&mode=signup');
      return;
    }

    setLoading(productKey);
    try {
      const response = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productKey,
          userId: user.uid,
          email: user.email,
        }),
      });

      const data = await response.json();

      if (data.url) {
        window.location.href = data.url;
      } else {
        console.error('Checkout failed:', data.error);
        alert('Failed to create checkout session. Please try again.');
      }
    } catch (error) {
      console.error('Checkout error:', error);
      alert('Failed to start checkout. Please check your connection.');
    } finally {
      setLoading(null);
    }
  };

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
              <span className="text-[21px]">🗺️</span>
            </button>
            <div>
              <h1 className="text-[16px] font-semibold text-[#1A1A1A]">Pricing</h1>
              <p className="text-[13px] text-[#6B7280]">
                {isUnlimited(credits) ? 'Unlimited Plan' : `${credits} credits remaining`}
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* Success Message */}
      {showSuccess && (
        <div className="max-w-[680px] mx-auto px-[26px] pt-[26px]">
          <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl p-[16px] flex items-center gap-[10px]">
            <svg className="w-[20px] h-[20px] text-[#059669]" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            <p className="text-[14px] text-[#059669] font-medium">
              Payment successful! Your credits have been added.
            </p>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="max-w-[680px] mx-auto px-[26px] py-[42px]">
        <div className="text-center mb-[42px]">
          <h2 className="text-[28px] font-semibold text-[#1A1A1A] mb-[10px]">
            Get More Credits
          </h2>
          <p className="text-[15px] text-[#6B7280]">
            Choose a plan that works for you
          </p>
        </div>

        {/* Sign in prompt for anonymous users */}
        {!user && (
          <div className="mb-[26px] bg-[#FEF3C7] border border-[#FCD34D] rounded-xl p-[16px]">
            <p className="text-[14px] text-[#92400E] text-center">
              You need an account to purchase credits.{' '}
              <button
                onClick={() => router.push('/login?redirect=/pricing&mode=signup')}
                className="font-semibold underline"
              >
                Sign up here
              </button>
            </p>
          </div>
        )}

        {/* Pricing Cards */}
        <div className="space-y-[16px]">
          {/* 5 Credits */}
          <div className="bg-[#FAF9F6] rounded-xl p-[26px] border border-[#E8E8E8]">
            <div className="flex items-center justify-between mb-[16px]">
              <div>
                <h3 className="text-[18px] font-semibold text-[#1A1A1A]">5 Credits</h3>
                <p className="text-[13px] text-[#6B7280]">One-time purchase</p>
              </div>
              <div className="text-right">
                <p className="text-[24px] font-bold text-[#1A1A1A]">$1.99</p>
              </div>
            </div>
            <button
              onClick={() => handlePurchase('credits_5')}
              disabled={loading === 'credits_5'}
              className="
                w-full py-[14px]
                bg-white text-[#1A1A1A]
                text-[14px] font-medium
                rounded-xl
                border border-[#E8E8E8]
                hover:border-[#1A1A1A]
                transition-all duration-150
                disabled:opacity-50
              "
            >
              {loading === 'credits_5' ? 'Loading...' : !user ? 'Sign Up to Buy' : 'Buy Now'}
            </button>
          </div>

          {/* Unlimited - Best Value */}
          <div className="bg-[#1A1A1A] rounded-xl p-[26px] relative overflow-hidden">
            <div className="absolute top-0 right-0 bg-[#F4C2C2] text-[#1A1A1A] text-[11px] font-semibold px-[12px] py-[4px] rounded-bl-lg">
              BEST VALUE
            </div>
            <div className="flex items-center justify-between mb-[16px]">
              <div>
                <h3 className="text-[18px] font-semibold text-white">Unlimited Monthly</h3>
                <p className="text-[13px] text-[#9CA3AF]">Cancel anytime</p>
              </div>
              <div className="text-right">
                <p className="text-[24px] font-bold text-white">$4.99<span className="text-[14px] font-normal text-[#9CA3AF]">/mo</span></p>
                <p className="text-[12px] text-[#9CA3AF]">Unlimited credits</p>
              </div>
            </div>
            <button
              onClick={() => handlePurchase('unlimited')}
              disabled={loading === 'unlimited' || isUnlimited(credits)}
              className="
                w-full py-[14px]
                bg-white text-[#1A1A1A]
                text-[14px] font-medium
                rounded-xl
                hover:bg-[#FAF9F6]
                transition-all duration-150
                disabled:opacity-50
              "
            >
              {isUnlimited(credits) ? 'Current Plan' : loading === 'unlimited' ? 'Loading...' : !user ? 'Sign Up to Subscribe' : 'Subscribe'}
            </button>
          </div>
        </div>

        {/* Features */}
        <div className="mt-[42px] pt-[26px] border-t border-[#E8E8E8]">
          <h3 className="text-[13px] font-medium text-[#9CA3AF] uppercase tracking-wider mb-[16px]">
            All plans include
          </h3>
          <div className="space-y-[10px]">
            {[
              'Turn any YouTube travel video into a list',
              'Google Maps integration for all locations',
              'Save and sync lists across devices',
              'Conversion history tracking',
            ].map((feature, i) => (
              <div key={i} className="flex items-center gap-[10px]">
                <svg className="w-[16px] h-[16px] text-[#059669]" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                </svg>
                <p className="text-[14px] text-[#6B7280]">{feature}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}

export default function PricingPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen flex items-center justify-center">
        <div className="w-[26px] h-[26px] border-[3px] border-[#1A1A1A] border-t-transparent rounded-full animate-spin" />
      </main>
    }>
      <PricingContent />
    </Suspense>
  );
}
