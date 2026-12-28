import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { runErasureSweep } from '@/lib/drivers/postgres';
import { auditLog } from '@/lib/audit';
import { getRequestUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function secretsMatch(presented: string | null, expected: string): boolean {
  if (!presented) return false;
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * POST /api/internal/retention-sweep
 *
 * Executes the NDPA 2023 s.24(1)(d) & GAID 2025 Article 21(2) / 49(3) 6-month erasure
 * schedule for unconverted enquiries and expired submission records.
 *
 * Authorised callers:
 *  1. Scheduled cron / AWS EventBridge with `x-fdp-internal-secret` or
 *     `Authorization: Bearer <FDP_INTERNAL_SECRET>` (or `<CRON_SECRET>`)
 *  2. Authenticated SUPER_ADMIN / ADMIN triggering a manual compliance sweep from /admin/compliance
 */
export async function POST(req: Request) {
  const configuredSecret = (process.env.FDP_INTERNAL_SECRET || process.env.CRON_SECRET || '').trim();
  const headerSecret = req.headers.get('x-fdp-internal-secret');
  const authHeader = req.headers.get('authorization') || '';
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : null;

  const isSecretAuthed =
    Boolean(configuredSecret) &&
    (secretsMatch(headerSecret, configuredSecret) || secretsMatch(bearerSecret, configuredSecret));

  const requestUser = isSecretAuthed ? null : getRequestUser(req);
  const isAdminAuthed = Boolean(requestUser && (requestUser.role === 'SUPER_ADMIN' || requestUser.role === 'ADMIN'));

  if (!isSecretAuthed && !isAdminAuthed) {
    if (!configuredSecret && !requestUser) {
      return NextResponse.json(
        { ok: false, error: 'Authentication required. Configure FDP_INTERNAL_SECRET or sign in as Admin.' },
        { status: 401 },
      );
    }
    return NextResponse.json({ ok: false, error: 'Not authorized.' }, { status: 401 });
  }

  const hasPostgres = Boolean(process.env.DATABASE_URL || process.env.FDP_STORE === 'postgres');
  if (!hasPostgres) {
    return NextResponse.json(
      { ok: false, error: 'The retention sweep requires a PostgreSQL database (DATABASE_URL).' },
      { status: 409 },
    );
  }

  try {
    const result = await runErasureSweep();

    try {
      auditLog({
        event: 'retention.sweep',
        reference: `SWEEP-${new Date().toISOString().slice(0, 10)}`,
        lawfulBasis: 'legal-obligation',
        retentionMonths: 0,
        retentionBasis:
          'NDPA 2023 s.24(1)(d) storage limitation; GAID 2025 Art 21(2) & Art 49(3) six-month default.',
      });
    } catch (auditErr: any) {
      console.warn('[fdp:retention-sweep] Audit log warning:', auditErr?.message || auditErr);
    }

    return NextResponse.json({
      ok: true,
      data: {
        ...result,
        ranAt: new Date().toISOString(),
        triggeredBy: isSecretAuthed ? 'scheduler' : (requestUser?.email || 'admin'),
      },
    });
  } catch (err: any) {
    console.error('[fdp:retention-sweep] Error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Retention sweep failed.' },
      { status: 500 },
    );
  }
}
