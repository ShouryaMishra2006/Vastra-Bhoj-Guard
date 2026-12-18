'use client';

import React, { useEffect, useState } from 'react';
import { KeyRound, LogIn, LogOut, ShieldCheck, UserPlus } from 'lucide-react';
import type { UserSession } from '@/server/domain/types';

export default function AuthPage() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [mode, setMode] = useState<'SIGN_IN' | 'SIGN_UP' | 'VERIFY_OTP'>('SIGN_IN');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('aarav@fogshield.in');
  const [password, setPassword] = useState('FogShield@2026');
  const [otpCode, setOtpCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refreshSession() {
    const res = await fetch('/api/auth');
    const data = await res.json();
    setSession(data.session ?? null);
  }

  useEffect(() => {
    refreshSession();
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
      setError(data.error || 'Authentication failed');
      return;
    }

    if (mode === 'SIGN_UP') {
      setMode('VERIFY_OTP');
      setMessage(
        data.devOtpPreview
          ? `6-digit email OTP sent! (Local dev preview OTP: ${data.devOtpPreview})`
          : '6-digit email OTP sent to your inbox. Enter it below to verify.',
      );
      return;
    }

    setSession(data.session);
    setMessage('Signed in securely with same-origin HttpOnly session cookie.');
  }

  async function handleGoogleSignIn() {
    setError(null);
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'GOOGLE_OAUTH_SIGNIN', email, name: name || 'Aarav Verma (Google)' }),
    });
    const data = await res.json();
    if (data.redirectUrl) {
      window.location.href = data.redirectUrl;
      return;
    }
    if (data.session) {
      setSession(data.session);
      setMessage('Signed in via Google OAuth 2.0 federated session.');
    }
  }

  async function handleSignOut() {
    await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'SIGN_OUT' }),
    });
    setSession(null);
    setMessage('Signed out and cleared same-origin session cookie.');
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="rounded-2xl border p-6 shadow-sm" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-color)' }}>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-sky-700" />
          <h1 className="text-2xl font-bold">Amazon Cognito Auth & Same-Origin Session</h1>
        </div>
        <p className="mt-1 text-sm opacity-80">
          Captures Name, Email, and Password only. Uses 6-digit email OTP verification, Google OAuth 2.0 federation, and HttpOnly same-origin cookies (`/cdk-blocks/api/*`).
        </p>

        {session ? (
          <div className="mt-6 space-y-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950">
            <div className="font-bold">Active Authenticated Session</div>
            <div className="text-sm">Name: {session.name}</div>
            <div className="text-sm">Email: {session.email}</div>
            <div className="text-xs font-mono">Sub: {session.userSub}</div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </div>
        ) : (
          <>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setMode('SIGN_IN')}
                className={`flex-1 rounded-xl px-3 py-2 text-sm font-bold ${mode === 'SIGN_IN' ? 'bg-sky-700 text-white' : 'bg-slate-100 text-slate-800'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode('SIGN_UP')}
                className={`flex-1 rounded-xl px-3 py-2 text-sm font-bold ${mode === 'SIGN_UP' ? 'bg-sky-700 text-white' : 'bg-slate-100 text-slate-800'}`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => setMode('VERIFY_OTP')}
                className={`flex-1 rounded-xl px-3 py-2 text-sm font-bold ${mode === 'VERIFY_OTP' ? 'bg-sky-700 text-white' : 'bg-slate-100 text-slate-800'}`}
              >
                6-Digit OTP
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {mode === 'SIGN_UP' && (
                <label className="block text-sm font-semibold">
                  Full Name
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Ramesh Verma"
                    className="mt-1 w-full rounded-xl border px-3 py-2"
                  />
                </label>
              )}

              <label className="block text-sm font-semibold">
                Email Address
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-xl border px-3 py-2"
                />
              </label>

              {mode !== 'VERIFY_OTP' ? (
                <label className="block text-sm font-semibold">
                  Password
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border px-3 py-2"
                  />
                </label>
              ) : (
                <label className="block text-sm font-semibold">
                  6-Digit Email OTP Code
                  <input
                    required
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="mt-1 w-full rounded-xl border px-3 py-2 font-mono tracking-widest"
                  />
                </label>
              )}

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-700 px-4 py-3 font-bold text-white hover:bg-sky-800"
              >
                {mode === 'SIGN_UP' ? <UserPlus className="h-4 w-4" /> : mode === 'VERIFY_OTP' ? <KeyRound className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
                {mode === 'SIGN_UP' ? 'Sign Up & Send 6-Digit OTP' : mode === 'VERIFY_OTP' ? 'Verify 6-Digit OTP' : 'Sign In'}
              </button>
            </form>

            <div className="mt-4 border-t pt-4">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="w-full rounded-xl border-2 border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-900 hover:bg-slate-50"
              >
                Continue with Google OAuth 2.0
              </button>
            </div>
          </>
        )}

        {message && <div className="mt-4 rounded-xl border border-emerald-400 bg-emerald-50 p-3 text-sm font-semibold text-emerald-950">{message}</div>}
        {error && <div className="mt-4 rounded-xl border border-red-400 bg-red-50 p-3 text-sm font-semibold text-red-900">{error}</div>}
      </div>
    </div>
  );
}
