'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const { resetPassword } = useAuth();

  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await resetPassword(email);
      setSent(true);
    } catch (err: unknown) {
      const error = err as { code?: string; message?: string };
      if (error.code === 'auth/user-not-found') {
        setError('No account found with this email');
      } else if (error.code === 'auth/invalid-email') {
        setError('Please enter a valid email address');
      } else if (error.code === 'auth/too-many-requests') {
        setError('Too many attempts. Please try again later.');
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-[360px]">
        {/* Header */}
        <div className="text-center mb-[42px]">
          <button
            onClick={() => router.push('/')}
            className="mb-[26px] inline-flex items-center justify-center w-[68px] h-[68px] rounded-2xl bg-[#FAF9F6] border border-[#E8E8E8] hover:border-[#D1D5DB] transition-colors"
          >
            <span className="text-[34px]">🗺️</span>
          </button>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#1A1A1A] mb-[10px]">
            Reset Password
          </h1>
          <p className="text-[14px] text-[#6B7280]">
            {sent
              ? 'Check your email for a reset link'
              : "Enter your email and we'll send you a reset link"}
          </p>
        </div>

        {sent ? (
          /* Success State */
          <div className="text-center">
            <div className="mb-[24px] inline-flex items-center justify-center w-[56px] h-[56px] rounded-full bg-[#DEF7EC]">
              <svg className="w-6 h-6 text-[#03543F]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <p className="text-[14px] text-[#6B7280] mb-[16px]">
              We sent a password reset link to<br />
              <span className="font-medium text-[#1A1A1A]">{email}</span>
            </p>
            <p className="text-[12px] text-[#9CA3AF] mb-[24px]">
              plz check your spam too
            </p>
            <button
              onClick={() => router.push('/login')}
              className="
                w-full py-[14px]
                bg-[#1A1A1A] text-white
                text-[14px] font-medium
                rounded-xl
                hover:bg-[#2D2D2D]
                active:scale-[0.98]
                transition-all duration-150
              "
            >
              Back to Sign In
            </button>
            <button
              onClick={() => {
                setSent(false);
                setEmail('');
              }}
              className="w-full mt-[12px] py-[10px] text-[13px] text-[#6B7280] hover:text-[#1A1A1A] transition-colors"
            >
              Try a different email
            </button>
          </div>
        ) : (
          /* Form State */
          <form onSubmit={handleSubmit} className="space-y-[16px]">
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
              ) : (
                'Send Reset Link'
              )}
            </button>

            <button
              type="button"
              onClick={() => router.push('/login')}
              className="w-full py-[10px] text-[13px] text-[#6B7280] hover:text-[#1A1A1A] transition-colors"
            >
              Back to Sign In
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
