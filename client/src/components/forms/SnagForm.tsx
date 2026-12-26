'use client';

import { useState } from 'react';
import { isValidEmail, sanitizeName } from '@/lib/validation';

const CATEGORIES = [
  { id: 'data-protection', label: 'Data protection or privacy' },
  { id: 'listing-accuracy', label: 'Accuracy of a listing' },
  { id: 'conduct', label: 'Conduct of a member of the firm' },
  { id: 'service-quality', label: 'Quality of service' },
  { id: 'fees', label: 'Fees or billing' },
  { id: 'other', label: 'Something else' },
];

/**
 * Site notice and grievance, GAID 2025 Article 40.
 *
 * Anonymous submission is offered deliberately. A grievance mechanism that requires
 * the complainant to identify themselves to the party complained of is not an
 * accessible one.
 */
export default function SnagForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [result, setResult] = useState<{ reference: string; responseDueAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [anonymous, setAnonymous] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState('sending');
    setError('');
    setFieldErrors({});
    const fd = new FormData(e.currentTarget);

    const rawName = String(fd.get('name') ?? '').trim();
    const cleanName = anonymous || !rawName ? undefined : sanitizeName(rawName).trim();
    const cleanEmail = String(fd.get('email') ?? '').trim();
    const cleanSubject = String(fd.get('subject') ?? '').trim();
    const cleanDetails = String(fd.get('details') ?? '').trim();

    if (!anonymous && rawName && (!cleanName || cleanName.length < 2)) {
      setError('Please enter a valid full name (at least 2 letters), or tick the anonymous option.');
      setState('error');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError('Please provide a valid email address so we can respond to your notice.');
      setState('error');
      return;
    }
    if (!cleanSubject || cleanSubject.length < 3) {
      setError('Please enter a subject (at least 3 characters).');
      setState('error');
      return;
    }
    if (!cleanDetails || cleanDetails.length < 10) {
      setError('Please describe what happened in at least 10 characters.');
      setState('error');
      return;
    }

    try {
      const res = await fetch('/api/snag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          category: String(fd.get('category') ?? 'other'),
          subject: cleanSubject,
          details: cleanDetails,
          anonymous,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error ?? 'Your notice could not be submitted. Please try again.');
        setFieldErrors(json.fieldErrors ?? {});
        setState('error');
        return;
      }
      setResult({ reference: json.data.reference, responseDueAt: json.data.responseDueAt });
      setState('done');
    } catch {
      setError('We could not reach the server. Please try again, or email info@fdealproperties.com.');
      setState('error');
    }
  }

  if (state === 'done' && result) {
    return (
      <div className="form-success" style={{ display: 'block', padding: '1.75rem', borderRadius: 'var(--radius-md)' }}>
        <h4 style={{ color: 'var(--forest)', fontSize: '1.3rem', marginBottom: '.75rem' }}>✓ Site Notice Logged</h4>

        <div style={{
          background: '#ecfdf5',
          border: '1px solid #a7f3d0',
          borderRadius: 'var(--radius-sm)',
          padding: '10px 14px',
          color: '#065f46',
          fontSize: '12.5px',
          fontWeight: 600,
          marginBottom: '1rem',
          lineHeight: 1.5,
        }}>
          📌 <strong>Please copy your tracking reference below:</strong> Quote this reference to track resolution progress.
        </div>

        <div style={{
          background: 'var(--cream)',
          border: '1px solid var(--border-light)',
          borderRadius: 'var(--radius-sm)',
          padding: '.75rem 1.25rem',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '.75rem',
          marginBottom: '1rem',
          flexWrap: 'wrap',
        }}>
          <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--forest)', fontWeight: 700 }}>
            Tracking Reference: <strong>{result.reference}</strong>
          </span>
          <button
            type="button"
            onClick={async () => {
              if (!result?.reference) return;
              try {
                if (navigator?.clipboard?.writeText) {
                  await navigator.clipboard.writeText(result.reference);
                } else {
                  const ta = document.createElement('textarea');
                  ta.value = result.reference;
                  document.body.appendChild(ta);
                  ta.select();
                  document.execCommand('copy');
                  document.body.removeChild(ta);
                }
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              } catch (err) {
                console.warn(err);
              }
            }}
            style={{
              background: copied ? 'var(--forest)' : '#ffffff',
              color: copied ? '#ffffff' : 'var(--forest)',
              border: '1px solid var(--forest)',
              borderRadius: '4px',
              padding: '5px 12px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            {copied ? '✓ Copied!' : '📋 Copy Code'}
          </button>
        </div>

        <p className="body-sm">
          We will acknowledge within 5 business days and respond by{' '}
          <strong>{new Date(result.responseDueAt).toLocaleDateString('en-GB', {
            day: '2-digit', month: 'long', year: 'numeric',
          })}</strong>. Nothing you have raised here affects any service you receive from the firm.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      <label className="form-check" style={{ marginBottom: '1rem' }}>
        <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
        <span>
          Submit without giving my name. We still need an email address so that we can respond, but
          your name will not be recorded against the notice.
        </span>
      </label>

      {!anonymous && (
        <div className="form-row">
          <label htmlFor="s-name">Full name (Optional)</label>
          <input id="s-name" name="name" type="text" minLength={2} autoComplete="name" />
        </div>
      )}

      <div className="form-row">
        <label htmlFor="s-email">Email *</label>
        <input id="s-email" name="email" type="email" required autoComplete="email" />
      </div>

      <div className="form-row">
        <label htmlFor="s-cat">What does this concern? *</label>
        <select id="s-cat" name="category" defaultValue="other" required>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </div>

      <div className="form-row">
        <label htmlFor="s-subject">Subject *</label>
        <input id="s-subject" name="subject" type="text" required minLength={3} />
      </div>

      <div className="form-row">
        <label htmlFor="s-details">Tell us what happened *</label>
        <textarea id="s-details" name="details" rows={5} required minLength={10} />
      </div>

      {state === 'error' && (
        <div role="alert" style={{ marginTop: '1rem' }}>
          <p className="form-error">{error}</p>
          {Object.entries(fieldErrors).map(([k, v]) => (
            <p key={k} className="form-error" style={{ fontSize: '.8rem' }}>{k}: {v.join('; ')}</p>
          ))}
        </div>
      )}

      <button className="btn btn-primary btn-lg" disabled={state === 'sending'}
              style={{ marginTop: '1.5rem' }} type="submit">
        {state === 'sending' ? 'Submitting…' : 'Submit Notice'}
      </button>
    </form>
  );
}
