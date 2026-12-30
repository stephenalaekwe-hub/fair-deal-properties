import { NextResponse } from 'next/server';
import { getLiveNotificationCounts, markSectionNotificationsSeen } from '@/lib/db';
import { requireStaffOrError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireStaffOrError(req);
  if (auth.error) return auth.error;

  try {
    const user = auth.user;
    const { searchParams } = new URL(req.url);
    const isAgent = user.role === 'AGENT';
    const agentId = isAgent ? user.id : (searchParams.get('agentId') || undefined);
    const userKey = searchParams.get('userKey') || user.id || user.email || agentId || (isAgent ? 'agent' : 'admin');
    const activeSection = searchParams.get('activeSection') || undefined;

    const counts = await getLiveNotificationCounts(agentId, isAgent, userKey, activeSection);
    return NextResponse.json({ ok: true, data: counts });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = await requireStaffOrError(req);
  if (auth.error) return auth.error;

  try {
    const user = auth.user;
    const body = await req.json();
    const section = body.section;
    const isAgent = user.role === 'AGENT';
    const userKey = body.userKey || user.id || user.email || (isAgent ? 'agent' : 'admin');

    if (section) {
      await markSectionNotificationsSeen(userKey, section);
    }

    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
