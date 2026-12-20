'use client';

import React, { useEffect, useState } from 'react';
import { KeyRound, LogIn, LogOut, ShieldCheck, UserPlus } from 'lucide-react';

interface SessionInfo {
  userSub: string;
  email: string;
  name: string;
}

export default function AuthPage() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [mode, setMode] = useState<'SIGN_IN' | 'SIGN_UP' | 'VERIFY_OTP'>('SIGN_IN');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('aarav@fogshield.in');
  const [password, setPassword] = useState('WinterSafe#2026');
  const [otpCode, setOtpCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth')
      .then((r) => r.json())
      .then((d) => setSession(d.session ?? null))
      .catch(() => undefined);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    const payload =
      mode === 'SIGN_UP'
        ? { action: 'SIGN_UP', name, email, password }
        : mode === 'VERIFY_OTP'
          ? { action: 'VERIFY_OTP', email, otpCode }
          : { action: 'SIGN_IN', email, password };

    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not sign in. Please check your details.');
      return;
    }

    if (mode === 'SIGN_UP') {
      setMode('VERIFY_OTP');
      setMessage('Check your email for the 6-digit verification code.');
      if (data.devOtpPreview) setOtpCode(data.devOtpPreview);
      return;
    }

    setSession(data.session ?? null);
    setMessage('Welcome back to Vastra-Bhoj-Guard.');
  }

  async function handleGoogleSignIn() {
    setError(null);
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'GOOGLE_OAUTH_SIGNIN', email, name: name || 'Aarav Verma' }),
    });
    const data = await res.json();
    if (data.redirectUrl) {
      window.location.href = data.redirectUrl;
      return;
    }
    setSession(data.session ?? null);
    setMessage('Signed in with Google.');
  }

  async function handleSignOut() {
    await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'SIGN_OUT' }),
    });
    setSession(null);
    setMessage('You have been signed out.');
  }

  return (
    <div className="mx-auto max-w-lg py-4 animate-fade-up">
      <div className="rounded-3xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-neutral-950 text-white">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-bold text-black">Sign In to Vastra-Bhoj-Guard</h1>
            <p className="text-xs text-neutral-500">
              Sync your trips, family groups, and winter rentals across devices.
            </p>
          </div>
        </div>

        {session ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-neutral-200 bg-neutral-50 p-5 text-black">
            <div className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Signed In
            </div>
            <div className="text-base font-bold">{session.name}</div>
            <div className="text-sm text-neutral-600">{session.email}</div>
            <button
              type="button"
              onClick={handleSignOut}
              className="btn-press inline-flex items-center gap-2 rounded-full bg-neutral-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </div>
        ) : (
          <>
            <div className="mt-6 grid grid-cols-3 gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 p-1">
              {(
                [
                  { id: 'SIGN_IN', label: 'Sign In' },
                  { id: 'SIGN_UP', label: 'Create Account' },
                  { id: 'VERIFY_OTP', label: 'Email Code' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={`btn-press rounded-full px-3 py-2 text-xs font-semibold ${
                    mode === tab.id
                      ? 'bg-neutral-950 text-white'
                      : 'text-neutral-700 hover:text-black'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode === 'SIGN_UP' && (
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-600">
                  Full Name
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Ramesh Verma"
                    className="mt-1.5 w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm font-normal text-black focus:border-black focus:outline-none"
                  />
                </label>
              )}

              <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-600">
                Email Address
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm font-normal text-black focus:border-black focus:outline-none"
                />
              </label>

              {mode !== 'VERIFY_OTP' ? (
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-600">
                  Password
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm font-normal text-black focus:border-black focus:outline-none"
                  />
                </label>
              ) : (
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-600">
                  Verification Code
                  <input
                    required
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1.5 w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 font-mono text-sm tracking-widest text-black focus:border-black focus:outline-none"
                  />
                </label>
              )}

              <button
                type="submit"
                className="btn-press inline-flex w-full items-center justify-center gap-2 rounded-full bg-neutral-950 px-5 py-3 text-sm font-semibold text-white hover:bg-neutral-800"
              >
                {mode === 'SIGN_UP' ? (
                  <UserPlus className="h-4 w-4" />
                ) : mode === 'VERIFY_OTP' ? (
                  <KeyRound className="h-4 w-4" />
                ) : (
                  <LogIn className="h-4 w-4" />
                )}
                {mode === 'SIGN_UP'
                  ? 'Create Account & Send Code'
                  : mode === 'VERIFY_OTP'
                    ? 'Verify Code'
                    : 'Sign In'}
              </button>
            </form>

            <div className="mt-5 border-t border-neutral-200 pt-5">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="btn-press w-full rounded-full border border-neutral-300 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-900 hover:border-black"
              >
                Continue with Google
              </button>
            </div>
          </>
        )}

        {message && (
          <div className="mt-4 rounded-xl border border-neutral-900 bg-neutral-950 p-3.5 text-sm font-medium text-white">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-xl border border-black bg-neutral-100 p-3.5 text-sm font-semibold text-black">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
