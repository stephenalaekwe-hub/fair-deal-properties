import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getDbPool } from '@/lib/db';
import { updateTestAgentPassword } from '@/lib/agentsStore';
import { requireAdminOrError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminOrError(req);
  if (auth.error) return auth.error;

  try {
    const { id } = await params;
    const body = await req.json();
    const { password, email } = body;

    if (!password || String(password).trim().length < 8) {
      return NextResponse.json(
        { ok: false, error: 'Password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    const cleanPassword = String(password).trim();
    const passwordHash = await bcrypt.hash(cleanPassword, 10);

    const p = getDbPool();
    if (p) {
      const res = await p.query(
        `UPDATE users
         SET password_hash = $2
         WHERE id::text = $1 OR LOWER(email) = LOWER($3)`,
        [id, passwordHash, email || id]
      );
      if (!res.rowCount) {
        return NextResponse.json({ ok: false, error: 'Account not found in database.' }, { status: 404 });
      }
      return NextResponse.json({
        ok: true,
        data: { id, message: 'Password updated successfully.' },
      });
    }

    updateTestAgentPassword(id, cleanPassword);
    if (email) updateTestAgentPassword(String(email), cleanPassword);

    return NextResponse.json({
      ok: true,
      data: { id, message: 'Password updated successfully.' },
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to reset password' },
      { status: 500 }
    );
  }
}

