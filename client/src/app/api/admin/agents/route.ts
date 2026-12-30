import { NextResponse } from 'next/server';
import { getLiveUsers, getDbPool } from '@/lib/db';
import { addTestAgent } from '@/lib/agentsStore';
import { requireAdminOrError } from '@/lib/auth';
import bcrypt from 'bcryptjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireAdminOrError(req);
  if (auth.error) return auth.error;

  const users = await getLiveUsers();
  return NextResponse.json({ ok: true, data: users });
}

export async function POST(req: Request) {
  const auth = await requireAdminOrError(req);
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const { name, email, password, phone, role } = body;

    if (!name || !email || !password) {
      return NextResponse.json({ ok: false, error: 'Name, email and password are required' }, { status: 400 });
    }
    if (String(password).trim().length < 8) {
      return NextResponse.json({ ok: false, error: 'Password must be at least 8 characters long.' }, { status: 400 });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const assignedRole = role === 'ADMIN' || role === 'SUPER_ADMIN' ? role : 'AGENT';
    const p = getDbPool();

    if (p) {
      try {
        const passwordHash = await bcrypt.hash(String(password).trim(), 10);
        const res = await p.query(
          `INSERT INTO users (name, email, password_hash, role, phone, active)
           VALUES ($1, $2, $3, $4, $5, true)
           RETURNING id, name, email, role, phone, active, created_at as "createdAt"`,
          [String(name).trim(), cleanEmail, passwordHash, assignedRole, phone ? String(phone).trim() : null]
        );

        return NextResponse.json({ ok: true, data: res.rows[0] }, { status: 201 });
      } catch (dbErr: any) {
        if (dbErr.code === '23505') {
          return NextResponse.json({ ok: false, error: 'An account with this email already exists' }, { status: 400 });
        }
        return NextResponse.json({ ok: false, error: dbErr?.message || 'Database error creating account' }, { status: 500 });
      }
    }

    const added = addTestAgent({ name, email: cleanEmail, role: assignedRole, phone, active: true, password });
    return NextResponse.json({ ok: true, data: added }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Failed to create agent' }, { status: 500 });
  }
}
