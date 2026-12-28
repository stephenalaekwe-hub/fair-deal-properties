import { createHash, createHmac } from 'node:crypto';
import type { Collection, StoredRecord } from './store';

/**
 * Outbound notification adapter — Amazon SES v2 (eu-west-1) on notify.fdealproperties.com.
 *
 * Implements FDP-IT-06 Parts 2 & 3:
 *  - From:     Fair Deal Properties <no-reply@notify.fdealproperties.com> (never the visitor's email)
 *  - Reply-To: <visitor's email address> so staff replies go directly to the visitor
 *  - To:       verified group address only (info@, inspections@, dpo@ — never dmarc@ or staff mailboxes)
 *  - Subject:  fixed descriptor + reference only (never visitor enquiry body text)
 *  - Auth:     AWS Signature Version 4 via env vars (zero credentials in source control)
 */

export interface Notification {
  to: string;
  replyTo?: string;
  subject: string;
  body: string;
  collection: Collection;
  reference: string;
}

const SUBJECT_LABELS: Record<Collection, string> = {
  contact: 'Consultation Request',
  enquiry: 'Property Listing Enquiry',
  alert: 'Property Alert Registration',
  newsletter: 'Market Intelligence Subscription',
  inspection: 'Physical Inspection Request',
  dsr: 'Data Subject Request (NDPA 2023)',
  snag: 'Site Notice & Grievance (GAID Art. 40)',
};

function extractVisitorEmail(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const p = payload as Record<string, unknown>;
  const raw = p.email ?? p.clientEmail;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed) ? trimmed : undefined;
}

function formatReadableBody(rec: StoredRecord): string {
  const due = rec.dueAt ? `\nResponse Due: ${rec.dueAt.slice(0, 10)}` : '';
  const payload = (rec.payload && typeof rec.payload === 'object')
    ? (rec.payload as Record<string, unknown>)
    : {};

  const summaryLines: string[] = [
    `Reference:    ${rec.reference}`,
    `Type:         ${SUBJECT_LABELS[rec.collection] ?? rec.collection}`,
    `Received:     ${rec.receivedAt}${due}`,
    `Channel:      fdealproperties.com`,
  ];

  if (typeof payload.propertyTitle === 'string' && payload.propertyTitle.trim()) {
    summaryLines.push(`Property:     ${payload.propertyTitle.trim()}`);
  } else if (typeof payload.propertyReference === 'string' && payload.propertyReference.trim()) {
    summaryLines.push(`Property:     ${payload.propertyReference.trim()}`);
  }
  if (typeof payload.propertyPrice === 'string' && payload.propertyPrice.trim()) {
    summaryLines.push(`Listed Price: ${payload.propertyPrice.trim()}`);
  }
  if (typeof payload.name === 'string' && payload.name.trim()) {
    summaryLines.push(`Sender Name:  ${payload.name.trim()}`);
  }
  const visitorEmail = extractVisitorEmail(payload);
  if (visitorEmail) {
    summaryLines.push(`Sender Email: ${visitorEmail}`);
  }
  if (typeof payload.phone === 'string' && payload.phone.trim()) {
    summaryLines.push(`Phone:        ${payload.phone.trim()}`);
  }

  return (
    `${summaryLines.join('\n')}\n\n` +
    `--- RECORDED SUBMISSION DETAILS ---\n` +
    `${JSON.stringify(rec.payload, null, 2)}\n\n` +
    `---\n` +
    `Fair Deal Properties Ltd (RC 9760992) · Automated Notification\n` +
    `Email is a notification only; the authoritative record is stored in the FDP Portal.`
  );
}

export function composeInternalAlert(rec: StoredRecord): Notification {
  const inbox =
    rec.collection === 'dsr' || rec.collection === 'snag'
      ? process.env.FDP_DPO_INBOX ?? 'dpo@fdealproperties.com'
      : rec.collection === 'inspection'
        ? process.env.FDP_INSPECTION_INBOX ?? 'inspections@fdealproperties.com'
        : process.env.FDP_ENQUIRY_INBOX ?? 'info@fdealproperties.com';

  // Fixed descriptor + reference only — never place enquiry body in Subject (FDP-IT-06 s.2.1)
  const label = SUBJECT_LABELS[rec.collection] ?? `${rec.collection} submission`;

  return {
    to: inbox,
    replyTo: extractVisitorEmail(rec.payload),
    subject: `[${rec.reference}] ${label}`,
    body: formatReadableBody(rec),
    collection: rec.collection,
    reference: rec.reference,
  };
}

