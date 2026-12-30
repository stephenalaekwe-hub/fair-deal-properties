import { NextResponse } from 'next/server';
import { getDbPool } from '@/lib/db';
import { updateTestAgentStatus } from '@/lib/agentsStore';
import { requireAdminOrError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleStatusUpdate(
  req: Request,
  params: Promise<{ id: string }>
) {
  const auth = await requireAdminOrError(req);
  if (auth.error) return auth.error;

  try {
    const { id } = await params;
    const body = await req.json();
    const active = Boolean(body.active);

    if (!active && (id === auth.user.id || id.toLowerCase() === auth.user.email.toLowerCase())) {
      return NextResponse.json(
        { ok: false, error: 'You cannot deactivate your own active account.' },
        { status: 400 }
      );
    }

    const p = getDbPool();
    if (p) {
      try {
        const result = await p.query(
          `UPDATE users 
           SET active = $2, updated_at = now() 
           WHERE id::text = $1 OR email = $1
           RETURNING id, name, email, role, active`,
          [id, active]
        );

        if (result.rowCount && result.rowCount > 0) {
          return NextResponse.json({
            ok: true,
            data: {
              id,
              active,
              user: result.rows[0],
              message: `Agent account ${active ? 'activated' : 'deactivated'} successfully.`,
            },
          });
        }
        return NextResponse.json(
          { ok: false, error: 'Agent account not found in database.' },
          { status: 404 }
        );
      } catch (dbErr: any) {
        return NextResponse.json(
          { ok: false, error: dbErr?.message || 'Database error updating account status.' },
          { status: 500 }
        );
      }
    }

    // Fallback to in-memory test agents roster
    const testUpdated = updateTestAgentStatus(id, active);
    if (testUpdated) {
      return NextResponse.json({
        ok: true,
        data: {
          id,
          active,
          user: testUpdated,
          message: `Agent account ${active ? 'activated' : 'deactivated'} successfully.`,
        },
      });
    }

    return NextResponse.json(
      { ok: false, error: 'Agent account not found in system.' },
      { status: 404 }
    );
  } catch (err: any) {
    console.error('[fdp:admin:agents:status] Error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to update agent status' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return handleStatusUpdate(req, params);
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return handleStatusUpdate(req, params);
}
