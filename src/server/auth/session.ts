import * as crypto from 'node:crypto';
import { cookies } from 'next/headers';
import {
  CognitoIdentityProviderClient,
  ConfirmSignUpCommand,
  InitiateAuthCommand,
  SignUpCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import type { UserSession } from '../domain/types';

export const SESSION_COOKIE_NAME = 'fogshield_session';
const SECRET = process.env.SESSION_SECRET || 'fogshield-local-dev-hmac-secret-2026';

interface PendingLocalUser {
  readonly userSub: string;
  readonly name: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly otpCode: string;
  verified: boolean;
}

const globalForAuth = globalThis as unknown as {
  __fogShieldLocalUsers?: Map<string, PendingLocalUser>;
};
const localUsers =
  globalForAuth.__fogShieldLocalUsers ??
  (globalForAuth.__fogShieldLocalUsers = new Map<string, PendingLocalUser>());

// Seed demo user so evaluators can sign in immediately or test 6-digit OTP signup
if (!localUsers.has('aarav@fogshield.in')) {
  localUsers.set('aarav@fogshield.in', {
    userSub: 'demo-traveler-sub',
    name: 'Aarav Verma',
    email: 'aarav@fogshield.in',
    passwordHash: crypto.createHash('sha256').update('FogShield@2026').digest('hex'),
    otpCode: '123456',
    verified: true,
  });
}

function signPayload(data: string): string {
  return crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
}

export function encodeSessionCookie(session: UserSession): string {
  const payload = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = signPayload(payload);
  return `${payload}.${sig}`;
}

export function decodeSessionCookie(raw: string | undefined): UserSession | undefined {
  if (!raw) return undefined;
  const parts = raw.split('.');
  if (parts.length !== 2) return undefined;
  const [payload, sig] = parts;
  if (!payload || !sig) return undefined;
  const expected = signPayload(payload);
  if (sig.length !== expected.length) return undefined;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return undefined;
  }
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as UserSession;
  } catch {
    return undefined;
  }
}

export async function getServerSession(): Promise<UserSession | undefined> {
  const store = await cookies();
  return decodeSessionCookie(store.get(SESSION_COOKIE_NAME)?.value);
}

export async function signUpWithEmailOtp(params: {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}): Promise<{ readonly userSub: string; readonly devOtpPreview?: string; readonly provider: 'COGNITO' | 'LOCAL' }> {
  const email = params.email.trim().toLowerCase();
  const clientId = process.env.COGNITO_USER_POOL_CLIENT_ID;

  if (clientId && process.env.FOGSHIELD_USE_AWS === 'true') {
    const cognito = new CognitoIdentityProviderClient({
      region: process.env.AWS_REGION || 'ap-south-1',
    });
    const out = await cognito.send(
      new SignUpCommand({
        ClientId: clientId,
        Username: email,
        Password: params.password,
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'name', Value: params.name.trim() },
        ],
      }),
    );
    return { userSub: out.UserSub || email, provider: 'COGNITO' };
  }

  const otpCode = String(crypto.randomInt(100000, 999999));
  const userSub = `user-${crypto.createHash('sha256').update(email).digest('hex').slice(0, 12)}`;
  localUsers.set(email, {
    userSub,
    name: params.name.trim(),
    email,
    passwordHash: crypto.createHash('sha256').update(params.password).digest('hex'),
    otpCode,
    verified: false,
  });

  return { userSub, devOtpPreview: otpCode, provider: 'LOCAL' };
}

export async function verifyEmailOtp(params: {
  readonly email: string;
  readonly otpCode: string;
}): Promise<UserSession> {
  const email = params.email.trim().toLowerCase();
  const clientId = process.env.COGNITO_USER_POOL_CLIENT_ID;

  if (clientId && process.env.FOGSHIELD_USE_AWS === 'true') {
    const cognito = new CognitoIdentityProviderClient({
      region: process.env.AWS_REGION || 'ap-south-1',
    });
    await cognito.send(
      new ConfirmSignUpCommand({
        ClientId: clientId,
        Username: email,
        ConfirmationCode: params.otpCode.trim(),
      }),
    );
    return {
      userSub: `cognito-${email}`,
      email,
      name: email.split('@')[0] || 'Traveler',
    };
  }

  const user = localUsers.get(email);
  if (!user) {
    throw new Error('No pending account found for this email.');
  }
  if (user.otpCode !== params.otpCode.trim()) {
    throw new Error('Invalid 6-digit email verification code.');
  }
  user.verified = true;
  return { userSub: user.userSub, email: user.email, name: user.name };
}

export async function signInWithPassword(params: {
  readonly email: string;
  readonly password: string;
}): Promise<UserSession> {
  const email = params.email.trim().toLowerCase();
  const clientId = process.env.COGNITO_USER_POOL_CLIENT_ID;

  if (clientId && process.env.FOGSHIELD_USE_AWS === 'true') {
    const cognito = new CognitoIdentityProviderClient({
      region: process.env.AWS_REGION || 'ap-south-1',
    });
    const out = await cognito.send(
      new InitiateAuthCommand({
        ClientId: clientId,
        AuthFlow: 'USER_PASSWORD_AUTH',
        AuthParameters: {
          USERNAME: email,
          PASSWORD: params.password,
        },
      }),
    );
    if (!out.AuthenticationResult?.IdToken) {
      throw new Error('Cognito authentication failed.');
    }
    const payload = JSON.parse(
      Buffer.from(out.AuthenticationResult.IdToken.split('.')[1] || '', 'base64url').toString('utf8'),
    ) as { sub?: string; email?: string; name?: string };
    return {
      userSub: payload.sub || email,
      email: payload.email || email,
      name: payload.name || email.split('@')[0] || 'Traveler',
    };
  }

  const user = localUsers.get(email);
  const hash = crypto.createHash('sha256').update(params.password).digest('hex');
  if (!user || user.passwordHash !== hash) {
    throw new Error('Invalid email or password.');
  }
  if (!user.verified) {
    throw new Error('Email not verified. Please complete 6-digit OTP verification.');
  }
  return { userSub: user.userSub, email: user.email, name: user.name };
}
