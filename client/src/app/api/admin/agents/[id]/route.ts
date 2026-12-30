import { NextResponse } from 'next/server';
import { requireAdminOrError } from '@/lib/auth';
import { deleteLiveUser, getDbPool } from '@/lib/db';
import { deleteTestAgent } from '@/lib/agentsStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminOrError(req);
  if (auth.error) return auth.error;

  try {
    const { id } = await params;
    const decodedId = decodeURIComponent(id).trim();

    if (
      decodedId === auth.user.id ||
      decodedId.toLowerCase() === auth.user.email.toLowerCase()
    ) {
      return NextResponse.json(
        { ok: false, error: 'You cannot delete your own active account.' },
        { status: 400 }
      );
    }

    const p = getDbPool();
    if (p) {
      const result = await deleteLiveUser(decodedId);
      if (!result.deleted) {
        const status = result.error?.includes('not found') ? 404 : 400;
        return NextResponse.json({ ok: false, error: result.error || 'Unable to delete account.' }, { status });
      }
      deleteTestAgent(decodedId);
      if (result.user?.email) deleteTestAgent(result.user.email);
      return NextResponse.json({
        ok: true,
        data: {
          id: result.user?.id || decodedId,
          message: 'Account permanently deleted. Access has been revoked immediately.',
        },
      });
    }

    const removed = deleteTestAgent(decodedId);
    if (!removed) {
      return NextResponse.json({ ok: false, error: 'Account not found.' }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      data: { id: decodedId, message: 'Account permanently deleted.' },
    });
  } catch (err: any) {
    console.error('[fdp:admin:agents:delete] Error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to delete agent account.' },
      { status: 500 }
    );
  }
}
