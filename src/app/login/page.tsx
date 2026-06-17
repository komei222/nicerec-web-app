'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { signIn, signUp, signInWithGoogle, user } = useAuth();

  // Get redirect URL from query params, default to home
  const redirectUrl = searchParams.get('redirect') || '/';
  // Check if mode=signup to show create account form by default
  const startInSignUpMode = searchParams.get('mode') === 'signup';
  // Check for referral code
  const referralCode = searchParams.get('code');

  // Store referral code in localStorage if present
  if (referralCode && typeof window !== 'undefined') {
    localStorage.setItem('nicerec-pending-code', referralCode);
  }

  const [isSignUp, setIsSignUp] = useState(startInSignUpMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Redirect if already logged in
  if (user) {
    router.push(redirectUrl);
    return null;
  }

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isSignUp) {
        await signUp(email, password);
      } else {
        await signIn(email, password);
      }
      router.push(redirectUrl);
    } catch (err: unknown) {
      const error = err as { code?: string; message?: string };
      if (error.code === 'auth/user-not-found') {
        setError('No account found with this email');
      } else if (error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
        setError('Incorrect email or password');
      } else if (error.code === 'auth/email-already-in-use') {
        setError('An account with this email already exists');
      } else if (error.code === 'auth/weak-password') {
        setError('Password should be at least 6 characters');
      } else if (error.code === 'auth/invalid-email') {
        setError('Please enter a valid email address');
      } else if (error.code === 'auth/configuration-not-found' || error.code === 'auth/internal-error') {
        setError('Sign up is temporarily unavailable. Please try again later.');
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      router.push(redirectUrl);
    } catch (err: unknown) {
      const error = err as { code?: string; message?: string };
      if (error.code === 'auth/popup-closed-by-user') {
        setError('Sign in was cancelled');
      } else if (error.code === 'auth/configuration-not-found' || error.code === 'auth/internal-error') {
        setError('Google sign in is temporarily unavailable. Please try email.');
      } else {
        setError('Could not sign in with Google. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-[360px]">
        {/* Referral Code Banner */}
        {referralCode && (
          <div className="mb-[20px] p-[14px] bg-[#ECFDF5] rounded-xl border border-[#A7F3D0] flex items-center gap-[10px]">
            <svg className="w-[20px] h-[20px] text-[#059669] flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
            </svg>
            <div>
              <p className="text-[14px] font-medium text-[#059669]">Referral code: {referralCode}</p>
              <p className="text-[12px] text-[#6B7280]">Sign up to get 2 bonus credits!</p>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="text-center mb-[42px]">
          <button
            onClick={() => router.push('/')}
            className="mb-[26px] inline-flex items-center justify-center w-[68px] h-[68px] rounded-2xl bg-[#FAF9F6] border border-[#E8E8E8] hover:border-[#D1D5DB] transition-colors"
          >
            <span className="text-[34px]">🗺️</span>
          </button>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#1A1A1A] mb-[10px]">
            {isSignUp ? 'Create Account' : 'Welcome Back'}
          </h1>
          <p className="text-[14px] text-[#6B7280]">
            {isSignUp
              ? 'Sign up to save your lists'
              : 'Sign in to access your saved lists'}
          </p>
        </div>

        {/* Google Sign In */}
        <button
          onClick={handleGoogleSignIn}
          disabled={loading}
          className="
            w-full py-[14px] px-[16px]
            bg-white
            text-[14px] font-medium text-[#1A1A1A]
            rounded-xl
            border border-[#E8E8E8]
            hover:border-[#D1D5DB] hover:bg-[#FAF9F6]
            transition-all duration-150
            flex items-center justify-center gap-[10px]
            disabled:opacity-50
          "
        >
          <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
          Continue with Google
        </button>

        {/* Divider */}
        <div className="my-[26px] flex items-center gap-[16px]">
          <div className="flex-1 h-px bg-[#E8E8E8]" />
          <span className="text-[13px] text-[#9CA3AF]">or</span>
          <div className="flex-1 h-px bg-[#E8E8E8]" />
        </div>

        {/* Email Form */}
        <form onSubmit={handleEmailSubmit} className="space-y-[16px]">
          <div>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              required
              className="
                w-full px-[16px] py-[14px]
                text-[14px] text-[#1A1A1A]
                bg-[#FAF9F6] rounded-xl
                border border-[#E8E8E8]
                placeholder:text-[#9CA3AF]
                focus:outline-none focus:border-[#1A1A1A]
                transition-colors
              "
            />
          </div>
          <div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              required
              minLength={6}
              className="
                w-full px-[16px] py-[14px]
                text-[14px] text-[#1A1A1A]
                bg-[#FAF9F6] rounded-xl
                border border-[#E8E8E8]
                placeholder:text-[#9CA3AF]
                focus:outline-none focus:border-[#1A1A1A]
                transition-colors
              "
            />
            {!isSignUp && (
              <div className="mt-[8px] text-right">
                <button
                  type="button"
                  onClick={() => router.push('/forgot-password')}
                  className="text-[13px] text-[#6B7280] hover:text-[#1A1A1A] transition-colors"
                >
                  Forgot Password?
                </button>
              </div>
            )}
          </div>

          {error && (
            <p className="text-[13px] text-[#DC2626] flex items-center gap-[6px]">
              <svg className="w-4 h-4" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="
              w-full py-[14px]
              bg-[#1A1A1A] text-white
              text-[14px] font-medium
              rounded-xl
              hover:bg-[#2D2D2D]
              active:scale-[0.98]
              transition-all duration-150
              disabled:opacity-50
            "
          >
            {loading ? (
              <div className="w-[18px] h-[18px] border-2 border-white border-t-transparent rounded-full animate-spin mx-auto" />
            ) : isSignUp ? (
              'Create Account'
            ) : (
              'Sign In'
            )}
          </button>
        </form>

        {/* Toggle */}
        <p className="mt-[26px] text-center text-[14px] text-[#6B7280]">
          {isSignUp ? 'Already have an account?' : "Don't have an account?"}{' '}
          <button
            onClick={() => {
              setIsSignUp(!isSignUp);
              setError('');
            }}
            className="text-[#1A1A1A] font-medium hover:underline"
          >
            {isSignUp ? 'Sign In' : 'Sign Up'}
          </button>
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen flex items-center justify-center">
        <div className="w-[26px] h-[26px] border-[3px] border-[#1A1A1A] border-t-transparent rounded-full animate-spin" />
      </main>
    }>
      <LoginContent />
    </Suspense>
  );
}
