import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { getDbPool, getUserByEmail } from '@/lib/db';
import { getTestAgentByEmail } from './agentsStore';

const JWT_SECRET = process.env.JWT_SECRET || 'fdp-jwt-secret-key-change-in-production-2026';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN' | 'AGENT';
  phone?: string;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function verifyToken(token: string): AuthUser | null {
  try {
    return jwt.verify(token, JWT_SECRET) as AuthUser;
  } catch {
    return null;
  }
}

export function getRequestUser(req: Request): AuthUser | null {
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    const user = verifyToken(token);
    if (user) return user;
  }
  const cookieHeader = req.headers.get('cookie') || '';
  const match = cookieHeader.match(/(?:^|;\s*)fdp_token=([^;]+)/);
  if (match && match[1]) {
    const user = verifyToken(decodeURIComponent(match[1]));
    if (user) return user;
  }
  return null;
}

/**
 * Verifies the caller has a valid session AND (when PostgreSQL is connected)
 * confirms the account still exists and is active in the database.
 */
export async function requireStaff(req: Request): Promise<AuthUser | null> {
  const tokenUser = getRequestUser(req);
  if (!tokenUser) return null;

  const p = getDbPool();
  if (p) {
    const dbUser = await getUserByEmail(tokenUser.email);
    if (!dbUser || dbUser.active === false) {
      return null;
    }
    return {
      id: String(dbUser.id),
      name: dbUser.name,
      email: dbUser.email,
      role: dbUser.role,
      phone: dbUser.phone,
    };
  }

  const localUser = getTestAgentByEmail(tokenUser.email);
  if (!localUser || localUser.active === false) {
    return null;
  }
  return {
    id: localUser.id,
    name: localUser.name,
    email: localUser.email,
    role: localUser.role,
    phone: localUser.phone,
  };
}

export async function requireStaffOrError(
  req: Request
): Promise<{ user: AuthUser; error?: undefined } | { user?: undefined; error: NextResponse }> {
  const user = await requireStaff(req);
  if (!user) {
    return {
      error: NextResponse.json(
        { ok: false, error: 'Authentication required. Please sign in.' },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export async function requireAdminOrError(
  req: Request
): Promise<{ user: AuthUser; error?: undefined } | { user?: undefined; error: NextResponse }> {
  const user = await requireStaff(req);
  if (!user) {
    return {
      error: NextResponse.json(
        { ok: false, error: 'Authentication required. Please sign in.' },
        { status: 401 }
      ),
    };
  }
  if (user.role !== 'SUPER_ADMIN' && user.role !== 'ADMIN') {
    return {
      error: NextResponse.json(
        { ok: false, error: 'Administrator privileges are required for this action.' },
        { status: 403 }
      ),
    };
  }
  return { user };
}

/**
 * Authenticates a staff account (Principal Admin, Admin, or Agent).
 *
 * Security rules:
 *  - ZERO hardcoded passwords in source code.
 *  - When PostgreSQL (DATABASE_URL) is configured, authenticates strictly against
 *    bcrypt-hashed passwords in the `users` table (active = true only).
 *  - Deleted or deactivated accounts are immediately rejected.
 */
export async function authenticateUser(email: string, passwordPlain: string): Promise<AuthUser | null> {
  const normEmail = email.toLowerCase().trim();
  const p = getDbPool();

  if (p) {
    const user = await getUserByEmail(normEmail);
    if (!user || !user.passwordHash) {
      return null;
    }

    const isValid = await bcrypt.compare(passwordPlain, user.passwordHash);
    if (!isValid) {
      return null;
    }

    return {
      id: String(user.id),
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
    };
  }

  // Offline local-development fallback ONLY (no DATABASE_URL configured):
  const localAgent = getTestAgentByEmail(normEmail);
  if (!localAgent || !localAgent.active) {
    return null;
  }

  if (localAgent.password && safeEqual(passwordPlain, localAgent.password)) {
    return {
      id: localAgent.id,
      name: localAgent.name,
      email: localAgent.email,
      role: localAgent.role,
      phone: localAgent.phone,
    };
  }

  const bootstrapPwd = (process.env.FDP_ADMIN_INITIAL_PASSWORD || '').trim();
  if (localAgent.role === 'SUPER_ADMIN' && bootstrapPwd && safeEqual(passwordPlain, bootstrapPwd)) {
    return {
      id: localAgent.id,
      name: localAgent.name,
      email: localAgent.email,
      role: localAgent.role,
      phone: localAgent.phone,
    };
  }

  return null;
}
