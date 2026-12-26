'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import LegacyWidgets from '@/components/LegacyWidgets';
import { fetchApi } from '@/lib/api';
import CurrencyToggle from '@/components/CurrencyToggle';
import { useCurrency } from '@/components/CurrencyProvider';
import { sanitizePhone, isValidPhone, sanitizeName, isValidEmail } from '@/lib/validation';
import { listings as defaultListings, type Listing } from '@/data/listings';
import { parseImageUrls } from '@/components/ImageUpload';

export default function MarketplaceContent() {
  const { formatPrice, currency } = useCurrency();
  const [customListings, setCustomListings] = useState<Listing[]>([]);
  const [detailListing, setDetailListing] = useState<Listing | null>(null);
  const [detailPhotoIdx, setDetailPhotoIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submissionRef, setSubmissionRef] = useState('');
  const [copiedRef, setCopiedRef] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [alertSubmitting, setAlertSubmitting] = useState(false);
  const [alertRef, setAlertRef] = useState('');
  const [alertError, setAlertError] = useState('');

  const handleCopyRef = async () => {
    const refToCopy = submissionRef || document.getElementById('modal-ref-val')?.textContent || '';
    if (!refToCopy) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(refToCopy);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = refToCopy;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2500);
    } catch (err) {
      console.warn('Could not copy to clipboard:', err);
    }
  };

  const initialEnquiryValues = {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    preferredDate: '',
    buyerType: 'Local buyer (Nigeria-based)',
    financing: 'Full cash purchase',
    message: '',
  };
  const [enquiryValues, setEnquiryValues] = useState(initialEnquiryValues);
  const [enquiryDraftRestored, setEnquiryDraftRestored] = useState(false);

  const [hutuPhase, setHutuPhase] = useState<'all' | 'phase-3' | 'phase-2' | 'phase-1' | 'phase-5'>('phase-3');
  const [hutuCategory, setHutuCategory] = useState<'all' | 'apartment' | 'block' | 'land'>('all');

  const isHutuVisible = (phase: 'phase-1' | 'phase-2' | 'phase-3' | 'phase-5', cat: 'apartment' | 'block' | 'land') => {
    const matchPhase = hutuPhase === 'all' || hutuPhase === phase;
    const matchCat = hutuCategory === 'all' || hutuCategory === cat;
    return matchPhase && matchCat;
  };

  const HUTU_ITEMS = [
    // Phase I: 2 Apartments
    { phase: 'phase-1', cat: 'apartment' },
    { phase: 'phase-1', cat: 'apartment' },
    // Phase II: 6 Serviced Estate Lands
    { phase: 'phase-2', cat: 'land' },
    { phase: 'phase-2', cat: 'land' },
    { phase: 'phase-2', cat: 'land' },
    { phase: 'phase-2', cat: 'land' },
    { phase: 'phase-2', cat: 'land' },
    { phase: 'phase-2', cat: 'land' },
    // Phase III: 3 Apartments, 3 Whole Blocks, 6 Estate Lands
    { phase: 'phase-3', cat: 'apartment' },
    { phase: 'phase-3', cat: 'apartment' },
    { phase: 'phase-3', cat: 'apartment' },
    { phase: 'phase-3', cat: 'block' },
    { phase: 'phase-3', cat: 'block' },
    { phase: 'phase-3', cat: 'block' },
    { phase: 'phase-3', cat: 'land' },
    { phase: 'phase-3', cat: 'land' },
    { phase: 'phase-3', cat: 'land' },
    { phase: 'phase-3', cat: 'land' },
    { phase: 'phase-3', cat: 'land' },
    { phase: 'phase-3', cat: 'land' },
    // Phase V (Phase 5): 5 Serviced Estate Lands
    { phase: 'phase-5', cat: 'land' },
    { phase: 'phase-5', cat: 'land' },
    { phase: 'phase-5', cat: 'land' },
    { phase: 'phase-5', cat: 'land' },
    { phase: 'phase-5', cat: 'land' },
  ];
  const visibleHutuCount = HUTU_ITEMS.filter(
    (item) =>
      (hutuPhase === 'all' || item.phase === hutuPhase) &&
      (hutuCategory === 'all' || item.cat === hutuCategory)
  ).length;

  useEffect(() => {
    let active = true;
    const defaultSlugSet = new Set(defaultListings.map((l) => l.slug));

    // Tag static cards with their canonical slug on mount
    const mainGridCards = document.querySelectorAll<HTMLElement>('#opp-grid > .opp-card:not([data-custom-card="true"])');
    mainGridCards.forEach((card, idx) => {
      if (defaultListings[idx] && !card.dataset.slug) {
        card.dataset.slug = defaultListings[idx].slug;
      }
    });

    const hutuGridCards = document.querySelectorAll<HTMLElement>('#hutu-unified-grid > .opp-card');
    hutuGridCards.forEach((card, idx) => {
      const seed = defaultListings[10 + idx];
      if (seed && !card.dataset.slug) {
        card.dataset.slug = seed.slug;
      }
    });

    const syncLiveListings = async () => {
      const res = await fetchApi('/listings?pageSize=200');
      if (!active || !res.ok || !res.data) return;
      const liveArr: Listing[] = (res.data as any).listings || [];
      const custom = liveArr.filter((l) => l.isCustom || !defaultSlugSet.has(l.slug));
      setCustomListings(custom);

      const liveBySlug = new Map<string, Listing>();
      for (const l of liveArr) {
        liveBySlug.set(l.slug, l);
      }

      const allStaticCards = document.querySelectorAll<HTMLElement>('.opp-card[data-slug]');
      allStaticCards.forEach((card) => {
        const slug = card.dataset.slug;
        if (!slug) return;
        const live = liveBySlug.get(slug);
        if (!live) {
          card.style.display = 'none';
          card.dataset.deleted = 'true';
          return;
        }
        delete card.dataset.deleted;

        if (live.priceMillionsNGN !== null && live.priceMillionsNGN !== undefined) {
          card.dataset.price = String(live.priceMillionsNGN);
        }
        if (live.source) card.dataset.source = live.source;
        if (live.propertyType) card.dataset.type = live.propertyType;
        if (live.city) card.dataset.city = live.city;

        const photos = parseImageUrls(live.image);
        const primaryPhoto = photos[0] || '/assets/illustrations/i2.svg';
        const img = card.querySelector<HTMLImageElement>('.opp-media img');
        if (img && primaryPhoto) {
          img.src = primaryPhoto;
          img.alt = live.title || img.alt;
          img.onerror = () => {
            if (img.src && !img.src.endsWith('/assets/illustrations/i2.svg')) {
              img.src = '/assets/illustrations/i2.svg';
            }
          };
          if (!primaryPhoto.startsWith('/assets/illustrations/')) {
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.objectFit = 'cover';
          }
        }

        const mediaBox = card.querySelector<HTMLElement>('.opp-media');
        if (mediaBox) {
          mediaBox.style.cursor = 'pointer';
          mediaBox.title = 'Click to view full property details & photo gallery';
          mediaBox.onclick = () => {
            setDetailListing(live);
            setDetailPhotoIdx(0);
          };
          let photoCountBadge = mediaBox.querySelector<HTMLElement>('.opp-photo-count-badge');
          if (photos.length > 1) {
            if (!photoCountBadge) {
              photoCountBadge = document.createElement('span');
              photoCountBadge.className = 'img-badge opp-photo-count-badge';
              photoCountBadge.style.background = 'rgba(13,43,30,0.88)';
              photoCountBadge.style.color = '#ffffff';
              photoCountBadge.style.borderColor = 'var(--gold)';
              mediaBox.querySelector('.opp-media-top > div:last-child')?.appendChild(photoCountBadge);
            }
            photoCountBadge.textContent = `📷 ${photos.length} Photos`;
          } else if (photoCountBadge) {
            photoCountBadge.remove();
          }
        }

        const ttl = card.querySelector<HTMLElement>('.opp-media-ttl');
        if (ttl && live.title) ttl.textContent = live.title;

        const sub = card.querySelector<HTMLElement>('.opp-media-sub');
        if (sub && live.subtitle) sub.textContent = live.subtitle;

        const metaRows = card.querySelectorAll<HTMLElement>('.opp-meta-row');
        const setRowTextAfterSvg = (rowEl: HTMLElement | undefined, text?: string) => {
          if (!rowEl || !text) return;
          const svg = rowEl.querySelector('svg');
          if (svg) {
            while (svg.nextSibling) {
              rowEl.removeChild(svg.nextSibling);
            }
            rowEl.appendChild(document.createTextNode(text));
          } else {
            rowEl.textContent = text;
          }
        };
        setRowTextAfterSvg(metaRows[0], live.location);
        setRowTextAfterSvg(metaRows[1], live.specification);

        const desc = card.querySelector<HTMLElement>('.opp-desc');
        if (desc && live.description) desc.textContent = live.description;

        const priceEl = card.querySelector<HTMLElement>('.opp-price');
        if (priceEl && live.priceDisplay) {
          priceEl.dataset.original = live.priceDisplay;
          priceEl.textContent = formatPrice(live.priceMillionsNGN, live.priceDisplay);
        }

        const enquireBtn = card.querySelector<HTMLButtonElement>('.opp-enquire-btn');
        if (enquireBtn) {
          enquireBtn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof window !== 'undefined' && typeof window.openEnquiry === 'function') {
              window.openEnquiry(live.title, live.priceDisplay, live.verificationStatus || 'FDP Verified');
            }
          };

          const btnParent = enquireBtn.parentElement;
          if (btnParent && !btnParent.querySelector('.opp-inspect-link-btn')) {
            const inspectBtn = document.createElement('a');
            inspectBtn.className = 'opp-inspect-link-btn';
            inspectBtn.href = `/inspections?property=${encodeURIComponent(live.title)}&location=${encodeURIComponent(live.location || live.city || 'Abuja FCT - within city')}`;
            inspectBtn.textContent = 'Inspect';
            inspectBtn.title = 'Request an independent physical inspection on this property';
            btnParent.insertBefore(inspectBtn, enquireBtn);
          }
        }
      });
    };

    syncLiveListings();
    return () => {
      active = false;
    };
  }, [currency]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('fdp_marketplace_enquiry_draft');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed) {
          setEnquiryValues((prev) => ({ ...prev, ...parsed }));
          const hasContent = Object.values(parsed).some((v) => typeof v === 'string' && v.trim() !== '');
          if (hasContent) setEnquiryDraftRestored(true);
        }
      }
    } catch { }
  }, []);

  useEffect(() => {
    try {
      const hasContent = Object.values(enquiryValues).some((v) => v.trim() !== '');
      if (hasContent) {
        sessionStorage.setItem('fdp_marketplace_enquiry_draft', JSON.stringify(enquiryValues));
      }
    } catch { }
  }, [enquiryValues]);

  const handleEnquiryChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    let val = value;
    if (name === 'phone') {
      val = sanitizePhone(value);
    } else if (name === 'firstName' || name === 'lastName') {
      val = sanitizeName(value);
    }
    setEnquiryValues((prev) => ({ ...prev, [name]: val }));
  };

  const clearEnquiryDraft = () => {
    try {
      sessionStorage.removeItem('fdp_marketplace_enquiry_draft');
    } catch { }
    setEnquiryValues(initialEnquiryValues);
    setEnquiryDraftRestored(false);
  };

  const handleSelectSource = (src: string) => {
    const tabBtn = document.querySelector(`.src-tab[data-source="${src}"]`) as HTMLElement | null;
    if (typeof window !== 'undefined' && typeof window.switchSource === 'function') {
      window.switchSource(src, tabBtn);
    }
    const listingsAnchor = document.getElementById('marketplace-listings') || document.getElementById('source-tabs');
    if (listingsAnchor) {
      listingsAnchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleAlertSubmit = async () => {
    const emailEl = document.getElementById('alert-email') as HTMLInputElement | null;
    const typeEl = document.getElementById('alert-type') as HTMLSelectElement | null;
    const budgetEl = document.getElementById('alert-budget') as HTMLSelectElement | null;
    const email = emailEl?.value.trim() || '';
    setAlertError('');
    if (!email || !isValidEmail(email)) {
      setAlertError('Please enter a valid email address to activate your property alert.');
      emailEl?.focus();
      return;
    }
    setAlertSubmitting(true);
    try {
      const res = await fetchApi('/submissions/alert', {
        method: 'POST',
        body: JSON.stringify({
          email,
          propertyType: typeEl?.value || 'All Types',
          budgetRange: budgetEl?.value || '',
          payload: {
            email,
            propertyType: typeEl?.value || 'All Types',
            budgetRange: budgetEl?.value || '',
          },
        }),
      });
      if (res && res.ok && res.data) {
        const ref = (res.data as any).reference || 'FDP-ALT-SAVED';
        setAlertRef(ref);
        const formEl = document.getElementById('alert-form');
        const successEl = document.getElementById('alert-success');
        if (formEl) formEl.style.display = 'none';
        if (successEl) successEl.style.display = 'block';
      } else {
        setAlertError(res?.error || 'Could not activate property alert right now. Please try again.');
      }
    } catch (err) {
      console.error('Alert submit error:', err);
      setAlertError('Unable to reach the server. Please check your connection and try again.');
    } finally {
      setAlertSubmitting(false);
    }
  };

  const handleEnquirySubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError('');

    const form = e.currentTarget;

    const first = enquiryValues.firstName.trim();
    const last = enquiryValues.lastName.trim();
    const cleanEmail = enquiryValues.email.trim();
    const cleanPhone = sanitizePhone(enquiryValues.phone);

    if (!first || first.length < 2) {
      setSubmitError('Please enter a valid first name (at least 2 letters).');
      setSubmitting(false);
      return;
    }
    if (!last || last.length < 2) {
      setSubmitError('Please enter a valid last name (at least 2 letters).');
      setSubmitting(false);
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setSubmitError('Please enter a valid email address so our advisor can reply.');
      setSubmitting(false);
      return;
    }
    if (!isValidPhone(cleanPhone)) {
      setSubmitError('Phone / WhatsApp must contain 7 to 16 digits (e.g. 08012345678 or +2348012345678).');
      setSubmitting(false);
      return;
    }

    const fullName = `${first} ${last}`.trim() || 'Prospective Buyer';
    const email = cleanEmail;
    const phone = cleanPhone;
    const buyerType = enquiryValues.buyerType;
    const financing = enquiryValues.financing;
    const message = enquiryValues.message.trim();

    const titleEl = document.getElementById('modal-title');
    const priceEl = document.getElementById('modal-price');
    const sourceEl = document.getElementById('modal-source');

    const propertyTitle = titleEl?.textContent || 'Marketplace Property';
    const propertyPrice = priceEl?.textContent || '';
    const propertySource = sourceEl?.textContent || '';

    const payload = {
      name: fullName,
      fullName,
      email,
      phone,
      preferredDate: enquiryValues.preferredDate || undefined,
      propertyTitle,
      propertyPrice,
      propertySource,
      buyerType,
      financing,
      message,
    };

    try {
      const res = await fetchApi('/submissions/enquiry', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (res && res.ok && res.data) {
        const ref = res.data.reference || 'FDP-ENQ-LOGGED';
        setSubmissionRef(ref);
        const successEl = document.getElementById('modal-success');
        const refValEl = document.getElementById('modal-ref-val');
        if (refValEl) {
          refValEl.textContent = ref;
        }
        form.style.display = 'none';
        if (successEl) successEl.style.display = 'block';
        clearEnquiryDraft();
      } else {
        setSubmitError(res?.error || 'Failed to submit enquiry. Please try again.');
      }
    } catch (err) {
      console.error('Enquiry submission error:', err);
      setSubmitError('Unable to reach backend server. Please verify network and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (typeof window !== 'undefined' && typeof window.closeEnquiry === 'function') {
          window.closeEnquiry();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = '';
        document.documentElement.style.overflow = '';
      }
    };
  }, []);

  return (
    <>
      <LegacyWidgets init={'marketplace'} />


      {/* ── PAGE HERO ── */}
      <section style={{ background: 'var(--forest)', padding: 'clamp(3.5rem,6vw,5.75rem) 0 0', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', inset: '0', backgroundImage: 'url(\'data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fillRule=\'evenodd\'%3E%3Cg fill=\'%23c9a84c\' fillOpacity=\'0.04\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E\')', pointerEvents: 'none' }}></div>
        <div className="container" style={{ position: 'relative', zIndex: '1' }}>
          <div className="eyebrow" style={{ color: 'rgba(201,168,76,.8)' }}>The FDP Marketplace</div>
          <h1 style={{ color: 'var(--white)', fontSize: 'clamp(2.1rem,4.6vw,4.35rem)', fontWeight: '300', maxWidth: '820px', marginBottom: '1.1rem', lineHeight: '1.08' }}>We list nothing we have<br />not <em style={{ color: 'var(--gold-light)', fontStyle: 'italic' }}>independently verified.</em></h1>
          <p style={{ color: 'rgba(255,255,255,.65)', fontSize: 'clamp(.95rem,1.15vw,1.05rem)', maxWidth: '620px', lineHeight: '1.72', marginBottom: 'clamp(1.75rem,3vw,2.5rem)', fontWeight: '300' }}>Opportunities from Fair Deal Properties and from vetted developers, alongside stock already enlisted by MREIF, Family Homes Funds, the Federal Housing Authority, FMBN and licensed PMIs. Each listing states what has been verified, by whom, and on what date. Where something has not been verified, we say so.</p>

          {/* ── SMART SEARCH BAR ── */}
          <div className="opp-search-bar">
            <div className="opp-search-field">
              <svg style={{ width: '16px', height: '16px', stroke: 'var(--ink-muted)', fill: 'none', strokeWidth: '2', flexShrink: '0' }} viewBox="0 0 24 24"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg>
              <input type="text" id="opp-search" placeholder="Search by location, type, price…" onInput={(event) => { window.oppFilter() }} style={{ border: 'none', outline: 'none', fontFamily: 'var(--font-body)', fontSize: '14px', color: 'var(--ink)', width: '100%', background: 'transparent' }} />
            </div>
            <select id="opp-city" className="opp-search-select" onChange={(event) => { window.oppFilter() }}>
              <option value="">All Cities</option>
              <option value="abuja">Abuja</option>
              <option value="lagos">Lagos</option>
              <option value="portharcourt">Port Harcourt</option>
              <option value="ogun">Ogun State</option>
              <option value="nationwide">Nationwide</option>
            </select>
            <select id="opp-budget" className="opp-search-select" onChange={(event) => { window.oppFilter() }}>
              <option value="">Any Budget</option>
              <option value="0-30">Under ₦30M</option>
              <option value="30-100">₦30M - ₦100M</option>
              <option value="100-300">₦100M - ₦300M</option>
              <option value="300-1000">₦300M - ₦1B</option>
              <option value="1000+">Above ₦1B</option>
            </select>
            <button onClick={(event) => { window.oppFilter() }} style={{ background: 'var(--forest)', color: 'var(--white)', border: 'none', padding: '12px 24px', borderRadius: 'var(--radius-sm)', fontFamily: 'var(--font-body)', fontSize: '13px', fontWeight: '600', cursor: 'pointer', whiteSpace: 'nowrap', letterSpacing: '.04em', transition: 'background .2s' }} onMouseOver={(event) => { event.currentTarget.style.background = 'var(--forest-light)' }} onMouseOut={(event) => { event.currentTarget.style.background = 'var(--forest)' }}>Search →</button>
          </div>
        </div>

        {/* Source tabs anchored to bottom of hero */}
        <div style={{ background: 'rgba(0,0,0,.2)', marginTop: 'clamp(2rem,3.5vw,3rem)', borderTop: '1px solid rgba(255,255,255,.08)' }}>
          <div className="container">
            <div style={{ display: 'flex', gap: '0', overflowX: 'auto', scrollbarWidth: 'none' }} id="source-tabs">
              <button className="src-tab active" data-source="all" onClick={(event) => { window.switchSource('all', event.currentTarget) }}>All Sources</button>
              <button className="src-tab" data-source="fdp" onClick={(event) => { window.switchSource('fdp', event.currentTarget) }}>FDP Direct</button>
              <button className="src-tab" data-source="mreif" onClick={(event) => { window.switchSource('mreif', event.currentTarget) }}>MREIF</button>
              <button className="src-tab" data-source="fhf" onClick={(event) => { window.switchSource('fhf', event.currentTarget) }}>Family Homes Fund</button>
              <button className="src-tab" data-source="fha" onClick={(event) => { window.switchSource('fha', event.currentTarget) }}>FHA</button>
              <button className="src-tab" data-source="fmbn" onClick={(event) => { window.switchSource('fmbn', event.currentTarget) }}>FMBN</button>
              <button className="src-tab" data-source="pmi" onClick={(event) => { window.switchSource('pmi', event.currentTarget) }}>PMIs</button>
              <button className="src-tab" data-source="developer" onClick={(event) => { window.switchSource('developer', event.currentTarget) }}>Developers</button>
              <button className="src-tab" data-source="offmarket" onClick={(event) => { window.switchSource('offmarket', event.currentTarget) }}>Off-Market ✦</button>
            </div>
          </div>
        </div>
      </section>

      {/* ── MAIN MARKETPLACE BODY ── */}
      <section id="marketplace-listings" style={{ background: 'var(--cream)', padding: '3rem 0 6rem' }}>
        <div className="container">

          <div className="img-band h-sm"><img src="/assets/illustrations/i0.svg" alt="What we list, we have inspected. What we have not, we say so." loading="lazy" /><div className="img-cap"><div className="img-cap-l">Verified Opportunities</div><div className="img-cap-t">What we list, we have inspected. What we have not, we say so.</div></div></div>
          <div style={{ height: '2rem' }}></div>
          {/* Filter + Sort Bar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', marginBottom: '2rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '11px', letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--ink-muted)', marginRight: '.25rem' }}>Filter:</span>
              <button className="pill-filter active" onClick={(event) => { window.oppTypeFilter('all', event.currentTarget) }}>All Types</button>
              <button className="pill-filter" onClick={(event) => { window.oppTypeFilter('residential', event.currentTarget) }}>Residential</button>
              <button className="pill-filter" onClick={(event) => { window.oppTypeFilter('commercial', event.currentTarget) }}>Commercial</button>
              <button className="pill-filter" onClick={(event) => { window.oppTypeFilter('land', event.currentTarget) }}>Land</button>
              <button className="pill-filter" onClick={(event) => { window.oppTypeFilter('affordable', event.currentTarget) }}>Affordable Housing</button>
              <button className="pill-filter" onClick={(event) => { window.oppTypeFilter('offplan', event.currentTarget) }}>Off-Plan</button>
              <button className="pill-filter" onClick={(event) => { window.oppTypeFilter('diaspora', event.currentTarget) }}>Diaspora Friendly</button>
              <button className="pill-filter" onClick={(event) => { window.oppTypeFilter('mortgage', event.currentTarget) }}>Mortgage Available</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <CurrencyToggle variant="pills" />
              <span id="opp-count" style={{ fontSize: '12px', color: 'var(--ink-muted)', whiteSpace: 'nowrap' }}>Showing all listings</span>
              <select id="opp-sort" onChange={(event) => { window.oppSort() }} style={{ fontFamily: 'var(--font-body)', fontSize: '12px', color: 'var(--ink-soft)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '6px 12px', background: 'var(--white)', cursor: 'pointer', outline: 'none' }}>
                <option value="default">Sort: Featured</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="newest">Newest First</option>
              </select>
              <div style={{ display: 'flex', gap: '4px' }}>
                <button id="view-grid" onClick={(event) => { window.setView('grid', event.currentTarget) }} style={{ width: '32px', height: '32px', background: 'var(--forest)', border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="Grid view">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2"><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></svg>
                </button>
                <button id="view-list" onClick={(event) => { window.setView('list', event.currentTarget) }} style={{ width: '32px', height: '32px', background: 'var(--white)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="List view">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--ink-soft)" strokeWidth="2"><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>
                </button>
              </div>
            </div>
          </div>

          {/* ══════════ LISTING CARDS GRID ══════════ */}
          <div id="opp-grid" className="opp-grid-layout">

            {/* ─ DYNAMICALLY PUBLISHED ADMIN LISTINGS ─ */}
            {customListings.map((item) => {
              const itemPhotos = parseImageUrls(item.image);
              const primaryPhoto = itemPhotos[0] || '/assets/illustrations/i2.svg';
              const isRealPhoto = primaryPhoto && !primaryPhoto.startsWith('/assets/illustrations/');
              return (
                <div
                  key={item.id || item.slug}
                  className="opp-card"
                  data-custom-card="true"
                  data-source={item.source || 'fdp'}
                  data-type={item.propertyType || 'residential'}
                  data-city={item.city || 'abuja'}
                  data-diaspora={String(Boolean(item.diasporaFriendly))}
                  data-mortgage={String(Boolean(item.mortgageEligible))}
                  data-affordable={String(Boolean(item.affordable))}
                  data-offplan={String(Boolean(item.offPlan))}
                  data-price={item.priceMillionsNGN != null ? String(item.priceMillionsNGN) : '0'}
                  data-date={item.listedOn || '2026-05-15'}
                >
                  <div
                    className="opp-media"
                    style={{ cursor: 'pointer' }}
                    title="Click to view full property details & photo gallery"
                    onClick={() => {
                      setDetailListing(item);
                      setDetailPhotoIdx(0);
                    }}
                  >
                    <img
                      src={primaryPhoto}
                      alt={item.title}
                      loading="lazy"
                      onError={(e) => {
                        const target = e.currentTarget;
                        if (!target.src.endsWith('/assets/illustrations/i2.svg')) {
                          target.src = '/assets/illustrations/i2.svg';
                        }
                      }}
                      style={isRealPhoto ? { width: '100%', height: '100%', objectFit: 'cover' } : undefined}
                    />
                    <div className="opp-media-top">
                      <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                        <span className="img-badge" style={{ background: 'var(--gold)', color: 'var(--forest)', borderColor: 'var(--gold)' }}>⭐ New Mandate</span>
                        <span className="img-badge">FDP Verified</span>
                      </div>
                      <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <span className="img-badge">{item.badges?.[1] || 'Verified Title'}</span>
                        {itemPhotos.length > 1 && (
                          <span className="img-badge" style={{ background: 'rgba(13,43,30,0.88)', color: '#fff', borderColor: 'var(--gold)' }}>
                            📷 {itemPhotos.length} Photos
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="opp-media-bot">
                      <div className="opp-media-ttl">{item.title}</div>
                      <div className="opp-media-sub">{item.subtitle || `${item.propertyType} · ${item.city}`}</div>
                    </div>
                  </div>
                  <div className="opp-card-body">
                    <div className="opp-meta-row">
                      <svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                      {item.location}
                    </div>
                    <div className="opp-meta-row">
                      <svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
                      {item.specification || 'Verified Property Specification'}
                    </div>
                    <p className="opp-desc">{item.description}</p>
                    <div className="opp-tags">
                      {item.diasporaFriendly && <span className="opp-tag">Diaspora Friendly</span>}
                      {item.mortgageEligible && <span className="opp-tag tag-green">Mortgage Eligible</span>}
                      {item.offPlan ? <span className="opp-tag tag-gold">Off-Plan</span> : <span className="opp-tag tag-gold">Available Now</span>}
                    </div>
                    {Array.isArray(item.amenities) && item.amenities.length > 0 && (
                      <div className="opp-amenities">
                        {item.amenities.map((am, i) => (
                          <span key={i} className="opp-am">{am}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="opp-card-footer">
                    <div>
                      <div className="opp-price-label" title={item.priceLabel || 'Asking Price'}>{item.priceLabel || 'Asking Price'}</div>
                      <div className="opp-price" data-original={item.priceDisplay}>
                        {formatPrice(item.priceMillionsNGN, item.priceDisplay)}
                      </div>
                    </div>
                    <div>
                      <button
                        className="opp-save-btn"
                        onClick={(event) => { window.saveProperty(event.currentTarget, item.title); }}
                        title="Save"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>
                      </button>
                      <Link
                        href={`/inspections?property=${encodeURIComponent(item.title)}&location=${encodeURIComponent(item.location || item.city || 'Abuja FCT - within city')}`}
                        className="opp-inspect-link-btn"
                        title="Request an independent physical inspection on this property"
                      >
                        Inspect
                      </Link>
                      <button
                        className="opp-enquire-btn"
                        onClick={() => { window.openEnquiry(item.title, item.priceDisplay, item.verificationStatus || 'FDP Verified'); }}
                      >
                        Enquire
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* ─ FDP DIRECT LISTINGS ─ */}

            <div className="opp-card" data-source="fdp" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="false" data-price="450" data-date="2026-05-10"><div className="opp-media"><img src="/assets/illustrations/i2.svg" alt="Luxury Duplex - Maitama - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge" style={{ background: 'var(--gold)', color: 'var(--forest)', borderColor: 'var(--gold)' }}>⭐ Featured</span> <span className="img-badge">FDP Verified</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">C of O</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">Luxury Duplex - Maitama</div><div className="opp-media-sub">Residential · Abuja</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Maitama, Abuja FCT</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>5-bed Fully Detached · 640m²</div>
              <p className="opp-desc">Premium residential in Abuja's most sought-after diplomatic zone. Title verified - ownership chain dating 18 years. Site inspected April 2026.</p>
              <div className="opp-tags"><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag tag-gold">Available Now</span></div>
              <div className="opp-amenities"><span className="opp-am">🏊 Pool</span><span className="opp-am">🔒 Estate Security</span><span className="opp-am">⚡ Backup Power</span></div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Asking Price</div><div className="opp-price">₦450M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Luxury Duplex - Maitama') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Luxury Duplex - Maitama', '₦450M', 'FDP Verified') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" data-source="fdp" data-type="commercial" data-city="lagos" data-diaspora="false" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="1200" data-date="2026-05-08"><div className="opp-media"><img src="/assets/illustrations/i3.svg" alt="Grade-A Office Space - Victoria Island - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge">FDP Verified</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">Gov't Consent</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">Grade-A Office Space - Victoria Island</div><div className="opp-media-sub">Commercial · Lagos</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Victoria Island, Lagos</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" /></svg>Open-plan commercial · 1,200m²</div>
              <p className="opp-desc">Prime Grade-A commercial floor space in Lagos's premier business district. Institutional tenant pipeline secured. Delivery Q3 2026.</p>
              <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">High Yield</span></div>
              <div className="opp-amenities"><span className="opp-am">🏢 Smart Building</span><span className="opp-am">🅿️ Parking</span><span className="opp-am">🔌 24hr Power</span></div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Asking Price</div><div className="opp-price">₦1.2B</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Grade-A Office Space - VI') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Grade-A Office Space - VI', '₦1.2B', 'FDP Verified') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" data-source="fdp" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="false" data-price="280" data-date="2026-05-05"><div className="opp-media"><img src="/assets/illustrations/i4.svg" alt="Development Land - Guzape Hill - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge">FDP Verified</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">R of O</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">Development Land - Guzape Hill</div><div className="opp-media-sub">Land · Abuja</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Guzape, Abuja FCT</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" /></svg>2,000m² · Elevated panoramic plot</div>
              <p className="opp-desc">Rare development plot in Abuja's most prestigious hilltop location. Approved for luxury residential development. Panoramic FCT views.</p>
              <div className="opp-tags"><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Institutional Grade</span></div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Asking Price</div><div className="opp-price">₦280M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Development Land - Guzape Hill') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Development Land - Guzape Hill', '₦280M', 'FDP Verified') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ─ MREIF LISTINGS ─ */}
            <div className="opp-card" data-source="mreif" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="true" data-affordable="false" data-offplan="true" data-price="85" data-date="2026-05-01"><div className="opp-media"><img src="/assets/illustrations/i2.svg" alt="MREIF Affordable Estate - Kuje - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge">MREIF</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">C of O</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">MREIF Affordable Estate - Kuje</div><div className="opp-media-sub">Residential · Abuja</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Kuje, Abuja FCT</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>3-bed terrace · 120m²</div>
              <p className="opp-desc">Mortgage Real Estate Investment Fund development. Federal government-backed project with subsidised mortgage access from ₦20M equity. Naira-denominated structured repayment available.</p>
              <div className="opp-tags"><span className="opp-tag tag-green">Mortgage Available</span><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Eligible</span></div>
              <div className="opp-amenities"><span className="opp-am">🏫 School Nearby</span><span className="opp-am">🏥 Health Centre</span><span className="opp-am">🛣️ Road Access</span></div>
              <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Facilitated via FDP · MREIF Partnership. Advisory fee applies.</div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">From</div><div className="opp-price">₦85M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'MREIF Affordable Estate - Kuje') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('MREIF Affordable Estate - Kuje', '₦85M', 'MREIF via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ─ FAMILY HOMES FUND ─ */}
            <div className="opp-card" data-source="fhf" data-type="residential" data-city="ogun" data-diaspora="false" data-mortgage="true" data-affordable="true" data-offplan="true" data-price="15" data-date="2026-04-28"><div className="opp-media"><img src="/assets/illustrations/i2.svg" alt="Family Homes Affordable Housing - Sagamu - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge">Family Homes Fund</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">Gov't</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">Family Homes Affordable Housing - Sagamu</div><div className="opp-media-sub">Residential · Ogun State</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Sagamu, Ogun State</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>2-bed & 3-bed units · 78m² - 110m²</div>
              <p className="opp-desc">Federal Government's flagship affordable housing programme. Rent-to-own and NHF mortgage options. Monthly repayments from ₦35,000. Targeting low-to-middle income earners. FDP assists with eligibility and application.</p>
              <div className="opp-tags"><span className="opp-tag tag-green">Mortgage / Rent-to-Own</span><span className="opp-tag tag-green">Affordable</span><span className="opp-tag tag-gold">Off-Plan</span></div>
              <div className="opp-amenities"><span className="opp-am">🏘️ Completed Phase 1</span><span className="opp-am">🌿 Green Space</span><span className="opp-am">💧 Water Supply</span></div>
              <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>FDP provides application advisory & eligibility assessment. NHF registration required.</div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">From</div><div className="opp-price">₦15M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Family Homes - Sagamu') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Family Homes Affordable Housing - Sagamu', '₦15M', 'Family Homes Fund via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ─ FHA ─ */}
            <div className="opp-card" data-source="fha" data-type="residential" data-city="nationwide" data-diaspora="false" data-mortgage="true" data-affordable="true" data-offplan="false" data-price="25" data-date="2026-04-20"><div className="opp-media"><img src="/assets/illustrations/i2.svg" alt="FHA Estate Units - Nationwide Access - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge">FHA</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">Gov't Title</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">FHA Estate Units - Nationwide Access</div><div className="opp-media-sub">Residential · Nationwide</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Multiple FHA Estates Nationwide</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>1-, 2- & 3-bedroom units available</div>
              <p className="opp-desc">Federal Housing Authority estate properties across Nigeria. Government-backed titles. FDP assists with allocation applications, document procurement, and mortgage structuring via FMBN or commercial lenders.</p>
              <div className="opp-tags"><span className="opp-tag tag-green">NHF Mortgage</span><span className="opp-tag tag-green">Affordable</span></div>
              <div className="opp-amenities"><span className="opp-am">🏛️ Gov't Title</span><span className="opp-am">🔑 Direct Allocation</span></div>
              <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>FDP manages your FHA application, inspection, and documentation end-to-end.</div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">From</div><div className="opp-price">₦25M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'FHA Estate Units') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('FHA Estate Units', '₦25M+', 'FHA via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ─ FMBN ─ */}
            <div className="opp-card" data-source="fmbn" data-type="residential" data-city="nationwide" data-diaspora="false" data-mortgage="true" data-affordable="true" data-offplan="false" data-price="5" data-date="2026-04-15"><div className="opp-media"><img src="/assets/illustrations/i2.svg" alt="FMBN National Housing Fund - Mortgage Access - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge">FMBN</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">NHF Title</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">FMBN National Housing Fund - Mortgage Access</div><div className="opp-media-sub">Mortgage Financing · Nationwide</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 0 1 4 10 15 15 0 0 1-4 10 15 15 0 0 1-4-10 15 15 0 0 1 4-10z" /></svg>All States of Nigeria</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>NHF loans from ₦5M to ₦15M at 6% p.a.</div>
              <p className="opp-desc">Federal Mortgage Bank of Nigeria's National Housing Fund. Nigeria's most affordable mortgage product at 6% per annum. FDP advises on eligibility, NHF contributions, application process, and property selection. 25-year maximum tenor available.</p>
              <div className="opp-tags"><span className="opp-tag tag-green">6% Mortgage Rate</span><span className="opp-tag tag-green">25-Year Tenor</span></div>
              <div className="opp-amenities"><span className="opp-am">💰 Subsidised Rate</span><span className="opp-am">📋 FDP Applies For You</span></div>
              <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>FDP is your authorised advisory facilitator. We manage your NHF registration, credit assessment preparation, and loan application.</div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Loans From</div><div className="opp-price">₦5M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'FMBN NHF Mortgage') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('FMBN NHF Mortgage Access', '₦5M-₦15M @ 6%', 'FMBN via FDP') }}>Check Eligibility</button>
                </div>
              </div>
            </div>

            {/* ─ PMI ─ */}
            <div className="opp-card" data-source="pmi" data-type="residential" data-city="abuja" data-diaspora="false" data-mortgage="true" data-affordable="false" data-offplan="false" data-price="45" data-date="2026-04-10"><div className="opp-media"><img src="/assets/illustrations/i2.svg" alt="PMI Scheme - Lugbe Housing Estate - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge">PMI Scheme</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">Verified</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">PMI Scheme - Lugbe Housing Estate</div><div className="opp-media-sub">Residential · Abuja</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Lugbe, Abuja FCT</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>3-bed semi-detached · 160m²</div>
              <p className="opp-desc">Licensed Primary Mortgage Institution scheme with structured mortgage product. Competitive commercial rates from 18-22% p.a. FDP advises on lender selection, rate comparison, and mortgage structuring for optimal terms.</p>
              <div className="opp-tags"><span className="opp-tag tag-green">Commercial Mortgage</span><span className="opp-tag">Title Verified</span></div>
              <div className="opp-amenities"><span className="opp-am">🏘️ Serviced Estate</span><span className="opp-am">🔒 Gated</span><span className="opp-am">💡 Solar Backup</span></div>
              <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>FDP compares PMI rates on your behalf and negotiates optimal terms. Independent advice - not commission-biased.</div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">From</div><div className="opp-price">₦45M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'PMI Scheme - Lugbe') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('PMI Scheme - Lugbe Housing Estate', '₦45M', 'PMI via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ─ DEVELOPER ─ */}
            <div className="opp-card" data-source="developer" data-type="residential" data-city="lagos" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="120" data-date="2026-04-05"><div className="opp-media"><img src="/assets/illustrations/i2.svg" alt="Lekki Waterfront Residences - Phase 2 - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge">FDP Partner Dev.</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">C of O</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">Lekki Waterfront Residences - Phase 2</div><div className="opp-media-sub">Residential · Lagos</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Lekki Phase 2, Lagos</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>2-4 bed luxury apartments · 145m²-280m²</div>
              <p className="opp-desc">FDP-vetted developer project. Developer has been subject to our full partnership due diligence - financial capacity, title verification, construction quality assessment, and milestone accountability framework.</p>
              <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span></div>
              <div className="opp-amenities"><span className="opp-am">🌊 Waterfront</span><span className="opp-am">🏊 Rooftop Pool</span><span className="opp-am">🅿️ Underground Parking</span></div>
              <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Developer has passed FDP's full partnership vetting. FDP monitors construction milestones on your behalf.</div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">From</div><div className="opp-price">₦120M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Lekki Waterfront Residences') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Lekki Waterfront Residences - Phase 2', '₦120M', 'FDP Partner Developer') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ─ OFF-MARKET ─ */}
            <div className="opp-card" data-source="offmarket" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="false" data-price="750" data-date="2026-05-12"><div className="opp-media"><img src="/assets/illustrations/i2.svg" alt="Embassy District Mansion - Confidential - indicative illustration" loading="lazy" /><div className="opp-media-top"><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}><span className="img-badge" style={{ background: 'var(--gold)', color: 'var(--forest)', borderColor: 'var(--gold)' }}>Exclusive</span> <span className="img-badge">Off-Market ✦</span></div><div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="img-badge">C of O</span></div></div><div className="opp-media-bot"><div className="opp-media-ttl">Embassy District Mansion - Confidential</div><div className="opp-media-sub">Ultra-Premium Residential · Abuja</div></div></div><div className="opp-card-body">
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Diplomatic Zone, Abuja FCT</div>
              <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>6-bed mansion + 2 DSQs · 1,400m²</div>
              <p className="opp-desc">Ultra-premium off-market property in Abuja's most exclusive residential location. Full property details shared only with verified, qualified buyers. NDAs required. Serious enquiries only.</p>
              <div className="opp-tags"><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag" style={{ background: 'rgba(0,0,0,.06)', color: 'var(--ink)' }}>NDA Required</span></div>
              <div className="opp-amenities"><span className="opp-am">🏰 Mansion</span><span className="opp-am">🌳 1-acre grounds</span><span className="opp-am">🏊 Private pool</span></div>
              <div className="opp-partner-note" style={{ background: 'rgba(201,168,76,.06)', borderColor: 'rgba(201,168,76,.2)' }}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#c9a84c" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg><span style={{ color: '#8a6818' }}>Qualified buyers only. Identity verification and proof of funds required prior to full disclosure.</span></div>
            </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Guide Price</div><div className="opp-price">₦750M+</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Embassy District Mansion') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" style={{ background: 'var(--gold)', color: 'var(--forest)' }} onClick={(event) => { window.openEnquiry('Embassy District Mansion - Confidential', '₦750M+', 'Off-Market Exclusive') }}>Request Access</button>
                </div>
              </div>
            </div>

          </div>{/* end opp-grid */}


          {/* ══════════════════════════════════════════════════════════════════════════ */}
          {/* MSHEL HOMES · HUTU EXCLUSIVE GOLF RESORT ESTATE - UNIFIED PORTFOLIO       */}
          {/* ══════════════════════════════════════════════════════════════════════════ */}

          {/* Unified Master Header Banner */}
          <div className="mshel-section-header" style={{ marginTop: '3rem', background: 'linear-gradient(135deg,#0a1820 0%,#0f2535 60%,#0a1820 100%)' }}>
            <div style={{ position: 'relative', zIndex: '1', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1.5rem' }}>
              <div>
                <div style={{ fontSize: '10px', letterSpacing: '.25em', textTransform: 'uppercase', color: 'rgba(201,168,76,.7)', marginBottom: '.5rem' }}>FDP Partner Developer · Mshel Homes Ltd · Master Estate Portfolio</div>
                <h2 style={{ fontFamily: 'var(--font-body)', fontSize: 'clamp(1.8rem,4vw,2.8rem)', fontWeight: '300', color: 'white', lineHeight: '1.1', marginBottom: '.75rem' }}>Hutu Exclusive Golf Resort Estate<br /><span style={{ fontSize: '1.1rem', color: 'rgba(255,255,255,.6)', fontWeight: '300' }}>Airport Road, Before Centenary City, Abuja</span></h2>
                <p style={{ color: 'rgba(255,255,255,.6)', fontSize: '.9rem', lineHeight: '1.75', maxWidth: '620px' }}>Master-planned luxury golf resort development offering apartments, whole blocks of 6 units for institutional investors, and serviced estate lands across all development phases. Flexible 4–18 month payment plans across all categories. <strong style={{ color: '#e8cc7a' }}>⚡ All prices subject to 25% review effective 7th June 2026.</strong> FDP provides independent advisory on all units — not developer sales.</p>
                <div style={{ marginTop: '1.25rem', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                  <div style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(201,168,76,.2)', borderRadius: 'var(--radius-sm)', padding: '.6rem 1rem', fontSize: '12px', color: 'rgba(255,255,255,.7)' }}>🏌️ Golf Resort Estate</div>
                  <div style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(201,168,76,.2)', borderRadius: 'var(--radius-sm)', padding: '.6rem 1rem', fontSize: '12px', color: 'rgba(255,255,255,.7)' }}>✅ FCDA Approved</div>
                  <div style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(201,168,76,.2)', borderRadius: 'var(--radius-sm)', padding: '.6rem 1rem', fontSize: '12px', color: 'rgba(255,255,255,.7)' }}>🏠 25 Unit Types Across Phases</div>
                  <div style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(201,168,76,.2)', borderRadius: 'var(--radius-sm)', padding: '.6rem 1rem', fontSize: '12px', color: 'rgba(255,255,255,.7)' }}>💰 From ₦7.48M</div>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '.75rem', flexShrink: '0' }}>
                <div style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(201,168,76,.2)', borderRadius: 'var(--radius-md)', padding: '1rem 1.5rem', textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', letterSpacing: '.18em', textTransform: 'uppercase', color: 'rgba(201,168,76,.6)', marginBottom: '.25rem' }}>Price Review Deadline</div>
                  <div style={{ fontFamily: 'var(--font-body)', fontSize: '1.6rem', color: 'white', fontWeight: '400' }}>7th June 2026</div>
                  <div style={{ fontSize: '11px', color: 'rgba(255,255,255,.4)', marginTop: '.2rem' }}>25% increase after this date</div>
                </div>
                <a href="#" onClick={(event) => { event.preventDefault(); window.openEnquiry('Hutu Exclusive Golf Resort - Master Portfolio', 'Multiple Units Available', 'Mshel Homes via FDP') }} className="btn btn-gold" style={{ textAlign: 'center', fontSize: '12px' }}>Enquire About All Hutu Units →</a>
              </div>
            </div>
          </div>

          {/* ── PHASE & CATEGORY TOGGLE CONTROLS ── */}
          <div style={{ marginTop: '2rem', marginBottom: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* Primary Phase Toggle */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', background: 'var(--white)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-light)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '11px', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--ink-muted)', fontWeight: 700, marginRight: '.25rem' }}>Phase:</span>
                <button
                  type="button"
                  className={`pill-filter ${hutuPhase === 'phase-3' ? 'active' : ''}`}
                  onClick={() => setHutuPhase('phase-3')}
                  style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                >
                  Phase III (New Release)
                </button>
                <button
                  type="button"
                  className={`pill-filter ${hutuPhase === 'phase-2' ? 'active' : ''}`}
                  onClick={() => setHutuPhase('phase-2')}
                  style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                >
                  Phase II
                </button>
                <button
                  type="button"
                  className={`pill-filter ${hutuPhase === 'phase-1' ? 'active' : ''}`}
                  onClick={() => setHutuPhase('phase-1')}
                  style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                >
                  Phase I
                </button>
                <button
                  type="button"
                  className={`pill-filter ${hutuPhase === 'phase-5' ? 'active' : ''}`}
                  onClick={() => setHutuPhase('phase-5')}
                  style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                >
                  Phase V (Phase 5)
                </button>
                <button
                  type="button"
                  className={`pill-filter ${hutuPhase === 'all' ? 'active' : ''}`}
                  onClick={() => setHutuPhase('all')}
                  style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}
                >
                  All Phases
                </button>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--ink-soft)' }}>
                Showing <strong style={{ color: 'var(--forest)' }}>{visibleHutuCount}</strong> active {visibleHutuCount === 1 ? 'unit' : 'units'}
              </div>
            </div>

            {/* Category Pills */}
            <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '11px', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--ink-muted)', fontWeight: 600, marginRight: '.25rem' }}>Category:</span>
              <button
                type="button"
                className={`pill-filter ${hutuCategory === 'all' ? 'active' : ''}`}
                onClick={() => setHutuCategory('all')}
                style={{ cursor: 'pointer' }}
              >
                All Categories
              </button>
              <button
                type="button"
                className={`pill-filter ${hutuCategory === 'apartment' ? 'active' : ''}`}
                onClick={() => setHutuCategory('apartment')}
                style={{ cursor: 'pointer' }}
              >
                Apartments
              </button>
              <button
                type="button"
                className={`pill-filter ${hutuCategory === 'block' ? 'active' : ''}`}
                onClick={() => setHutuCategory('block')}
                style={{ cursor: 'pointer' }}
              >
                Whole Blocks (6 Units)
              </button>
              <button
                type="button"
                className={`pill-filter ${hutuCategory === 'land' ? 'active' : ''}`}
                onClick={() => setHutuCategory('land')}
                style={{ cursor: 'pointer' }}
              >
                Estate Lands
              </button>
            </div>
          </div>

          {/* Unified Hutu Listings Grid */}
          <div className="opp-grid-layout" id="hutu-unified-grid">

            {/* ── PHASE I LISTINGS ── */}
            <div className="opp-card" style={{ display: isHutuVisible('phase-1', 'apartment') ? 'flex' : 'none' }} data-source="developer" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="80" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i5.svg" alt="Hutu Exclusive Phase I - 2-Bedroom Apartment - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase I</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase I - 2-Bedroom Apartment</div>
                  <div className="opp-media-sub">Phase I · Abuja · Airport Road</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>2-bedroom apartment</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>12 to 18 months</div>
                <p className="opp-desc">Premium 2-bedroom apartment within the Hutu Exclusive Golf Resort Estate by Mshel Homes. FCDA-approved. Located on Airport Road before Centenary City, Abuja. Flexible 12-18 month payment plan. Current pricing is time-limited - a 25% price review takes effect from 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020', border: 'none' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort Estate</span><span className="opp-am">🔒 Gated</span><span className="opp-am">⚡ Backup Power</span><span className="opp-am">🌿 Landscaped</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd has passed FDP partner vetting. FDP provides independent advisory - not developer sales. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (12-18 mo. plan)</div><div className="opp-price">₦80M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase I - 2-Bedroom Apartment') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase I - 2-Bedroom Apartment', '₦80,025,484', 'Mshel Homes via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-1', 'apartment') ? 'flex' : 'none' }} data-source="developer" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="102" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i5.svg" alt="Hutu Exclusive Phase I - 3-Bedroom Apartment - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase I</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase I - 3-Bedroom Apartment</div>
                  <div className="opp-media-sub">Phase I · Abuja · Airport Road</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>3-bedroom apartment</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>12 to 18 months</div>
                <p className="opp-desc">Spacious 3-bedroom apartment in Mshel Hutu Exclusive Golf Resort Estate. FCDA-approved. Flexible 12-18 month payment plan. Prices increase by 25% effective 7th June 2026 - this is a time-sensitive opportunity at current pricing.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020', border: 'none' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort Estate</span><span className="opp-am">🔒 Gated</span><span className="opp-am">⚡ Backup Power</span><span className="opp-am">🌿 Landscaped</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd has passed FDP partner vetting. FDP provides independent advisory - not developer sales. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (12-18 mo. plan)</div><div className="opp-price">₦102.2M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase I - 3-Bedroom Apartment') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase I - 3-Bedroom Apartment', '₦102,199,875', 'Mshel Homes via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ── PHASE II LISTINGS ── */}
            <div className="opp-card" style={{ display: isHutuVisible('phase-2', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="54" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase II Land - 500SQM · 5-Bed Fully Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase II</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase II Land - 500SQM · 5-Bed Fully Detached Duplex</div>
                  <div className="opp-media-sub">Phase II · Land · Abuja · Airport Road</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>500SQM · 5-Bed Fully Detached Duplex</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 8 months</div>
                <p className="opp-desc">500SQM estate land within Hutu Exclusive Golf Resort Estate, approved for a 5-bedroom fully detached duplex. FCDA-approved. Outstanding build-to-own capital position in one of Abuja's fastest-appreciating corridors. 4-8 month payment plan. 25% price review effective 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020', border: 'none' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort Estate</span><span className="opp-am">🏗️ Build-to-Own</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd has passed FDP partner vetting. FDP provides independent advisory - not developer sales. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (4-8 mo. plan)</div><div className="opp-price">₦54.4M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase II Land - 500SQM · 5-Bed Fully Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase II Land - 500SQM · 5-Bed Fully Detached Duplex', '₦54,432,000', 'Mshel Homes via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-2', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="true" data-offplan="true" data-price="16" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase II Land - 150SQM · 3-Bed Terrace Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase II</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase II Land - 150SQM · 3-Bed Terrace Duplex</div>
                  <div className="opp-media-sub">Phase II · Land · Abuja · Airport Road</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>150SQM · 3-Bed Terrace Duplex</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 8 months</div>
                <p className="opp-desc">Entry-level estate land in Hutu Exclusive Golf Resort Estate for a 3-bedroom terrace duplex. FCDA-approved. The most accessible price point to own a premium Abuja Golf Estate address. 4-8 month payment plan. Subject to 25% price review from 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020', border: 'none' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort Estate</span><span className="opp-am">🏘️ Terrace</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd has passed FDP partner vetting. FDP provides independent advisory - not developer sales. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (4-8 mo. plan)</div><div className="opp-price">₦16.3M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase II Land - 150SQM · 3-Bed Terrace Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase II Land - 150SQM · 3-Bed Terrace Duplex', '₦16,329,600', 'Mshel Homes via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-2', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="27" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase II Land - 250SQM · 4-Bed Semi-Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase II</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase II Land - 250SQM · 4-Bed Semi-Detached Duplex</div>
                  <div className="opp-media-sub">Phase II · Land · Abuja · Airport Road</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>250SQM · 4-Bed Semi-Detached Duplex</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 8 months</div>
                <p className="opp-desc">250SQM estate land in Hutu Exclusive for a 4-bedroom semi-detached duplex. FCDA-approved. Intelligently priced mid-range position in one of Abuja's most prestigious emerging addresses. 4-8 month payment plan. 25% price review from 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020', border: 'none' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort Estate</span><span className="opp-am">🏗️ Semi-Detached</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd has passed FDP partner vetting. FDP provides independent advisory - not developer sales. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (4-8 mo. plan)</div><div className="opp-price">₦27.2M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase II Land - 250SQM · 4-Bed Semi-Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase II Land - 250SQM · 4-Bed Semi-Detached Duplex', '₦27,216,000', 'Mshel Homes via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-2', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="38" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase II Land - 350SQM · 4-Bed Fully Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase II</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase II Land - 350SQM · 4-Bed Fully Detached Duplex</div>
                  <div className="opp-media-sub">Phase II · Land · Abuja · Airport Road</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>350SQM · 4-Bed Fully Detached Duplex</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 8 months</div>
                <p className="opp-desc">350SQM estate land in Hutu Exclusive Golf Resort Estate for a 4-bedroom fully detached duplex. FCDA-approved. Strong mid-premium land position. 4-8 month payment plan. Act before the 25% price review effective 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020', border: 'none' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort Estate</span><span className="opp-am">🏗️ Fully Detached</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd has passed FDP partner vetting. FDP provides independent advisory - not developer sales. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (4-8 mo. plan)</div><div className="opp-price">₦38.1M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase II Land - 350SQM · 4-Bed Fully Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase II Land - 350SQM · 4-Bed Fully Detached Duplex', '₦38,102,400', 'Mshel Homes via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-2', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="44" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase II Land - 450SQM · 1-Bed Block of Apartments - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase II</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase II Land - 450SQM · 1-Bed Block of Apartments</div>
                  <div className="opp-media-sub">Phase II · Land · Abuja · Airport Road</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>450SQM · 1-Bed Block of Apartments</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 8 months</div>
                <p className="opp-desc">450SQM estate land in Hutu Exclusive for a 1-bedroom block of apartments. FCDA-approved. Ideal for rental income investors building a portfolio within a premium Golf Estate address. 4-8 month payment plan. 25% price review from 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020', border: 'none' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort Estate</span><span className="opp-am">🏢 Rental Income Plot</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd has passed FDP partner vetting. FDP provides independent advisory - not developer sales. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (4-8 mo. plan)</div><div className="opp-price">₦43.7M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase II Land - 450SQM · 1-Bed Block of Apartments') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase II Land - 450SQM · 1-Bed Block of Apartments', '₦43,740,000', 'Mshel Homes via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-2', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="109" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase II Land - 1000SQM · 3-Bed Block of Apartments - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase II</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase II Land - 1000SQM · 3-Bed Block of Apartments</div>
                  <div className="opp-media-sub">Phase II · Land · Abuja · Airport Road</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>1000SQM · 3-Bed Block of Apartments</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 8 months</div>
                <p className="opp-desc">1,000SQM premium estate land in Hutu Exclusive for a 3-bedroom block of apartments development. FCDA-approved. Institutional-grade land holding in one of Abuja's most prestigious emerging golf resort addresses. 4-8 month payment plan. Subject to 25% price review from 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020', border: 'none' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort Estate</span><span className="opp-am">🏢 Institutional Land</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd has passed FDP partner vetting. FDP provides independent advisory - not developer sales. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (4-8 mo. plan)</div><div className="opp-price">₦108.9M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase II Land - 1000SQM · 3-Bed Block of Apartments') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase II Land - 1000SQM · 3-Bed Block of Apartments', '₦108,864,000', 'Mshel Homes via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ── PHASE III LISTINGS ── */}
            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'apartment') ? 'flex' : 'none' }} data-source="developer" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="50" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i5.svg" alt="Hutu Exclusive Phase III - 1-Bed Apartment - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase III - 1-Bed Apartment</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>1-Bedroom Apartment</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>12 to 18 months payment plan available</div>
                <p className="opp-desc">Premium 1-bedroom apartment in Mshel Hutu Exclusive Phase III Golf Resort Estate. Airport Road, Abuja. Flexible 12-18 month payment plan. Subject to 25% price review effective 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">⚡ Backup Power</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Landscaped</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">12 to 18 months plan available</div><div className="opp-price">₦50M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase III - 1-Bed Apartment') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase III - 1-Bed Apartment', '₦49,988,480', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'apartment') ? 'flex' : 'none' }} data-source="developer" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="77" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i5.svg" alt="Hutu Exclusive Phase III - 2-Bed Apartment - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase III - 2-Bed Apartment</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>2-Bedroom Apartment</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>12 to 18 months payment plan available</div>
                <p className="opp-desc">Contemporary 2-bedroom apartment in Mshel Hutu Exclusive Phase III. Airport Road, Abuja. Flexible 12-18 month payment plan. 25% price review effective 7th June 2026 - current pricing is time-limited.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">⚡ Backup Power</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Landscaped</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">12 to 18 months plan available</div><div className="opp-price">₦76.5M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase III - 2-Bed Apartment') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase III - 2-Bed Apartment', '₦76,538,817', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'apartment') ? 'flex' : 'none' }} data-source="developer" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="98" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i5.svg" alt="Hutu Exclusive Phase III - 3-Bed Apartment - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase III - 3-Bed Apartment</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>3-Bedroom Apartment</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>12 to 18 months payment plan available</div>
                <p className="opp-desc">Spacious 3-bedroom apartment in Mshel Hutu Exclusive Phase III Golf Resort Estate. Airport Road, Abuja. 12-18 month payment plan. Act before the 25% price review on 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">⚡ Backup Power</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Landscaped</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">12 to 18 months plan available</div><div className="opp-price">₦97.6M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase III - 3-Bed Apartment') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase III - 3-Bed Apartment', '₦97,551,073', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'block') ? 'flex' : 'none' }} data-source="developer" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="336" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i5.svg" alt="Phase III - 1-Bed Block of Apartments (6 Units) - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III - 1-Bed Block of Apartments (6 Units)</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>1-Bedroom Block of Apartments - 6 Units</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>12 to 18 months payment plan available</div>
                <p className="opp-desc">Whole block of 6 × 1-bedroom apartments in Mshel Hutu Exclusive Phase III. Institutional-grade rental income investment in a premium Golf Resort Estate. 12-18 month plan. 25% price review 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">📊 6-Unit Block</span><span className="opp-am">💰 Rental Yield</span><span className="opp-am">🔒 Gated</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">12 to 18 months plan available</div><div className="opp-price">₦335.9M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III - 1-Bed Block of Apartments (6 Units)') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III - 1-Bed Block of Apartments (6 Units)', '₦335,922,609', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'block') ? 'flex' : 'none' }} data-source="developer" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="512" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i5.svg" alt="Phase III - 2-Bed Block of Apartments (6 Units) - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III - 2-Bed Block of Apartments (6 Units)</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>2-Bedroom Block of Apartments - 6 Units</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>12 to 18 months payment plan available</div>
                <p className="opp-desc">Whole block of 6 × 2-bedroom apartments in Mshel Hutu Exclusive Phase III. Premium rental income portfolio in a Golf Resort Estate, Airport Road, Abuja. 12-18 month plan. 25% price review 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">📊 6-Unit Block</span><span className="opp-am">💰 High Yield</span><span className="opp-am">🔒 Gated</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">12 to 18 months plan available</div><div className="opp-price">₦512.3M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III - 2-Bed Block of Apartments (6 Units)') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III - 2-Bed Block of Apartments (6 Units)', '₦512,324,851', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'block') ? 'flex' : 'none' }} data-source="developer" data-type="residential" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="656" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i5.svg" alt="Phase III - 3-Bed Block of Apartments (6 Units) - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III - 3-Bed Block of Apartments (6 Units)</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>3-Bedroom Block of Apartments - 6 Units</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>12 to 18 months payment plan available</div>
                <p className="opp-desc">Flagship whole block of 6 × 3-bedroom apartments in Mshel Hutu Exclusive Phase III. Institutional capital in a premium Golf Resort Estate. The highest-yield block product in the development. 12-18 months. 25% price review 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">📊 6-Unit Block</span><span className="opp-am">💰 Institutional</span><span className="opp-am">🔒 Gated</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">12 to 18 months plan available</div><div className="opp-price">₦655.5M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III - 3-Bed Block of Apartments (6 Units)') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III - 3-Bed Block of Apartments (6 Units)', '₦655,543,211', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="true" data-offplan="true" data-price="7" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Phase III Estate Land - Azure 150SQM · 3-Bed Terrace Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III Estate Land - Azure 150SQM · 3-Bed Terrace Duplex</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>AZURE · 150SQM · Three Bedroom Terrace Duplex - Estate Land</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 18 months payment plan available</div>
                <p className="opp-desc">AZURE - 150SQM estate land in Hutu Exclusive Phase III for a 3-bedroom terrace duplex. The most accessible entry point to own a premium Golf Resort Estate address in Abuja. 4-18 month plan. 25% review from 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className='opp-tag tag-green'>Affordable Entry</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏘️ Terrace</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">4 to 18 months plan available</div><div className="opp-price">₦7.5M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III Estate Land - Azure 150SQM · 3-Bed Terrace Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III Estate Land - Azure 150SQM · 3-Bed Terrace Duplex', '₦7,481,250', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="true" data-offplan="true" data-price="12" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Phase III Estate Land - Starry 250SQM · 3-Bed Semi-Det. Pent House - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III Estate Land - Starry 250SQM · 3-Bed Semi-Det. Pent House</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>STARRY · 250SQM · 3-Bedroom Semi-Detached Pent House - Estate Land</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 18 months payment plan available</div>
                <p className="opp-desc">STARRY - 250SQM estate land in Hutu Exclusive Phase III for a 3-bedroom semi-detached pent house. A rare pent house product in a Golf Estate setting. 4-18 month plan. 25% price review from 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className='opp-tag tag-green'>Affordable Entry</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏠 Pent House</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">4 to 18 months plan available</div><div className="opp-price">₦12.5M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III Estate Land - Starry 250SQM · 3-Bed Semi-Det. Pent House') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III Estate Land - Starry 250SQM · 3-Bed Semi-Det. Pent House', '₦12,468,750', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="15" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Phase III Estate Land - 350SQM · 4-Bed Fully Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III Estate Land - 350SQM · 4-Bed Fully Detached Duplex</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>350SQM · Four Bedroom Fully Detached Duplex - Estate Land</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 18 months payment plan available</div>
                <p className="opp-desc">350SQM estate land in Hutu Exclusive Phase III for a 4-bedroom fully detached duplex. FCDA-approved Golf Resort Estate on Abuja's Airport Road corridor. Strong capital appreciation outlook. 4-18 months. 25% review 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏗️ Fully Detached</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">4 to 18 months plan available</div><div className="opp-price">₦15M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III Estate Land - 350SQM · 4-Bed Fully Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III Estate Land - 350SQM · 4-Bed Fully Detached Duplex', '₦14,960,938', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="25" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Phase III Estate Land - 500SQM · 5-Bed Fully Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III Estate Land - 500SQM · 5-Bed Fully Detached Duplex</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>500SQM · Five Bedroom Fully Detached Duplex - Estate Land</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 18 months payment plan available</div>
                <p className="opp-desc">500SQM estate land in Hutu Exclusive Phase III for a 5-bedroom fully detached duplex. FCDA-approved. Commanding mid-premium land position within one of Abuja's most prestigious Golf Resort developments. 4-18 months. 25% review 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏗️ Fully Detached</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">4 to 18 months plan available</div><div className="opp-price">₦24.9M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III Estate Land - 500SQM · 5-Bed Fully Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III Estate Land - 500SQM · 5-Bed Fully Detached Duplex', '₦24,937,500', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="37" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Phase III Estate Land - 750SQM · 2-Bed Block of Apartments - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III Estate Land - 750SQM · 2-Bed Block of Apartments</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>750SQM · Two Bedroom Block of Apartments - Estate Land</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 18 months payment plan available</div>
                <p className="opp-desc">750SQM estate land in Hutu Exclusive Phase III for a 2-bedroom block of apartments development. Strong rental income plot within the Golf Resort Estate. Airport Road, Abuja. 4-18 month plan. 25% price review 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏢 Rental Block</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">4 to 18 months plan available</div><div className="opp-price">₦37.4M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III Estate Land - 750SQM · 2-Bed Block of Apartments') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III Estate Land - 750SQM · 2-Bed Block of Apartments', '₦37,400,000', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-3', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="50" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Phase III Estate Land - 1000SQM · 7-Bed Fully Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase III</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge" style={{ background: 'rgba(201,168,76,.92)', color: '#0a1208', borderColor: 'var(--gold)' }}>PRICE RISES 7 JUN</span>
                    <span className="img-badge">FCDA Approved</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Phase III Estate Land - 1000SQM · 7-Bed Fully Detached Duplex</div>
                  <div className="opp-media-sub">Phase III · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>1000SQM · Seven Bedroom Fully Detached Duplex - Estate Land</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>4 to 18 months payment plan available</div>
                <p className="opp-desc">1,000SQM flagship estate land in Hutu Exclusive Phase III for a 7-bedroom fully detached duplex. Institutional-grade holding in a premier Golf Resort Estate. The ultimate premium address on Abuja Airport Road. 4-18 months. 25% review 7th June 2026.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(200,30,30,.08)', color: '#8b2020' }}>⚡ Price Review 7 Jun</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏰 Flagship Plot</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">4 to 18 months plan available</div><div className="opp-price">₦49.9M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Phase III Estate Land - 1000SQM · 7-Bed Fully Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Phase III Estate Land - 1000SQM · 7-Bed Fully Detached Duplex', '₦49,867,188', 'Mshel Homes Phase III via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* ── PHASE V (PHASE 5) LISTINGS ── */}
            <div className="opp-card" style={{ display: isHutuVisible('phase-5', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="true" data-offplan="true" data-price="8" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase V Estate Land - 150SQM · 3-Bed Terrace Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase V</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge">FCDA R of O</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase V Estate Land - 150SQM · 3-Bed Terrace Duplex</div>
                  <div className="opp-media-sub">Phase V · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>150SQM · 3-Bed Terrace Duplex</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>6 to 12 months payment plan available</div>
                <p className="opp-desc">150SQM serviced estate land in Hutu Exclusive Phase V for a 3-bedroom terrace duplex. Prime golf resort living on the Airport Road corridor before Centenary City. Flexible 6-12 month payment plan.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span><span className="opp-tag" style={{ background: 'rgba(20,110,60,.08)', color: 'var(--forest)', border: 'none' }}>Affordable Entry</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏘️ Terrace Duplex</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (6-12 mo. plan)</div><div className="opp-price">₦8.3M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase V Land - 150SQM · 3-Bed Terrace Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase V Land - 150SQM · 3-Bed Terrace Duplex', '₦8,250,000', 'Mshel Homes Phase V via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-5', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="true" data-offplan="true" data-price="14" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase V Estate Land - 250SQM · 4-Bed Semi-Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase V</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge">FCDA R of O</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase V Estate Land - 250SQM · 4-Bed Semi-Detached Duplex</div>
                  <div className="opp-media-sub">Phase V · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>250SQM · 4-Bed Semi-Detached Duplex</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>6 to 12 months payment plan available</div>
                <p className="opp-desc">250SQM estate land in Hutu Exclusive Phase V approved for a 4-bedroom semi-detached duplex. Excellent investment positioning in Abuja's emerging luxury sports and lifestyle corridor.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏗️ Semi-Detached</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (6-12 mo. plan)</div><div className="opp-price">₦13.8M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase V Land - 250SQM · 4-Bed Semi-Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase V Land - 250SQM · 4-Bed Semi-Detached Duplex', '₦13,750,000', 'Mshel Homes Phase V via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-5', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="19" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase V Estate Land - 350SQM · 4-Bed Fully Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase V</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge">FCDA R of O</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase V Estate Land - 350SQM · 4-Bed Fully Detached Duplex</div>
                  <div className="opp-media-sub">Phase V · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>350SQM · 4-Bed Fully Detached Duplex</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>6 to 12 months payment plan available</div>
                <p className="opp-desc">350SQM estate land in Hutu Exclusive Phase V for a 4-bedroom fully detached luxury duplex. Rapid capital appreciation corridor near Centenary City, Airport Road, Abuja.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏗️ Fully Detached</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (6-12 mo. plan)</div><div className="opp-price">₦19.3M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase V Land - 350SQM · 4-Bed Fully Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase V Land - 350SQM · 4-Bed Fully Detached Duplex', '₦19,250,000', 'Mshel Homes Phase V via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-5', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="28" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase V Estate Land - 500SQM · 5-Bed Fully Detached Duplex - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase V</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge">FCDA R of O</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase V Estate Land - 500SQM · 5-Bed Fully Detached Duplex</div>
                  <div className="opp-media-sub">Phase V · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>500SQM · 5-Bed Fully Detached Duplex</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>6 to 12 months payment plan available</div>
                <p className="opp-desc">500SQM premium estate plot in Hutu Exclusive Phase V designated for a spacious 5-bedroom fully detached villa with DSQ. Golf course estate lifestyle with underground infrastructure.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏰 Luxury Villa Plot</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (6-12 mo. plan)</div><div className="opp-price">₦27.5M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase V Land - 500SQM · 5-Bed Fully Detached Duplex') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase V Land - 500SQM · 5-Bed Fully Detached Duplex', '₦27,500,000', 'Mshel Homes Phase V via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            <div className="opp-card" style={{ display: isHutuVisible('phase-5', 'land') ? 'flex' : 'none' }} data-source="developer" data-type="land" data-city="abuja" data-diaspora="true" data-mortgage="false" data-affordable="false" data-offplan="true" data-price="55" data-date="2026-05-15">
              <div className="opp-media">
                <img src="/assets/illustrations/i4.svg" alt="Hutu Exclusive Phase V Estate Land - 1000SQM · Luxury Villa / Block Plot - indicative illustration" loading="lazy" />
                <div className="opp-media-top">
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                    <span className="img-badge">Mshel Homes · Phase V</span>
                  </div>
                  <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className="img-badge">FCDA R of O</span>
                  </div>
                </div>
                <div className="opp-media-bot">
                  <div className="opp-media-ttl">Hutu Exclusive Phase V Estate Land - 1000SQM · Luxury Villa / Block Plot</div>
                  <div className="opp-media-sub">Phase V · Airport Road, Abuja</div>
                </div>
              </div>
              <div className="opp-card-body">
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>Airport Road, Before Centenary City, Abuja</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>1000SQM · Luxury Villa or Multi-Unit Block Plot</div>
                <div className="opp-meta-row"><svg className="opp-icon" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>6 to 12 months payment plan available</div>
                <p className="opp-desc">Flagship 1,000SQM institutional plot in Hutu Exclusive Phase V. High-yield multi-family block or grand detached mansion plot within Africa's premier golf estate development.</p>
                <div className="opp-tags"><span className="opp-tag tag-gold">Off-Plan</span><span className="opp-tag">Diaspora Friendly</span><span className="opp-tag">Dev. Vetted</span></div>
                <div className="opp-amenities"><span className="opp-am">🏌️ Golf Resort</span><span className="opp-am">🏢 Institutional Land</span><span className="opp-am">🔒 Gated</span><span className="opp-am">🌿 Serviced</span></div>
                <div className="opp-partner-note"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>Mshel Homes Ltd - FDP vetted partner. FDP provides independent advisory. Advisory fee applies to facilitated engagements.</div>
              </div>
              <div className="opp-card-footer">
                <div><div className="opp-price-label">Price (6-12 mo. plan)</div><div className="opp-price">₦55M</div></div>
                <div style={{ display: 'flex', gap: '.5rem' }}>
                  <button className="opp-save-btn" onClick={(event) => { window.saveProperty(event.currentTarget, 'Hutu Exclusive Phase V Land - 1000SQM · Luxury Villa / Block Plot') }} title="Save"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg></button>
                  <button className="opp-enquire-btn" onClick={(event) => { window.openEnquiry('Hutu Exclusive Phase V Land - 1000SQM · Luxury Villa / Block Plot', '₦55,000,000', 'Mshel Homes Phase V via FDP') }}>Enquire</button>
                </div>
              </div>
            </div>

            {/* Empty State when no units match selected category */}
            {visibleHutuCount === 0 && (
              <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '3.5rem 2rem', background: 'var(--white)', borderRadius: 'var(--radius-lg)', border: '1px dashed var(--border-light)' }}>
                <div style={{ fontSize: '2.2rem', marginBottom: '.5rem' }}>🏢</div>
                <h4 style={{ fontFamily: 'var(--font-display)', marginBottom: '.5rem', color: 'var(--forest)' }}>No units found in this category for the selected phase</h4>
                <p style={{ fontSize: '.88rem', color: 'var(--ink-soft)', maxWidth: '480px', margin: '0 auto 1.25rem' }}>Try switching to "All Categories" or selecting "Phase III" to view whole blocks and full estate inventory.</p>
                <button
                  type="button"
                  className="btn btn-gold btn-sm"
                  onClick={() => { setHutuCategory('all'); }}
                  style={{ fontSize: '12px' }}
                >
                  Reset Category Filter
                </button>
              </div>
            )}

          </div>{/* end hutu-unified-grid */}

          {/* Unified Hutu & Mshel Disclosure note */}
          <div style={{ marginTop: '2.5rem', padding: '1.25rem 1.75rem', background: 'var(--cream-mid)', border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)', display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--forest)" strokeWidth="2" style={{ flexShrink: '0', marginTop: '2px' }}><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>
            <p style={{ fontSize: '.82rem', color: 'var(--ink-muted)', lineHeight: '1.7' }}><strong style={{ color: 'var(--ink-soft)' }}>Hutu Exclusive Estate Disclosure:</strong> All Hutu Exclusive listings across Phase I, Phase II, Phase III, and Phase V are presented by Fair Deal Properties as an authorised advisory partner of Mshel Homes Ltd. Prices quoted reflect May 2026 pricing and Phase III units are subject to a confirmed 25% developer price review effective 7th June 2026. Block-of-apartment pricing reflects whole-block acquisition (6 units). Estate land prices are for titled, serviced land plots; building construction packages are structured separately. FDP provides independent advisory and due diligence facilitation — not developer sales. All units are subject to FCDA development approval conditions. Independent title verification is conducted by FDP for each client prior to capital commitment.</p>
          </div>


          <div style={{ marginTop: '2.5rem', padding: '1.1rem 1.5rem', background: 'var(--cream-mid)', border: '1px solid var(--border-light)', borderRadius: 'var(--radius-md)', display: 'flex', gap: '11px', alignItems: 'flex-start' }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--forest)" strokeWidth="2" style={{ flexShrink: '0', marginTop: '2px' }}><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>
            <p style={{ fontSize: '.79rem', color: 'var(--ink-muted)', lineHeight: '1.7' }}><strong style={{ color: 'var(--ink-soft)' }}>About the imagery on this page.</strong> The illustrations shown are original, indicative representations of property type and are not photographs of the specific properties listed. They are used where verified site photography is not yet published. Dated, geotagged photography captured by our field officers during inspection is held on file for every verified listing and is released to clients on engagement, together with the inspection record. We do not publish photographs we have not taken ourselves, and we do not use stock imagery of properties we have not inspected.</p>
          </div>

          {/* No Results */}
          <div id="opp-no-results" style={{ display: 'none', textAlign: 'center', padding: '5rem 2rem' }}>
            <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>🔍</div>
            <h3 style={{ marginBottom: '.75rem' }}>No listings match your current filters</h3>
            <p className="body-sm" style={{ marginBottom: '1.5rem' }}>Try adjusting your filters or search terms - or enquire about our off-market portfolio.</p>
            <button onClick={(event) => { window.resetOppFilters() }} className="btn btn-outline">Clear All Filters</button>
          </div>

          {/* ── VERIFIED SOURCES STRIP ── */}
          <div style={{ marginTop: '4rem', padding: '3rem', background: 'var(--white)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--border-light)' }}>
            <div className="eyebrow" style={{ justifyContent: 'center', marginBottom: '.5rem' }}>Our Verified Sources</div>
            <h3 style={{ textAlign: 'center', fontFamily: 'var(--font-display)', fontSize: '1.8rem', marginBottom: '.75rem', fontWeight: 400 }}>
              Accredited Housing &amp; Financing Sources
            </h3>
            <p style={{ textAlign: 'center', color: 'var(--ink-soft)', fontSize: '.88rem', maxWidth: '640px', margin: '0 auto 2.5rem', lineHeight: '1.7' }}>
              Every organisation on our platform has been assessed against Fair Deal Properties' institutional verification standard. Click any verified source below to filter and view its verified listings and financing allocations.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '1.5rem', alignItems: 'center' }}>
              <div
                className="partner-badge"
                onClick={() => handleSelectSource('mreif')}
                title="Browse listings from MREIF (Mortgage REIF)"
                role="button"
                tabIndex={0}
              >
                <div className="partner-logo-box" style={{ background: 'linear-gradient(135deg,#1e3a5f,#2a4f80)' }}>MREIF</div>
                <div className="partner-label">Mortgage REIF</div>
              </div>
              <div
                className="partner-badge"
                onClick={() => handleSelectSource('fhf')}
                title="Browse listings from Family Homes Fund"
                role="button"
                tabIndex={0}
              >
                <div className="partner-logo-box" style={{ background: 'linear-gradient(135deg,#2a5c2a,#3a7a3a)' }}>FHF</div>
                <div className="partner-label">Family Homes Fund</div>
              </div>
              <div
                className="partner-badge"
                onClick={() => handleSelectSource('fha')}
                title="Browse listings from Federal Housing Authority"
                role="button"
                tabIndex={0}
              >
                <div className="partner-logo-box" style={{ background: 'linear-gradient(135deg,#4a2060,#6a3080)' }}>FHA</div>
                <div className="partner-label">Fed. Housing Auth.</div>
              </div>
              <div
                className="partner-badge"
                onClick={() => handleSelectSource('fmbn')}
                title="Browse listings from Federal Mortgage Bank of Nigeria"
                role="button"
                tabIndex={0}
              >
                <div className="partner-logo-box" style={{ background: 'linear-gradient(135deg,#5c3300,#7a4500)' }}>FMBN</div>
                <div className="partner-label">Fed. Mortgage Bank</div>
              </div>
              <div
                className="partner-badge"
                onClick={() => handleSelectSource('pmi')}
                title="Browse listings from Primary Mortgage Institutions"
                role="button"
                tabIndex={0}
              >
                <div className="partner-logo-box" style={{ background: 'linear-gradient(135deg,#1e3d4a,#2a5560)' }}>PMIs</div>
                <div className="partner-label">Mortgage Institutions</div>
              </div>
              <div
                className="partner-badge"
                onClick={() => handleSelectSource('developer')}
                title="Browse listings from Vetted Private Developers"
                role="button"
                tabIndex={0}
              >
                <div className="partner-logo-box" style={{ background: 'var(--forest)' }}>DEV</div>
                <div className="partner-label">Vetted Developers</div>
              </div>
            </div>
            <p style={{ textAlign: 'center', fontSize: '11px', color: 'var(--ink-muted)', marginTop: '2rem', letterSpacing: '.08em' }}>
              All institutional sources are disclosed. Advisory fees apply to facilitated engagements. FDP does not receive undisclosed commissions from any partner. Our advice is always independent.
            </p>
          </div>

          {/* ── PROPERTY ALERT SIGNUP ── */}
          <div className="opp-alert-band">
            <div>
              <div className="eyebrow" style={{ color: 'rgba(201,168,76,.7)' }}>Never Miss An Opportunity</div>
              <h3 style={{ color: 'var(--white)', fontFamily: 'var(--font-display)', fontSize: '2rem', fontWeight: '300', marginBottom: '.75rem' }}>Set a <em style={{ fontStyle: 'italic', color: 'var(--gold-light)' }}>Property Alert</em></h3>
              <p style={{ color: 'rgba(255,255,255,.6)', fontSize: '.9rem', lineHeight: '1.75' }}>Tell us your criteria. We'll notify you the moment a verified opportunity matches - before it goes public.</p>
            </div>
            <div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '.75rem' }} id="alert-form">
                <input type="email" id="alert-email" placeholder="Your email address" style={{ fontFamily: 'var(--font-body)', fontSize: '13px', padding: '12px 16px', borderRadius: 'var(--radius-sm)', border: '1px solid rgba(255,255,255,.15)', background: 'rgba(255,255,255,.08)', color: 'var(--white)', outline: 'none', width: '100%' }} onFocus={(event) => { event.currentTarget.style.borderColor = 'rgba(201,168,76,.5)' }} onBlur={(event) => { event.currentTarget.style.borderColor = 'rgba(255,255,255,.15)' }} onInput={(event) => { event.currentTarget.style.color = 'white' }} />
                <select
                  id="alert-type"
                  style={{
                    fontFamily: 'var(--font-body)',
                    fontSize: '13px',
                    padding: '12px 36px 12px 16px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid rgba(255,255,255,.15)',
                    background: 'rgba(255,255,255,.08)',
                    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='rgba(255,255,255,0.7)' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'right 14px center',
                    color: 'var(--white)',
                    outline: 'none',
                    width: '100%',
                    appearance: 'none',
                    cursor: 'pointer'
                  }}
                >
                  <option value="" style={{ color: '#6b7280', backgroundColor: '#ffffff' }}>Property type preference</option>
                  <option value="Residential" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Residential</option>
                  <option value="Commercial" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Commercial</option>
                  <option value="Land" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Land</option>
                  <option value="Affordable Housing" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Affordable Housing</option>
                  <option value="All Types" style={{ color: '#111827', backgroundColor: '#ffffff' }}>All Types</option>
                </select>
                <select
                  id="alert-budget"
                  style={{
                    fontFamily: 'var(--font-body)',
                    fontSize: '13px',
                    padding: '12px 36px 12px 16px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid rgba(255,255,255,.15)',
                    background: 'rgba(255,255,255,.08)',
                    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='rgba(255,255,255,0.7)' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
                    backgroundRepeat: 'no-repeat',
                    backgroundPosition: 'right 14px center',
                    color: 'var(--white)',
                    outline: 'none',
                    width: '100%',
                    appearance: 'none',
                    cursor: 'pointer'
                  }}
                >
                  <option value="" style={{ color: '#6b7280', backgroundColor: '#ffffff' }}>Budget range</option>
                  <option value="Under ₦30M" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Under ₦30M</option>
                  <option value="₦30M - ₦100M" style={{ color: '#111827', backgroundColor: '#ffffff' }}>₦30M - ₦100M</option>
                  <option value="₦100M - ₦300M" style={{ color: '#111827', backgroundColor: '#ffffff' }}>₦100M - ₦300M</option>
                  <option value="Above ₦300M" style={{ color: '#111827', backgroundColor: '#ffffff' }}>Above ₦300M</option>
                </select>
                {alertError && (
                  <div role="alert" style={{ background: 'rgba(239,68,68,.18)', border: '1px solid rgba(252,165,165,.45)', color: '#fecaca', borderRadius: 'var(--radius-sm)', padding: '9px 12px', fontSize: '12px', lineHeight: 1.5 }}>
                    ⚠️ {alertError}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleAlertSubmit}
                  disabled={alertSubmitting}
                  style={{ background: 'var(--gold)', color: 'var(--forest)', fontFamily: 'var(--font-body)', fontSize: '13px', fontWeight: '700', padding: '13px', borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer', letterSpacing: '.06em', transition: 'background .2s', opacity: alertSubmitting ? 0.7 : 1 }}
                  onMouseOver={(event) => { if (!alertSubmitting) event.currentTarget.style.background = '#e8d080' }}
                  onMouseOut={(event) => { if (!alertSubmitting) event.currentTarget.style.background = 'var(--gold)' }}
                >
                  {alertSubmitting ? 'ACTIVATING…' : 'ACTIVATE MY PROPERTY ALERT →'}
                </button>
              </div>
              <div id="alert-success" style={{ display: 'none', background: 'rgba(201,168,76,.15)', border: '1px solid rgba(201,168,76,.3)', borderRadius: 'var(--radius-md)', padding: '1.25rem', color: 'var(--gold-light)', fontSize: '.9rem', textAlign: 'center', lineHeight: '1.7' }}>
                ✓ Alert activated {alertRef && <span id="alert-ref-val" style={{ fontWeight: '700', marginLeft: '4px' }}>({alertRef})</span>}. You'll be among the first to know about matching opportunities.
              </div>
            </div>
          </div>

          {/* ── OFF-MARKET ACCESS CTA ── */}
          <div style={{ marginTop: '2.5rem', background: 'var(--cream-mid)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', padding: '2.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '2rem', flexWrap: 'wrap' }}>
            <div>
              <div className="eyebrow">Off-Market Portfolio</div>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.5rem', marginBottom: '.5rem' }}>Not all our best deals are visible here.</h3>
              <p className="body-sm" style={{ maxWidth: '520px' }}>Our highest-value opportunities are shared exclusively with verified, registered advisory clients. Book a consultation and we'll match you to off-market listings that fit your mandate - before they reach anyone else.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '.75rem', flexShrink: '0' }}>
              <Link href="/contact" className="btn btn-primary">Request Private Access →</Link>
              <Link href="/how-it-works" className="btn btn-outline" style={{ textAlign: 'center' }}>How It Works</Link>
            </div>
          </div>

        </div>{/* end container */}
      </section>{/* end marketplace body */}

      {/* ── ENQUIRY MODAL ── */}
      <div
        id="opp-modal"
        onClick={(e) => {
          if (e.target === e.currentTarget && typeof window !== 'undefined' && typeof window.closeEnquiry === 'function') {
            window.closeEnquiry();
          }
        }}
        style={{ display: 'none', position: 'fixed', inset: '0', zIndex: '1000', background: 'rgba(0,0,0,.6)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
      >
        <div style={{ background: 'var(--white)', borderRadius: 'var(--radius-xl)', maxWidth: '560px', width: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 24px 80px rgba(0,0,0,.35)', position: 'relative' }}>
          <div style={{ background: 'var(--forest)', padding: 'clamp(1.25rem,3vw,2rem) clamp(1.25rem,3vw,2rem) 1.35rem', borderRadius: 'var(--radius-xl) var(--radius-xl) 0 0' }}>
            <button onClick={(event) => { window.closeEnquiry() }} style={{ position: 'absolute', top: '1.1rem', right: '1.1rem', background: 'rgba(255,255,255,.12)', border: 'none', color: 'white', width: '32px', height: '32px', borderRadius: '50%', cursor: 'pointer', fontSize: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
            <div style={{ fontSize: '10px', letterSpacing: '.2em', textTransform: 'uppercase', color: 'rgba(201,168,76,.7)', marginBottom: '.5rem' }}>Property Enquiry</div>
            <div id="modal-title" style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(1.15rem,2.4vw,1.35rem)', color: 'white', fontWeight: '400', lineHeight: '1.25', marginBottom: '.25rem', paddingRight: '2rem' }}>Property Name</div>
            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span id="modal-price" style={{ fontFamily: 'var(--font-body), system-ui, sans-serif', fontSize: '1.35rem', fontWeight: '700', letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', color: 'var(--gold-light)' }}>₦ -</span>
              <span id="modal-source" style={{ fontSize: '11px', background: 'rgba(201,168,76,.2)', color: 'var(--gold-light)', padding: '3px 10px', borderRadius: '50px', letterSpacing: '.08em' }}></span>
            </div>
          </div>
          <form onSubmit={handleEnquirySubmit} noValidate style={{ padding: 'clamp(1.2rem,3vw,2rem)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {enquiryDraftRestored && (
              <div style={{
                background: 'rgba(201,168,76,.12)',
                border: '1px solid var(--gold)',
                borderRadius: '6px',
                padding: '8px 12px',
                fontSize: '12px',
                color: 'var(--forest)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <span>✓ <strong>Draft Restored:</strong> Your previously entered details have been preserved.</span>
                <button
                  type="button"
                  onClick={clearEnquiryDraft}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#b91c1c',
                    textDecoration: 'underline',
                    cursor: 'pointer',
                    fontSize: '11px',
                    fontWeight: 600,
                  }}
                >
                  Clear draft
                </button>
              </div>
            )}
            {submitError && (
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: '6px', padding: '10px 14px', fontSize: '12px' }}>
                ⚠️ {submitError}
              </div>
            )}
            <div className="form-grid">
              <div>
                <label className="form-label">First Name *</label>
                <input
                  type="text"
                  name="firstName"
                  required={true}
                  placeholder="Adebayo"
                  className="form-input"
                  style={{ width: '100%' }}
                  value={enquiryValues.firstName}
                  onChange={handleEnquiryChange}
                />
              </div>
              <div>
                <label className="form-label">Last Name *</label>
                <input
                  type="text"
                  name="lastName"
                  required={true}
                  placeholder="Okonkwo"
                  className="form-input"
                  style={{ width: '100%' }}
                  value={enquiryValues.lastName}
                  onChange={handleEnquiryChange}
                />
              </div>
            </div>
            <div>
              <label className="form-label">Email Address *</label>
              <input
                type="email"
                name="email"
                required={true}
                placeholder="you@example.com"
                className="form-input"
                style={{ width: '100%' }}
                value={enquiryValues.email}
                onChange={handleEnquiryChange}
              />
            </div>
            <div>
              <label className="form-label">Phone / WhatsApp *</label>
              <input
                type="tel"
                name="phone"
                inputMode="tel"
                maxLength={20}
                required={true}
                placeholder="08012345678 or +2348012345678"
                className="form-input"
                style={{ width: '100%' }}
                value={enquiryValues.phone}
                onChange={handleEnquiryChange}
              />
            </div>
            <div>
              <label className="form-label">Preferred Viewing / Consultation Date (Optional)</label>
              <input
                type="date"
                name="preferredDate"
                className="form-input"
                style={{ width: '100%' }}
                value={enquiryValues.preferredDate}
                onChange={handleEnquiryChange}
              />
            </div>
            <div>
              <label className="form-label">I am a...</label>
              <select
                className="form-select"
                name="buyerType"
                style={{ width: '100%' }}
                value={enquiryValues.buyerType}
                onChange={handleEnquiryChange}
              >
                <option>Local buyer (Nigeria-based)</option>
                <option>Diaspora buyer (UK / Europe)</option>
                <option>Diaspora buyer (USA / Canada)</option>
                <option>Investor / Corporate buyer</option>
                <option>Developer / Joint Venture partner</option>
              </select>
            </div>
            <div>
              <label className="form-label">Financing Requirement</label>
              <select
                className="form-select"
                name="financing"
                style={{ width: '100%' }}
                value={enquiryValues.financing}
                onChange={handleEnquiryChange}
              >
                <option>Full cash purchase</option>
                <option>NHF Mortgage (FMBN)</option>
                <option>PMI Commercial Mortgage</option>
                <option>Bridge Financing</option>
                <option>Not yet decided - need advisory</option>
              </select>
            </div>
            <div>
              <label className="form-label">Message / Specific Requirements</label>
              <textarea
                name="message"
                className="form-textarea"
                placeholder="Tell us your timeline, specific needs, or any questions about this property…"
                style={{ minHeight: '90px', width: '100%' }}
                value={enquiryValues.message}
                onChange={handleEnquiryChange}
              />
            </div>
            <div style={{ background: 'var(--cream)', borderRadius: 'var(--radius-sm)', padding: '1rem', fontSize: '11px', color: 'var(--ink-muted)', lineHeight: '1.7' }}>
              We use your details under NDPA 2023 s.25 to respond to this property enquiry. Our website runs on servers in the Republic of Ireland and our email is hosted in the United States. See our{' '}
              <Link
                href="/privacy-notice"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--forest)', textDecoration: 'underline', fontWeight: 600 }}
              >
                Privacy Notice ↗
              </Link>{' '}
              and{' '}
              <Link
                href="/data-rights"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--forest)', textDecoration: 'underline', fontWeight: 600 }}
              >
                Data Rights Portal ↗
              </Link>
              . We will not add you to a marketing list from this form.
            </div>
            {submitError && (
              <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: '6px', padding: '10px 14px', fontSize: '12px' }}>
                ⚠️ {submitError}
              </div>
            )}
            <button type="submit" disabled={submitting} className="form-submit" style={{ width: '100%', justifyContent: 'center', fontSize: '14px', padding: '16px', opacity: submitting ? 0.7 : 1, cursor: submitting ? 'not-allowed' : 'pointer' }}>
              {submitting ? 'Transmitting Enquiry…' : "Send Enquiry – We'll Respond Promptly →"}
            </button>
          </form>
          <div id="modal-success" style={{ display: 'none', padding: '2.5rem 1.75rem', textAlign: 'center' }}>
            <div style={{ fontSize: '3rem', marginBottom: '1rem', color: 'var(--forest)' }}>✓</div>
            <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.8rem', marginBottom: '.5rem' }}>Enquiry Received</h3>

            {/* Explicit instruction telling the user to copy their reference code */}
            <div style={{
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              borderRadius: 'var(--radius-sm)',
              padding: '10px 14px',
              color: '#065f46',
              fontSize: '12.5px',
              fontWeight: 600,
              maxWidth: '430px',
              margin: '0 auto 1.25rem auto',
              lineHeight: 1.5,
            }}>
              📌 <strong>Please copy your tracking reference below:</strong> Keep this code safe for your records and follow-ups with our advisors.
            </div>

            <div style={{
              background: 'var(--cream)',
              border: '1px solid var(--border-light)',
              borderRadius: 'var(--radius-sm)',
              padding: '.75rem 1.25rem',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '.75rem',
              marginBottom: '1.25rem',
              flexWrap: 'wrap',
            }}>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--forest)', fontWeight: 700 }}>
                Tracking Reference: <span id="modal-ref-val">{submissionRef || 'FDP-ENQ-RECORDED'}</span>
              </span>
              <button
                type="button"
                onClick={handleCopyRef}
                style={{
                  background: copiedRef ? 'var(--forest)' : '#ffffff',
                  color: copiedRef ? '#ffffff' : 'var(--forest)',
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
                title="Copy tracking code"
              >
                {copiedRef ? '✓ Copied!' : '📋 Copy Code'}
              </button>
            </div>

            <p className="body-sm" style={{ marginBottom: '1.5rem', maxWidth: '400px', marginLeft: 'auto', marginRight: 'auto', color: 'var(--ink-muted)' }}>
              A named Fair Deal Properties advisor will contact you promptly. Thank you for your interest.
            </p>
            <button onClick={() => { if (typeof window !== 'undefined' && typeof window.closeEnquiry === 'function') window.closeEnquiry(); }} className="btn btn-primary" style={{ padding: '12px 32px' }}>
              Close
            </button>
          </div>
        </div>
      </div>

      {/* ── SAVED PROPERTIES TRAY ── */}
      <div id="saved-tray" style={{ display: 'none', position: 'fixed', bottom: '1.5rem', right: '1.5rem', zIndex: '500', background: 'var(--forest)', color: 'white', borderRadius: 'var(--radius-lg)', padding: '1rem 1.5rem', boxShadow: 'var(--shadow-lg)', alignItems: 'center', gap: '.75rem', fontSize: '13px', cursor: 'pointer', maxWidth: '280px' }} onClick={(event) => { window.showSavedProperties() }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="var(--gold-light)" stroke="var(--gold-light)" strokeWidth="1"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>
        <span><span id="saved-count">0</span> saved propert<span id="saved-plural">y</span></span>
        <span style={{ color: 'var(--gold-light)', fontWeight: '600', fontSize: '11px', letterSpacing: '.08em' }}>VIEW →</span>
      </div>

      {/* ── PROPERTY DOSSIER & MULTI-PHOTO GALLERY MODAL ── */}
      {detailListing && (() => {
        const photos = parseImageUrls(detailListing.image);
        const displayPhotos = photos.length > 0 ? photos : ['/assets/illustrations/i2.svg'];
        const currentPhoto = displayPhotos[detailPhotoIdx] || displayPhotos[0];
        const isReal = currentPhoto && !currentPhoto.startsWith('/assets/illustrations/');

        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(13,43,30,0.75)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1200,
              padding: '20px',
            }}
            onClick={() => setDetailListing(null)}
          >
            <div
              style={{
                background: '#ffffff',
                borderRadius: '14px',
                maxWidth: '820px',
                width: '100%',
                maxHeight: '92vh',
                overflowY: 'auto',
                boxShadow: '0 25px 60px rgba(0,0,0,0.35)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Photo Carousel Header */}
              <div style={{ position: 'relative', height: 'clamp(200px, 42vw, 360px)', background: '#0d2b1e', overflow: 'hidden' }}>
                <img
                  src={currentPhoto}
                  alt={detailListing.title}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: isReal ? 'cover' : 'contain',
                    padding: isReal ? 0 : '24px',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setDetailListing(null)}
                  style={{
                    position: 'absolute',
                    top: '16px',
                    right: '16px',
                    width: '36px',
                    height: '36px',
                    borderRadius: '50%',
                    background: 'rgba(0,0,0,0.65)',
                    color: '#ffffff',
                    border: 'none',
                    fontSize: '18px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  ✕
                </button>

                {displayPhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setDetailPhotoIdx((prev) => (prev - 1 + displayPhotos.length) % displayPhotos.length)}
                      style={{
                        position: 'absolute',
                        left: '14px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: '38px',
                        height: '38px',
                        borderRadius: '50%',
                        background: 'rgba(0,0,0,0.65)',
                        color: '#fff',
                        border: 'none',
                        fontSize: '18px',
                        cursor: 'pointer',
                      }}
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailPhotoIdx((prev) => (prev + 1) % displayPhotos.length)}
                      style={{
                        position: 'absolute',
                        right: '14px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: '38px',
                        height: '38px',
                        borderRadius: '50%',
                        background: 'rgba(0,0,0,0.65)',
                        color: '#fff',
                        border: 'none',
                        fontSize: '18px',
                        cursor: 'pointer',
                      }}
                    >
                      ›
                    </button>
                    <div
                      style={{
                        position: 'absolute',
                        bottom: '12px',
                        right: '16px',
                        background: 'rgba(0,0,0,0.72)',
                        color: '#fff',
                        fontSize: '12px',
                        fontWeight: 600,
                        padding: '4px 10px',
                        borderRadius: '999px',
                      }}
                    >
                      Photo {detailPhotoIdx + 1} of {displayPhotos.length}
                    </div>
                  </>
                )}
              </div>

              {/* Thumbnail Strip if multiple photos */}
              {displayPhotos.length > 1 && (
                <div style={{ display: 'flex', gap: '8px', padding: '12px 24px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', overflowX: 'auto' }}>
                  {displayPhotos.map((ph, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setDetailPhotoIdx(idx)}
                      style={{
                        width: '64px',
                        height: '48px',
                        borderRadius: '6px',
                        overflow: 'hidden',
                        border: idx === detailPhotoIdx ? '2px solid var(--forest)' : '1px solid #cbd5e1',
                        padding: 0,
                        cursor: 'pointer',
                        flexShrink: 0,
                        opacity: idx === detailPhotoIdx ? 1 : 0.65,
                      }}
                    >
                      <img src={ph} alt={`Thumb ${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </button>
                  ))}
                </div>
              )}

              {/* Property Dossier Body */}
              <div style={{ padding: 'clamp(16px, 3vw, 28px)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap', marginBottom: '16px' }}>
                  <div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
                      <span style={{ background: '#ecfdf5', color: '#065f46', padding: '3px 10px', borderRadius: '4px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
                        ✓ {detailListing.verificationStatus || 'FDP Verified Mandate'}
                      </span>
                      <span style={{ background: '#f1f5f9', color: '#334155', padding: '3px 10px', borderRadius: '4px', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
                        {detailListing.source} · {detailListing.propertyType}
                      </span>
                    </div>
                    <h2 style={{ fontSize: '22px', fontWeight: 700, color: 'var(--forest)', margin: 0 }}>
                      {detailListing.title}
                    </h2>
                    <div style={{ fontSize: '13.5px', color: '#64748b', marginTop: '4px' }}>
                      📍 {detailListing.location} · {detailListing.specification}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '11px', color: '#64748b', textTransform: 'uppercase', letterSpacing: '.08em' }}>
                      {detailListing.priceLabel || 'Verified Price'}
                    </div>
                    <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--forest)' }}>
                      {formatPrice(detailListing.priceMillionsNGN, detailListing.priceDisplay)}
                    </div>
                    {currency === 'NGN' &&
                      detailListing.priceDisplay &&
                      detailListing.priceDisplay !== formatPrice(detailListing.priceMillionsNGN, detailListing.priceDisplay) && (
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                          Exact: {detailListing.priceDisplay}
                        </div>
                      )}
                  </div>
                </div>

                <p style={{ fontSize: '14px', lineHeight: 1.7, color: '#334155', marginBottom: '20px' }}>
                  {detailListing.description}
                </p>

                {Array.isArray(detailListing.amenities) && detailListing.amenities.length > 0 && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '24px' }}>
                    {detailListing.amenities.map((am, i) => (
                      <span key={i} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: '5px 12px', borderRadius: '6px', fontSize: '12px', color: '#334155', fontWeight: 500 }}>
                        {am}
                      </span>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', paddingTop: '18px', borderTop: '1px solid #e2e8f0' }}>
                  <Link
                    href={`/inspections?property=${encodeURIComponent(detailListing.title)}&location=${encodeURIComponent(detailListing.location || detailListing.city || 'Abuja FCT - within city')}`}
                    style={{
                      padding: '11px 20px',
                      border: '1.5px solid var(--forest)',
                      borderRadius: '6px',
                      color: 'var(--forest)',
                      fontWeight: 700,
                      fontSize: '13px',
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    🔍 Request Physical Inspection on This Property →
                  </Link>

                  <button
                    type="button"
                    onClick={() => {
                      const target = detailListing;
                      setDetailListing(null);
                      if (typeof window !== 'undefined' && typeof window.openEnquiry === 'function') {
                        window.openEnquiry(target.title, target.priceDisplay, target.verificationStatus || 'FDP Verified');
                      }
                    }}
                    style={{
                      padding: '12px 24px',
                      background: 'var(--forest)',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      fontWeight: 700,
                      fontSize: '13px',
                      cursor: 'pointer',
                    }}
                  >
                    Enquire / Book Private Viewing →
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
