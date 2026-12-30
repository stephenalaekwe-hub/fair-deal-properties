import { NextResponse } from 'next/server';
import { getLiveInspections } from '@/lib/db';
import { requireStaffOrError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireStaffOrError(req);
  if (auth.error) return auth.error;

  const { searchParams } = new URL(req.url);
  const agentId = auth.user.role === 'AGENT' ? auth.user.id : (searchParams.get('agentId') || undefined);
  const inspections = await getLiveInspections(agentId);
  return NextResponse.json({ ok: true, data: inspections });
}
