import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  SESSION_COOKIE_NAME,
  encodeSessionCookie,
  getServerSession,
  signInWithPassword,
  signUpWithEmailOtp,
  verifyEmailOtp,
} from '@/server/auth/session';

const AuthActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('SIGN_UP'),
    name: z.string().min(2).max(80),
    email: z.string().email(),
    password: z.string().min(8).max(100),
  }),
  z.object({
    action: z.literal('VERIFY_OTP'),
    email: z.string().email(),
    otpCode: z.string().regex(/^\d{6}$/, 'Enter 6-digit OTP'),
  }),
  z.object({
    action: z.literal('SIGN_IN'),
    email: z.string().email(),
    password: z.string().min(8).max(100),
  }),
  z.object({
    action: z.literal('GOOGLE_OAUTH_SIGNIN'),
    email: z.string().email().optional(),
    name: z.string().min(2).max(80).optional(),
  }),
  z.object({
    action: z.literal('SIGN_OUT'),
  }),
]);

export async function GET() {
  const session = await getServerSession();
  return NextResponse.json({ session: session ?? null });
}

export async function POST(req: Request) {
  try {
    const raw = await req.json();
    const parsed = AuthActionSchema.parse(raw);

    if (parsed.action === 'SIGN_OUT') {
      const res = NextResponse.json({ ok: true });
      res.cookies.delete(SESSION_COOKIE_NAME);
      return res;
    }

    if (parsed.action === 'SIGN_UP') {
      const result = await signUpWithEmailOtp({
        name: parsed.name,
        email: parsed.email,
        password: parsed.password,
      });
      return NextResponse.json({ ok: true, requiresOtp: true, ...result }, { status: 201 });
    }

    let session;
    if (parsed.action === 'VERIFY_OTP') {
      session = await verifyEmailOtp({ email: parsed.email, otpCode: parsed.otpCode });
    } else if (parsed.action === 'SIGN_IN') {
      session = await signInWithPassword({ email: parsed.email, password: parsed.password });
    } else {
      // Google OAuth 2.0 federated sign-in callback / local demo federation
      const hostedDomain = process.env.COGNITO_HOSTED_UI_DOMAIN;
      const clientId = process.env.COGNITO_USER_POOL_CLIENT_ID;
      if (hostedDomain && clientId && process.env.FOGSHIELD_USE_AWS === 'true') {
        const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/api/auth/oauth/callback`;
        const oauthUrl = `https://${hostedDomain}/oauth2/authorize?identity_provider=Google&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=CODE&client_id=${clientId}&scope=email+openid+profile`;
        return NextResponse.json({ ok: true, redirectUrl: oauthUrl });
      }
      session = {
        userSub: 'demo-traveler-sub',
        email: parsed.email || 'aarav@fogshield.in',
        name: parsed.name || 'Aarav Verma (Google)',
      };
    }

    const res = NextResponse.json({ ok: true, session });
    res.cookies.set(SESSION_COOKIE_NAME, encodeSessionCookie(session), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Authentication error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