function sha256Hex(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

/**
 * Sends a transactional email directly via the Amazon SES v2 HTTPS API using AWS SigV4.
 * Region defaults to eu-west-1 per FDP-IT-06 Part Three.
 */
async function sendViaAwsSes(n: Notification): Promise<{ sent: boolean; messageId?: string }> {
  const accessKeyId = (process.env.FDP_SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.FDP_SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || '').trim();
  const sessionToken = (process.env.FDP_SES_SESSION_TOKEN || process.env.AWS_SESSION_TOKEN || '').trim();
  const region = (process.env.FDP_SES_REGION || process.env.AWS_REGION || 'eu-west-1').trim();
  const fromAddress = (
    process.env.FDP_MAIL_FROM || 'Fair Deal Properties <no-reply@notify.fdealproperties.com>'
  ).trim();
  const configSet = (process.env.FDP_SES_CONFIGURATION_SET || '').trim();

  if (!accessKeyId || !secretAccessKey) {
    return { sent: false };
  }

  const host = `email.${region}.amazonaws.com`;
  const canonicalUri = '/v2/email/outbound-emails';
  const endpoint = `https://${host}${canonicalUri}`;

  const sesPayload: Record<string, unknown> = {
    FromEmailAddress: fromAddress,
    Destination: {
      ToAddresses: [n.to],
    },
    Content: {
      Simple: {
        Subject: { Data: n.subject, Charset: 'UTF-8' },
        Body: {
          Text: { Data: n.body, Charset: 'UTF-8' },
        },
      },
    },
  };

  if (n.replyTo) {
    sesPayload.ReplyToAddresses = [n.replyTo];
  }
  if (configSet) {
    sesPayload.ConfigurationSetName = configSet;
  }

  const bodyStr = JSON.stringify(sesPayload);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const service = 'ses';

  const payloadHash = sha256Hex(bodyStr);
  const signedHeaderMap: Record<string, string> = {
    'content-type': 'application/json',
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (sessionToken) {
    signedHeaderMap['x-amz-security-token'] = sessionToken;
  }

  const sortedKeys = Object.keys(signedHeaderMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${signedHeaderMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    'POST',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Amz-Date': amzDate,
    'X-Amz-Content-Sha256': payloadHash,
    Authorization: authorization,
  };
  if (sessionToken) {
    headers['X-Amz-Security-Token'] = sessionToken;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: bodyStr,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`SES v2 HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = (await res.json().catch(() => ({}))) as { MessageId?: string };
  return { sent: true, messageId: data.MessageId };
}

export async function notify(
  n: Notification,
): Promise<{ sent: boolean; provider: string; messageId?: string }> {
  const hasSesCreds = Boolean(
    (process.env.FDP_SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID) &&
    (process.env.FDP_SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY),
  );
  const provider = (process.env.FDP_MAIL_PROVIDER || (hasSesCreds ? 'ses' : 'console')).toLowerCase();

  if (provider === 'ses' && hasSesCreds) {
    try {
      const result = await sendViaAwsSes(n);
      return { sent: result.sent, provider: 'ses', messageId: result.messageId };
    } catch (err: any) {
      // Never block a form submission if SES is still in sandbox or temporarily unreachable;
      // the submission is already durably recorded in PostgreSQL.
      // eslint-disable-next-line no-console
      console.error('[fdp:notify:ses] Delivery failed:', err?.message || err);
      return { sent: false, provider: 'ses' };
    }
  }

  // Default fallback when SES credentials are not yet provisioned
  // eslint-disable-next-line no-console
  console.info('[fdp:notify:console]', n.to, '| Reply-To:', n.replyTo ?? 'none', '|', n.subject);
  return { sent: false, provider: 'console' };
}
