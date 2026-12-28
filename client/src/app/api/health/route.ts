import { NextResponse } from 'next/server';
import { getDbPool } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/health - uptime & readiness probe. Discloses nothing sensitive. */
export async function GET() {
  const hasDbUrl = Boolean(process.env.DATABASE_URL);
  let dbConnected = false;

  if (hasDbUrl) {
    try {
      const p = getDbPool();
      if (p) {
        await p.query('SELECT 1');
        dbConnected = true;
      }
    } catch {
      dbConnected = false;
    }
  }

  const hasSesCreds = Boolean(
    (process.env.FDP_SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID) &&
    (process.env.FDP_SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY),
  );

  return NextResponse.json({
    ok: true,
    service: 'fair-deal-properties',
    time: new Date().toISOString(),
    store: hasDbUrl ? 'postgres' : (process.env.FDP_STORE ?? 'file'),
    dbConnected,
    mail: process.env.FDP_MAIL_PROVIDER ?? (hasSesCreds ? 'ses' : 'console'),
    sesRegion: process.env.FDP_SES_REGION || process.env.AWS_REGION || 'eu-west-1',
  });
}
