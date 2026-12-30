import { NextResponse } from 'next/server';
import { getScrapedLogsAsync } from '@/lib/scrapedStore';
import { requireAdminOrError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireAdminOrError(req);
  if (auth.error) return auth.error;

  const logs = await getScrapedLogsAsync();
  return NextResponse.json(
    { ok: true, data: logs },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
