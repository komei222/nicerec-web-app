'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

const FREE_EXTRACTIONS_KEY = 'nicerec-free-extractions';
const DEFAULT_FREE_COUNT = 1;

export default function Home() {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [freeRemaining, setFreeRemaining] = useState(DEFAULT_FREE_COUNT);
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackEmail, setFeedbackEmail] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [showWaitlist, setShowWaitlist] = useState(false);
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistPlatform, setWaitlistPlatform] = useState<'ios' | 'android' | ''>('');
  const [waitlistSubmitted, setWaitlistSubmitted] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [codeSuccess, setCodeSuccess] = useState(false);
  const [isRedeemingCode, setIsRedeemingCode] = useState(false);
  const [hasRedeemedCode, setHasRedeemedCode] = useState(false);
  const router = useRouter();
  const { user, signOut, loading: authLoading } = useAuth();

  // Close user menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (showUserMenu && !(e.target as Element).closest('.user-menu-container')) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [showUserMenu]);

  useEffect(() => {
    // Check credits - for logged-in users, check their subscription
    const checkCredits = async () => {
      // If user is logged in, always check their subscription status from server
      if (user) {
        try {
          const res = await fetch(`/api/check-credits?userId=${user.uid}`);
          const data = await res.json();
          if (data.unlimited || data.credits === -1) {
            setFreeRemaining(-1);
            localStorage.setItem(FREE_EXTRACTIONS_KEY, '-1');
          } else {
            setFreeRemaining(data.credits);
            localStorage.setItem(FREE_EXTRACTIONS_KEY, data.credits.toString());
          }

          // Check for pending referral code to auto-redeem
          const pendingCode = localStorage.getItem('nicerec-pending-code');
          if (pendingCode && !hasRedeemedCode) {
            setReferralCode(pendingCode);
            // Auto-redeem the pending code
            try {
              const redeemRes = await fetch('/api/redeem-code', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  code: pendingCode,
                  userId: user.uid,
                }),
              });
              const redeemData = await redeemRes.json();
              if (redeemRes.ok) {
                setCodeSuccess(true);
                setHasRedeemedCode(true);
                setFreeRemaining(redeemData.credits);
                localStorage.setItem(FREE_EXTRACTIONS_KEY, redeemData.credits.toString());
                localStorage.removeItem('nicerec-pending-code');
                setTimeout(() => {
                  setCodeSuccess(false);
                  setReferralCode('');
                }, 3000);
              } else {
                // Code invalid or already used - clear it
                localStorage.removeItem('nicerec-pending-code');
                if (redeemData.error === 'You have already redeemed a code') {
                  setHasRedeemedCode(true);
                }
              }
            } catch {
              localStorage.removeItem('nicerec-pending-code');
            }
          }
          return;
        } catch {
          // On error, fall through to localStorage check
        }
      }

      // For anonymous users - check server for IP-based credit usage
      try {
        const res = await fetch('/api/check-credits');
        const data = await res.json();
        setFreeRemaining(data.credits);
        localStorage.setItem(FREE_EXTRACTIONS_KEY, data.credits.toString());
      } catch {
        // Fail open - give 1 credit on error
        setFreeRemaining(1);
        localStorage.setItem(FREE_EXTRACTIONS_KEY, '1');
      }
    };

    // Only run when auth state is resolved
    if (!authLoading) {
      checkCredits();
    }
  }, [user, authLoading, hasRedeemedCode]);

  const validateYouTubeUrl = (url: string): boolean => {
    const patterns = [
      /(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\n?#]+)/,
      /youtube\.com\/embed\/([^&\n?#]+)/,
      /youtube\.com\/v\/([^&\n?#]+)/,
    ];
    return patterns.some(pattern => pattern.test(url));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    // Check credits first - redirect before URL validation if no credits
    // -1 means unlimited, otherwise check if depleted
    if (freeRemaining !== -1 && freeRemaining <= 0) {
      // Not logged in: send to signup page
      // Logged in: send to pricing page to get more credits
      router.push(user ? '/pricing' : '/login?mode=signup');
      return;
    }

    if (!url.trim()) {
      setError('Please enter a YouTube URL');
      return;
    }

    if (!validateYouTubeUrl(url)) {
      setError('Please enter a valid YouTube URL');
      return;
    }

    // Clear the credit used flag for new extraction
    sessionStorage.removeItem('nicerec-credit-used');
    // Credit will be deducted on successful completion (results page)
    router.push(`/processing?url=${encodeURIComponent(url)}`);
  };

  const handleFeedbackSubmit = async () => {
    if (!feedbackMessage.trim()) return;

    try {
      const response = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: feedbackMessage,
          email: feedbackEmail || user?.email,
          userId: user?.uid,
          page: 'home',
        }),
      });

      if (response.ok) {
        setFeedbackSent(true);
        setTimeout(() => {
          setShowFeedback(false);
          setFeedbackMessage('');
          setFeedbackEmail('');
          setFeedbackSent(false);
        }, 2000);
      }
    } catch (error) {
      console.error('Failed to save feedback:', error);
    }
  };

  const handleWaitlistSubmit = async () => {
    if (!waitlistEmail.trim() || !waitlistPlatform) return;

    try {
      const response = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: waitlistEmail, platform: waitlistPlatform }),
      });

      if (!response.ok) {
        const data = await response.json();
        console.error('Waitlist error:', data.error);
        return;
      }

      setWaitlistSubmitted(true);
      setTimeout(() => {
        setShowWaitlist(false);
        setWaitlistEmail('');
        setWaitlistPlatform('');
        setWaitlistSubmitted(false);
      }, 2000);
    } catch (error) {
      console.error('Failed to join waitlist:', error);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      setShowUserMenu(false);
      // Reset credits display
      setFreeRemaining(DEFAULT_FREE_COUNT);
      localStorage.removeItem(FREE_EXTRACTIONS_KEY);
    } catch (error) {
      console.error('Sign out error:', error);
    }
  };

  const handleRedeemCode = async () => {
    if (!referralCode.trim()) return;

    // If not logged in, validate code first, then redirect to signup
    if (!user) {
      setIsRedeemingCode(true);
      setCodeError('');
      try {
        const res = await fetch(`/api/redeem-code?code=${encodeURIComponent(referralCode.trim())}`);
        const data = await res.json();
        if (!res.ok || !data.valid) {
          setCodeError(data.error || 'Invalid code');
          setIsRedeemingCode(false);
          return;
        }
        // Code is valid - store and redirect to signup
        localStorage.setItem('nicerec-pending-code', referralCode.trim());
        router.push(`/login?mode=signup&code=${encodeURIComponent(referralCode.trim())}`);
      } catch {
        setCodeError('Failed to validate code. Please try again.');
      } finally {
        setIsRedeemingCode(false);
      }
      return;
    }

    setIsRedeemingCode(true);
    setCodeError('');

    try {
      const response = await fetch('/api/redeem-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: referralCode.trim(),
          userId: user.uid,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setCodeError(data.error || 'Failed to redeem code');
        return;
      }

      // Success!
      setCodeSuccess(true);
      setHasRedeemedCode(true);
      setFreeRemaining(data.credits);
      localStorage.setItem(FREE_EXTRACTIONS_KEY, data.credits.toString());

      // Reset after showing success
      setTimeout(() => {
        setCodeSuccess(false);
        setReferralCode('');
      }, 2000);
    } catch (error) {
      console.error('Redeem code error:', error);
      setCodeError('Failed to redeem code. Please try again.');
    } finally {
      setIsRedeemingCode(false);
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center px-6 py-8">
      {/* Top Navigation */}
      <nav className="w-full max-w-[420px] flex justify-end mb-8">
        {authLoading ? (
          <div className="w-[100px] h-[40px] bg-[#FAF9F6] rounded-xl animate-pulse" />
        ) : user ? (
          <div className="relative user-menu-container">
            <button
              onClick={() => setShowUserMenu(!showUserMenu)}
              className="
                flex items-center gap-[10px] px-[14px] py-[10px]
                bg-[#FAF9F6] rounded-xl border border-[#E8E8E8]
                hover:border-[#D1D5DB] transition-all duration-150
              "
            >
              <div className="relative">
                <div className="w-[28px] h-[28px] rounded-full bg-[#1A1A1A] flex items-center justify-center">
                  <span className="text-[12px] font-medium text-white">
                    {user.email?.charAt(0).toUpperCase() || user.phoneNumber?.slice(-2) || '?'}
                  </span>
                </div>
                <div className="absolute -bottom-[2px] -right-[2px] w-[10px] h-[10px] bg-[#22C55E] rounded-full border-2 border-[#FAF9F6]" />
              </div>
              <div className="flex flex-col items-start">
                <span className="text-[11px] text-[#22C55E] font-medium leading-tight">Signed in</span>
                <span className="text-[12px] text-[#6B7280] max-w-[120px] truncate leading-tight">
                  {user.email || user.phoneNumber || 'Account'}
                </span>
              </div>
              <svg className="w-4 h-4 text-[#9CA3AF]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {/* User Dropdown Menu */}
            {showUserMenu && (
              <div className="absolute right-0 mt-[8px] w-[200px] bg-white rounded-xl border border-[#E8E8E8] shadow-lg z-50 overflow-hidden">
                <button
                  onClick={() => {
                    router.push('/saved');
                    setShowUserMenu(false);
                  }}
                  className="w-full px-[16px] py-[12px] text-left text-[14px] text-[#1A1A1A] hover:bg-[#FAF9F6] transition-colors flex items-center gap-[10px]"
                >
                  <svg className="w-[16px] h-[16px] text-[#6B7280]" viewBox="0 0 20 20" fill="currentColor">
                    <path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z" />
                  </svg>
                  Saved Lists
                </button>
                <button
                  onClick={() => {
                    router.push('/pricing');
                    setShowUserMenu(false);
                  }}
                  className="w-full px-[16px] py-[12px] text-left text-[14px] text-[#1A1A1A] hover:bg-[#FAF9F6] transition-colors flex items-center gap-[10px]"
                >
                  <svg className="w-[16px] h-[16px] text-[#6B7280]" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-14a1 1 0 10-2 0v1a1 1 0 102 0V4zm-1 5a1 1 0 011 1v4a1 1 0 11-2 0v-4a1 1 0 011-1z" clipRule="evenodd" />
                  </svg>
                  Get Credits
                </button>
                <div className="border-t border-[#E8E8E8]" />
                <button
                  onClick={handleSignOut}
                  className="w-full px-[16px] py-[12px] text-left text-[14px] text-[#DC2626] hover:bg-[#FEF2F2] transition-colors flex items-center gap-[10px]"
                >
                  <svg className="w-[16px] h-[16px]" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M3 3a1 1 0 00-1 1v12a1 1 0 001 1h12a1 1 0 001-1V4a1 1 0 00-1-1H3zm10.293 9.293a1 1 0 001.414 1.414l3-3a1 1 0 000-1.414l-3-3a1 1 0 10-1.414 1.414L14.586 9H7a1 1 0 100 2h7.586l-1.293 1.293z" clipRule="evenodd" />
                  </svg>
                  Sign Out
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            onClick={() => router.push('/login')}
            className="
              flex items-center gap-[8px] px-[16px] py-[10px]
              bg-[#1A1A1A] text-white
              text-[13px] font-medium
              rounded-xl
              hover:bg-[#2D2D2D]
              transition-all duration-150
            "
          >
            <svg className="w-[16px] h-[16px]" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd" />
            </svg>
            Sign In
          </button>
        )}
      </nav>

      {/* Waitlist Modal */}
      {showWaitlist && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
          <div className="bg-white rounded-2xl p-[26px] max-w-[400px] w-full">
            {waitlistSubmitted ? (
              <div className="text-center py-[20px]">
                <div className="w-[56px] h-[56px] bg-[#E8F5E9] rounded-full flex items-center justify-center mx-auto mb-[16px]">
                  <svg className="w-[28px] h-[28px] text-[#4CAF50]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <h2 className="text-[18px] font-semibold text-[#1A1A1A] mb-[8px]">
                  You&apos;re on the list!
                </h2>
                <p className="text-[14px] text-[#6B7280]">
                  We&apos;ll let you know when the app is released!
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-[16px]">
                  <h2 className="text-[18px] font-semibold text-[#1A1A1A]">
                    Join the Waitlist
                  </h2>
                  <button
                    onClick={() => setShowWaitlist(false)}
                    className="w-[32px] h-[32px] rounded-lg bg-[#FAF9F6] flex items-center justify-center hover:bg-[#F0EDE8] transition-colors"
                  >
                    <svg className="w-[16px] h-[16px] text-[#6B7280]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                <p className="text-[14px] text-[#6B7280] mb-[16px]">
                  Be the first to know when the NiceRec app launches!
                </p>
                <input
                  type="email"
                  value={waitlistEmail}
                  onChange={(e) => setWaitlistEmail(e.target.value)}
                  placeholder="Your email"
                  className="
                    w-full px-[14px] py-[12px]
                    text-[14px] text-[#1A1A1A]
                    bg-[#FAF9F6] rounded-xl
                    border border-[#E8E8E8]
                    placeholder:text-[#9CA3AF]
                    focus:outline-none focus:border-[#1A1A1A]
                    mb-[12px]
                  "
                />
                <div className="flex gap-[10px] mb-[16px]">
                  <button
                    onClick={() => setWaitlistPlatform('ios')}
                    className={`
                      flex-1 py-[12px] rounded-xl text-[14px] font-medium
                      border-2 transition-all duration-150
                      ${waitlistPlatform === 'ios'
                        ? 'border-[#1A1A1A] bg-[#1A1A1A] text-white'
                        : 'border-[#E8E8E8] bg-[#FAF9F6] text-[#6B7280] hover:border-[#D1D5DB]'
                      }
                    `}
                  >
                    iOS
                  </button>
                  <button
                    onClick={() => setWaitlistPlatform('android')}
                    className={`
                      flex-1 py-[12px] rounded-xl text-[14px] font-medium
                      border-2 transition-all duration-150
                      ${waitlistPlatform === 'android'
                        ? 'border-[#1A1A1A] bg-[#1A1A1A] text-white'
                        : 'border-[#E8E8E8] bg-[#FAF9F6] text-[#6B7280] hover:border-[#D1D5DB]'
                      }
                    `}
                  >
                    Android
                  </button>
                </div>
                <button
                  onClick={handleWaitlistSubmit}
                  disabled={!waitlistEmail.trim() || !waitlistPlatform}
                  className="
                    w-full py-[14px]
                    bg-[#1A1A1A] text-white
                    text-[14px] font-medium
                    rounded-xl
                    hover:bg-[#2D2D2D]
                    disabled:opacity-50 disabled:cursor-not-allowed
                    transition-all duration-150
                  "
                >
                  Join Waitlist
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Feedback Modal */}
      {showFeedback && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-6">
          <div className="bg-white rounded-2xl p-[26px] max-w-[400px] w-full">
            <div className="flex items-center justify-between mb-[16px]">
              <h2 className="text-[18px] font-semibold text-[#1A1A1A]">
                Give Feedback
              </h2>
              <button
                onClick={() => setShowFeedback(false)}
                className="w-[32px] h-[32px] rounded-lg bg-[#FAF9F6] flex items-center justify-center hover:bg-[#F0EDE8] transition-colors"
              >
                <svg className="w-[16px] h-[16px] text-[#6B7280]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            {feedbackSent ? (
              <div className="text-center py-[20px]">
                <div className="w-[48px] h-[48px] bg-[#ECFDF5] rounded-full flex items-center justify-center mx-auto mb-[12px]">
                  <svg className="w-[24px] h-[24px] text-[#059669]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <p className="text-[14px] text-[#6B7280]">Thank you for your feedback!</p>
              </div>
            ) : (
              <>
                <p className="text-[14px] text-[#6B7280] mb-[16px]">
                  We love hearing from you! Share your thoughts, suggestions, or report any issues.
                </p>
                <input
                  type="email"
                  value={feedbackEmail}
                  onChange={(e) => setFeedbackEmail(e.target.value)}
                  placeholder="Email (optional, only if you want a reply)"
                  className="
                    w-full px-[14px] py-[12px] mb-[10px]
                    text-[14px] text-[#1A1A1A]
                    bg-[#FAF9F6] rounded-xl
                    border border-[#E8E8E8]
                    placeholder:text-[#9CA3AF]
                    focus:outline-none focus:border-[#1A1A1A]
                  "
                />
                <textarea
                  value={feedbackMessage}
                  onChange={(e) => setFeedbackMessage(e.target.value)}
                  placeholder="What's on your mind?"
                  className="
                    w-full h-[120px] px-[14px] py-[12px]
                    text-[14px] text-[#1A1A1A]
                    bg-[#FAF9F6] rounded-xl
                    border border-[#E8E8E8]
                    placeholder:text-[#9CA3AF]
                    focus:outline-none focus:border-[#1A1A1A]
                    resize-none
                  "
                />
                <button
                  onClick={handleFeedbackSubmit}
                  disabled={!feedbackMessage.trim()}
                  className="
                    w-full mt-[16px] py-[14px]
                    bg-[#1A1A1A] text-white
                    text-[14px] font-medium
                    rounded-xl
                    hover:bg-[#2D2D2D]
                    disabled:opacity-50 disabled:cursor-not-allowed
                    transition-all duration-150
                  "
                >
                  Send Feedback
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Content Container - Golden ratio max-width */}
      <div className="w-full max-w-[420px]">

        {/* Header - Golden ratio spacing */}
        <header className="text-center mb-[42px]">
          {/* Pixel Art Logo */}
          <div className="mb-[26px] inline-flex items-center gap-[12px]">
            {/* Pixel Map */}
            <svg width="48" height="48" viewBox="0 0 32 32" style={{ imageRendering: 'pixelated' }}>
              {/* Map base - cream/paper color */}
              <rect x="4" y="6" width="24" height="20" fill="#FFF8E7"/>
              <rect x="6" y="4" width="20" height="2" fill="#FFF8E7"/>
              <rect x="6" y="26" width="20" height="2" fill="#FFF8E7"/>

              {/* Map border */}
              <rect x="4" y="6" width="2" height="20" fill="#E8DCC8"/>
              <rect x="26" y="6" width="2" height="20" fill="#E8DCC8"/>
              <rect x="6" y="4" width="20" height="2" fill="#E8DCC8"/>
              <rect x="6" y="26" width="20" height="2" fill="#E8DCC8"/>

              {/* Map fold lines */}
              <rect x="12" y="6" width="1" height="20" fill="#E8DCC8"/>
              <rect x="19" y="6" width="1" height="20" fill="#E8DCC8"/>

              {/* Land masses - green */}
              <rect x="6" y="10" width="4" height="6" fill="#7BC96F"/>
              <rect x="8" y="8" width="3" height="2" fill="#7BC96F"/>
              <rect x="14" y="12" width="5" height="8" fill="#7BC96F"/>
              <rect x="16" y="10" width="3" height="2" fill="#7BC96F"/>
              <rect x="22" y="14" width="3" height="6" fill="#7BC96F"/>

              {/* Water dots - blue */}
              <rect x="7" y="18" width="2" height="2" fill="#6BB9F0"/>
              <rect x="21" y="10" width="2" height="2" fill="#6BB9F0"/>

              {/* Small red X mark */}
              <rect x="15" y="14" width="2" height="2" fill="#FF6B6B"/>
            </svg>

            {/* Cute pixel art map pin with face */}
            <svg width="64" height="64" viewBox="0 0 32 32" style={{ imageRendering: 'pixelated' }}>
              {/* Pin body - coral/salmon color */}
              <rect x="12" y="4" width="8" height="4" fill="#FF6B6B"/>
              <rect x="10" y="8" width="12" height="4" fill="#FF6B6B"/>
              <rect x="8" y="12" width="16" height="8" fill="#FF6B6B"/>
              <rect x="10" y="20" width="12" height="4" fill="#FF6B6B"/>
              <rect x="12" y="24" width="8" height="4" fill="#FF6B6B"/>
              <rect x="14" y="28" width="4" height="2" fill="#FF6B6B"/>

              {/* Highlight/shine */}
              <rect x="10" y="8" width="2" height="2" fill="#FF8E8E"/>
              <rect x="8" y="12" width="2" height="4" fill="#FF8E8E"/>

              {/* Eyes - cute pixel style */}
              <rect x="11" y="14" width="2" height="4" fill="#1A1A1A"/>
              <rect x="19" y="14" width="2" height="4" fill="#1A1A1A"/>

              {/* Eye shine */}
              <rect x="11" y="14" width="1" height="1" fill="#FFFFFF"/>
              <rect x="19" y="14" width="1" height="1" fill="#FFFFFF"/>

              {/* Happy mouth */}
              <rect x="13" y="19" width="6" height="1" fill="#1A1A1A"/>
              <rect x="12" y="18" width="1" height="1" fill="#1A1A1A"/>
              <rect x="19" y="18" width="1" height="1" fill="#1A1A1A"/>

              {/* Cheek blush */}
              <rect x="9" y="16" width="2" height="2" fill="#FFB3B3"/>
              <rect x="21" y="16" width="2" height="2" fill="#FFB3B3"/>
            </svg>

            {/* Pixel Airplane */}
            <svg width="48" height="48" viewBox="0 0 32 32" style={{ imageRendering: 'pixelated' }}>
              {/* Dark outline - drawn first so body covers interior */}
              {/* Body outline */}
              <rect x="3" y="13" width="1" height="6" fill="#4A5568"/>
              <rect x="4" y="12" width="4" height="1" fill="#4A5568"/>
              <rect x="4" y="18" width="4" height="1" fill="#4A5568"/>
              <rect x="8" y="11" width="8" height="1" fill="#4A5568"/>
              <rect x="8" y="20" width="8" height="1" fill="#4A5568"/>
              <rect x="16" y="13" width="8" height="1" fill="#4A5568"/>
              <rect x="16" y="18" width="8" height="1" fill="#4A5568"/>
              <rect x="24" y="14" width="4" height="1" fill="#4A5568"/>
              <rect x="24" y="17" width="4" height="1" fill="#4A5568"/>
              <rect x="28" y="15" width="1" height="2" fill="#4A5568"/>

              {/* Wing outlines */}
              <rect x="10" y="5" width="6" height="1" fill="#4A5568"/>
              <rect x="7" y="8" width="1" height="4" fill="#4A5568"/>
              <rect x="18" y="8" width="1" height="4" fill="#4A5568"/>
              <rect x="7" y="20" width="1" height="4" fill="#4A5568"/>
              <rect x="18" y="20" width="1" height="4" fill="#4A5568"/>
              <rect x="10" y="26" width="6" height="1" fill="#4A5568"/>

              {/* Tail outline */}
              <rect x="23" y="10" width="1" height="4" fill="#4A5568"/>
              <rect x="24" y="9" width="2" height="1" fill="#4A5568"/>
              <rect x="28" y="12" width="1" height="2" fill="#4A5568"/>

              {/* Airplane body - light blue/white */}
              <rect x="4" y="14" width="4" height="4" fill="#E8F4FC"/>
              <rect x="8" y="12" width="8" height="8" fill="#E8F4FC"/>
              <rect x="16" y="14" width="8" height="4" fill="#E8F4FC"/>
              <rect x="24" y="15" width="4" height="2" fill="#E8F4FC"/>

              {/* Airplane body shadow */}
              <rect x="8" y="18" width="8" height="2" fill="#C5DCE8"/>
              <rect x="16" y="17" width="8" height="1" fill="#C5DCE8"/>

              {/* Top wing */}
              <rect x="10" y="6" width="6" height="2" fill="#6BB9F0"/>
              <rect x="8" y="8" width="10" height="4" fill="#6BB9F0"/>

              {/* Bottom wing */}
              <rect x="8" y="20" width="10" height="4" fill="#6BB9F0"/>
              <rect x="10" y="24" width="6" height="2" fill="#6BB9F0"/>

              {/* Tail fin */}
              <rect x="24" y="10" width="2" height="4" fill="#FF6B6B"/>
              <rect x="26" y="12" width="2" height="2" fill="#FF6B6B"/>

              {/* Windows */}
              <rect x="10" y="14" width="2" height="2" fill="#6BB9F0"/>
              <rect x="14" y="14" width="2" height="2" fill="#6BB9F0"/>
              <rect x="18" y="15" width="2" height="1" fill="#6BB9F0"/>

              {/* Cockpit */}
              <rect x="4" y="14" width="2" height="2" fill="#6BB9F0"/>
            </svg>
          </div>

          <h1 className="text-[34px] font-semibold tracking-tight text-[#1A1A1A] mb-[16px]">
            NiceRec
          </h1>
          <p className="text-[15px] text-[#6B7280] leading-relaxed flex items-center justify-center gap-[10px] whitespace-nowrap">
            <span>YouTube Travel Videos</span>
            <span className="text-[18px]" style={{ color: '#DC2626' }}>➡️</span>
            <span>Lists of Recommended Places</span>
          </p>
        </header>

        {/* Input Section */}
        <form onSubmit={handleSubmit} className="mb-[42px]">
          {/* Input Container */}
          <div className="mb-[16px]">
            <div
              className={`
                relative rounded-xl border-2 transition-all duration-200
                ${isFocused
                  ? 'border-[#1A1A1A] shadow-[0_0_0_4px_rgba(244,194,194,0.3)]'
                  : 'border-[#E8E8E8] hover:border-[#D1D5DB]'
                }
                ${error ? 'border-[#DC2626]' : ''}
              `}
            >
              <input
                id="youtube-url"
                type="text"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError('');
                }}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                placeholder="Paste YouTube Travel URL"
                className="
                  w-full px-[16px] py-[16px]
                  text-[16px] text-[#1A1A1A]
                  bg-[#FAF9F6] rounded-xl
                  placeholder:text-[#9CA3AF]
                  focus:outline-none
                "
              />
            </div>

            {/* Error Message */}
            {error && (
              <p className="mt-[10px] text-[13px] text-[#DC2626] flex items-center gap-[6px]">
                <svg className="w-4 h-4" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
                {error}
              </p>
            )}
          </div>

          {/* Submit Button - Chocolate color */}
          <button
            type="submit"
            className="
              w-full py-[16px] px-[26px]
              bg-[#1A1A1A] text-white
              text-[16px] font-medium
              rounded-xl
              hover:bg-[#2D2D2D]
              active:scale-[0.98]
              transition-all duration-150
              shadow-sm
            "
          >
            📍 Extract Locations
          </button>

          {/* My Saved Lists Button - only shown for signed-in users */}
          {user && (
            <button
              type="button"
              onClick={() => router.push('/saved')}
              className="
                w-full mt-[12px] py-[14px] px-[26px]
                bg-[#FAF9F6] text-[#1A1A1A]
                text-[15px] font-medium
                rounded-xl
                border border-[#E8E8E8]
                hover:border-[#D1D5DB]
                active:scale-[0.98]
                transition-all duration-150
                flex items-center justify-center gap-[10px]
              "
            >
              <svg className="w-[18px] h-[18px] text-[#6B7280]" viewBox="0 0 20 20" fill="currentColor">
                <path d="M5 4a2 2 0 012-2h6a2 2 0 012 2v14l-5-2.5L5 18V4z" />
              </svg>
              My Saved Lists
            </button>
          )}

          {/* Referral Code Section - hidden in production for now, validation logic preserved */}
          {false && !hasRedeemedCode && freeRemaining !== -1 && (
            <div className="mt-[20px] p-[20px] bg-[#FFF8E7] rounded-xl border border-[#F5E6C8]">
              <h3 className="text-[15px] font-semibold text-[#1A1A1A] mb-[8px]">
                Have a referral code?
              </h3>
              <p className="text-[13px] text-[#6B7280] mb-[12px]">
                Enter your code to get 2 bonus credits
              </p>
              {codeSuccess ? (
                <div className="flex items-center gap-[8px] text-[#059669]">
                  <svg className="w-[20px] h-[20px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span className="text-[14px] font-medium">Code redeemed! You got 2 credits.</span>
                </div>
              ) : (
                <div className="flex gap-[10px]">
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => {
                      setReferralCode(e.target.value.toUpperCase());
                      setCodeError('');
                    }}
                    placeholder="Enter code"
                    className="
                      flex-1 px-[14px] py-[12px]
                      text-[14px] text-[#1A1A1A]
                      bg-white rounded-lg
                      border border-[#E8E8E8]
                      placeholder:text-[#9CA3AF]
                      focus:outline-none focus:border-[#1A1A1A]
                      uppercase
                    "
                  />
                  <button
                    onClick={handleRedeemCode}
                    disabled={!referralCode.trim() || isRedeemingCode}
                    className="
                      px-[16px] py-[12px]
                      bg-[#1A1A1A] text-white
                      text-[14px] font-medium
                      rounded-lg
                      hover:bg-[#2D2D2D]
                      disabled:opacity-50 disabled:cursor-not-allowed
                      transition-all duration-150
                    "
                  >
                    {isRedeemingCode ? 'Redeeming...' : 'Redeem'}
                  </button>
                </div>
              )}
              {codeError && (
                <p className="mt-[10px] text-[13px] text-[#DC2626]">{codeError}</p>
              )}
            </div>
          )}
        </form>

        {/* How It Works - Notion style */}
        <section>
          <h2 className="text-[13px] font-medium text-[#9CA3AF] uppercase tracking-wider mb-[16px]">
            How it works
          </h2>

          <div className="space-y-[16px]">
            {[
              { num: '1', text: 'Paste a YouTube travel video URL' },
              { num: '2', text: 'NiceRec extracts all recommended locations' },
              { num: '3', text: 'Easily add locations to your travel list' },
            ].map((step) => (
              <div key={step.num} className="flex items-start gap-[16px]">
                <div className="
                  w-[26px] h-[26px]
                  rounded-lg
                  bg-[#F5F2E8]
                  flex items-center justify-center
                  text-[13px] font-medium text-[#8B7355]
                  flex-shrink-0
                ">
                  {step.num}
                </div>
                <p className="text-[16px] text-[#6B7280] leading-relaxed pt-[2px]">
                  {step.text}
                </p>
              </div>
            ))}
          </div>
        </section>


        {/* Footer */}
        <footer className="mt-[68px] pt-[26px] border-t border-[#E8E8E8] text-center">
          <p className="text-[14px] font-medium text-[#1A1A1A] mb-[10px]">NiceRec</p>
          <p className="text-[12px] text-[#9CA3AF] mb-[16px]">Turn travel videos into trip plans</p>

          {/* Action Buttons */}
          <div className="flex gap-[10px] justify-center mb-[16px]">
            <button
              onClick={() => setShowWaitlist(true)}
              className="
                px-[16px] py-[10px]
                bg-[#1A1A1A] text-white
                text-[13px] font-medium
                rounded-xl
                hover:bg-[#2D2D2D]
                transition-all duration-150
              "
            >
              Join App Waitlist
            </button>
            <button
              onClick={() => setShowFeedback(true)}
              className="
                px-[16px] py-[10px]
                bg-[#FAF9F6] text-[#6B7280]
                text-[13px] font-medium
                rounded-xl
                border border-[#E8E8E8]
                hover:border-[#D1D5DB] hover:text-[#1A1A1A]
                transition-all duration-150
              "
            >
              Give Feedback
            </button>
          </div>

          <div className="flex items-center justify-center gap-[16px]">
            <a href="/about" className="text-[12px] text-[#6B7280] hover:text-[#1A1A1A] transition-colors">
              About
            </a>
            <span className="text-[#E8E8E8]">|</span>
            <a href="/terms" className="text-[12px] text-[#6B7280] hover:text-[#1A1A1A] transition-colors">
              Terms of Service
            </a>
            <span className="text-[#E8E8E8]">|</span>
            <a href="/privacy" className="text-[12px] text-[#6B7280] hover:text-[#1A1A1A] transition-colors">
              Privacy Policy
            </a>
            <span className="text-[#E8E8E8]">|</span>
            <a href="mailto:support@nicerec.app" className="text-[12px] text-[#6B7280] hover:text-[#1A1A1A] transition-colors">
              Contact
            </a>
          </div>
        </footer>

      </div>
    </main>
  );
}
