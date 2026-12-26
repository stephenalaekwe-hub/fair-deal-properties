import { NextResponse } from 'next/server';
import { record } from '@/lib/store';
import { composeInternalAlert, notify } from '@/lib/notify';
import { auditLog } from '@/lib/audit';
import { RETENTION } from '@/lib/retention';
import { inspectionPipeline } from '@/data/pipeline';
import { getDbPool, ensureSchemaColumns } from '@/lib/db';

import { sanitizePhone, isValidPhone, sanitizeName, isValidEmail } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const name = sanitizeName((body.clientName || body.name || 'Prospective Client').trim());
    const email = (body.clientEmail || body.email || '').trim().toLowerCase();
    const phone = sanitizePhone((body.clientPhone || body.phone || '').trim());
    const propertyTitle = (body.propertyTitle || body.propertyReference || 'Property Inspection Request').trim();
    const propertyLocation = (body.propertyLocation || body.location || 'Abuja FCT').trim();
    const notes = body.notes || '';
    const preferredDate = body.preferredDate || '';
    const reportUrl = (body.reportUrl || body.sitePhotoUrl || '').trim();

    if (!email && !phone) {
      return NextResponse.json(
        { ok: false, error: 'Email or phone number is required to book an inspection.' },
        { status: 400 }
      );
    }

    if (email && !isValidEmail(email)) {
      return NextResponse.json(
        { ok: false, error: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    if (phone && !isValidPhone(phone)) {
      return NextResponse.json(
        { ok: false, error: 'Phone number must contain only numbers (7 to 16 digits, e.g. 08012345678 or +2348012345678).' },
        { status: 400 }
      );
    }

    const payload = {
      name,
      email,
      phone,
      propertyReference: propertyTitle,
      propertyLocation,
      location: propertyLocation,
      preferredDate,
      notes,
      reportUrl,
      source: 'web_inspection_request',
    };

    const rec = await record('inspection', payload, {
      userAgent: req.headers.get('user-agent'),
    });

    try {
      auditLog({
        event: 'inspection.requested',
        reference: rec.reference,
        lawfulBasis: 'contract',
        retentionMonths: RETENTION['inspection']?.months ?? 12,
        retentionBasis: RETENTION['inspection']?.basis ?? 'NDPA 2023 s.24',
      });
    } catch (auditErr: any) {
      console.warn('[fdp:inspections] Audit warning:', auditErr?.message || auditErr);
    }

    try {
      await notify(composeInternalAlert(rec));
    } catch (notifyErr: any) {
      console.warn('[fdp:inspections] Notify warning:', notifyErr?.message || notifyErr);
    }

    try {
      const p = getDbPool();
      if (p) {
        await ensureSchemaColumns(p);
        await p.query(
          `INSERT INTO inspections (reference, client_name, client_email, client_phone, property_title, property_location, stage, notes, report_url)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (reference) DO NOTHING`,
          [
            rec.reference,
            name,
            email,
            phone,
            propertyTitle,
            propertyLocation,
            1,
            notes,
            reportUrl || null,
          ]
        );
      }
    } catch (err: any) {
      console.warn('[fdp:inspections] DB insert warning:', err?.message || err);
    }

    return NextResponse.json({
      ok: true,
      data: {
        reference: rec.reference,
        receivedAt: rec.receivedAt,
        stage: 1,
        stageName: inspectionPipeline[0]?.t || 'Request Received',
        trackingUrl: `/inspections?ref=${rec.reference}`,
        message:
          'Your inspection request has been logged and a reference issued. Scope and fee will be '
          + 'confirmed in writing before any officer is assigned. Track progress with the reference above.',
      },
    }, { status: 201 });
  } catch (err: any) {
    console.error('[fdp:inspections:request] Error processing inspection:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'Failed to submit inspection request.' },
      { status: 500 }
    );
  }
}
