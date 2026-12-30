import { NextResponse } from 'next/server';
import { saveUploadedMedia } from '@/lib/db';
import { requireStaffOrError } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireStaffOrError(req);
  if (auth.error) return auth.error;

  try {
    const formData = await req.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ ok: false, error: 'No image file provided' }, { status: 400 });
    }

    if (file.type.startsWith('video/') || /\.(mp4|mov|avi|mkv|webm|m4v|3gp|wmv|flv)$/i.test(file.name)) {
      return NextResponse.json(
        { ok: false, error: 'Video files cannot be accepted. Physical site and cadastral inspections require verified still photographs (PNG, JPG, WebP) of the boundary, beacon, or survey plan.' },
        { status: 400 }
      );
    }

    if (file.size > 15 * 1024 * 1024) {
      return NextResponse.json(
        { ok: false, error: 'Image exceeds the maximum allowed size of 15MB.' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || 'image/jpeg';
    const base64Data = buffer.toString('base64');
    const mediaUrl = await saveUploadedMedia(mimeType, base64Data, file.name);

    return NextResponse.json({
      ok: true,
      data: {
        url: mediaUrl,
        name: file.name,
        size: file.size,
        mimeType,
      },
    });
  } catch (err: any) {
    console.error('[fdp:upload] Upload processing error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to process image upload' },
      { status: 500 }
    );
  }
}
