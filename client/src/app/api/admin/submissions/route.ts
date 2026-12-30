import { NextResponse } from 'next/server';
import { getLiveSubmissions } from '@/lib/db';
import { requireStaffOrError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireStaffOrError(req);
  if (auth.error) return auth.error;

  const { searchParams } = new URL(req.url);
  const collection = searchParams.get('collection') || undefined;
  const agentId = auth.user.role === 'AGENT' ? auth.user.id : (searchParams.get('agentId') || undefined);
  const submissions = await getLiveSubmissions(collection, agentId);
  return NextResponse.json({ ok: true, data: submissions });
}
