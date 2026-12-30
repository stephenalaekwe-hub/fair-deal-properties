// ══════════════════════════════════════════════════════════════════════════════
// FAIR DEAL PROPERTIES LTD - POSTGRESQL DATABASE CLIENT
// ══════════════════════════════════════════════════════════════════════════════

import { createHash } from 'crypto';
import bcrypt from 'bcryptjs';
import { Pool, type PoolConfig } from 'pg';
import { listings as defaultListings, type Listing, type ListingSource, type PropertyType, type City, type ListingSort } from '@/data/listings';
import { financingRoutes as defaultFinancingRoutes, type FinancingRoute } from '@/data/financing';
import { getTestAgents } from './agentsStore';
import { getScrapedLogs, getScrapedLogsAsync } from './scrapedStore';

let pool: Pool | null = null;
let schemaInitialized = false;
const inMemoryNotificationReads = new Map<string, string>();
const inMemoryMediaStore = new Map<string, { mimeType: string; base64Data: string; fileName?: string }>();
const inMemoryListingOverrides = new Map<string, Partial<Listing> & { isDeleted?: boolean }>();
const inMemoryCustomListings: Listing[] = [];
const inMemoryFinancingOverrides = new Map<string, Partial<FinancingRoute>>();

export async function ensureSchemaColumns(p: Pool): Promise<void> {
  if (schemaInitialized) return;
  try {
    await Promise.all([
      p.query(`
        CREATE TABLE IF NOT EXISTS listings (
          id serial PRIMARY KEY,
          slug text UNIQUE NOT NULL,
          title text NOT NULL,
          subtitle text,
          source text DEFAULT 'fdp',
          property_type text DEFAULT 'residential',
          city text DEFAULT 'abuja',
          diaspora_friendly boolean DEFAULT false,
          mortgage_eligible boolean DEFAULT false,
          affordable boolean DEFAULT false,
          off_plan boolean DEFAULT false,
          price_millions_ngn numeric,
          price_display text,
          price_label text DEFAULT 'Verified Price',
          listed_on text,
          image text,
          image_alt text,
          badges jsonb DEFAULT '[]'::jsonb,
          location text,
          specification text,
          description text,
          tags jsonb DEFAULT '[]'::jsonb,
          amenities jsonb DEFAULT '[]'::jsonb,
          verification_status text,
          assigned_agent text,
          assigned_agent_id text,
          is_deleted boolean DEFAULT false,
          created_at timestamp with time zone DEFAULT now(),
          updated_at timestamp with time zone DEFAULT now()
        );
      `).catch(() => {}),
      p.query(`
        ALTER TABLE listings
        ADD COLUMN IF NOT EXISTS assigned_agent text,
        ADD COLUMN IF NOT EXISTS assigned_agent_id text,
        ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false,
        ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone DEFAULT now();
      `).catch(() => {}),
      p.query(`
        ALTER TABLE inspections
        ADD COLUMN IF NOT EXISTS assigned_agent text,
        ADD COLUMN IF NOT EXISTS assigned_agent_id text,
        ADD COLUMN IF NOT EXISTS agent_id text,
        ADD COLUMN IF NOT EXISTS report_url text,
        ADD COLUMN IF NOT EXISTS officer_name text,
        ADD COLUMN IF NOT EXISTS current_step_done boolean DEFAULT false,
        ADD COLUMN IF NOT EXISTS stage_history jsonb DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS status text,
        ADD COLUMN IF NOT EXISTS outcome text,
        ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone;
      `).catch(() => {}),
      p.query(`
        ALTER TABLE submissions
        ADD COLUMN IF NOT EXISTS assigned_agent text,
        ADD COLUMN IF NOT EXISTS assigned_agent_id text,
        ADD COLUMN IF NOT EXISTS status text,
        ADD COLUMN IF NOT EXISTS outcome text,
        ADD COLUMN IF NOT EXISTS closed_by text,
        ADD COLUMN IF NOT EXISTS closed_at timestamp with time zone,
        ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone;
      `).catch(() => {}),
      p.query(`
        CREATE TABLE IF NOT EXISTS notification_reads (
          user_key text NOT NULL,
          section text NOT NULL,
          last_seen_at timestamp with time zone NOT NULL DEFAULT now(),
          PRIMARY KEY (user_key, section)
        );
      `).catch(() => {}),
      p.query(`
        CREATE TABLE IF NOT EXISTS uploaded_media (
          id text PRIMARY KEY,
          mime_type text NOT NULL DEFAULT 'image/jpeg',
          base64_data text NOT NULL,
          file_name text,
          created_at timestamp with time zone NOT NULL DEFAULT now()
        );
      `).catch(() => {}),
      p.query(`
        CREATE TABLE IF NOT EXISTS financing_routes (
          id text PRIMARY KEY,
          name text NOT NULL,
          institution text NOT NULL,
          interest_rate_pct numeric,
          max_term_years integer,
          min_equity_pct numeric,
          eligibility text,
          best_for text,
          constraints text,
          last_verified text,
          verification_note text,
          updated_at timestamp with time zone DEFAULT now()
        );
      `).catch(() => {}),
      p.query(`
        CREATE TABLE IF NOT EXISTS scraped_telemetry_logs (
          id text PRIMARY KEY,
          source_portal text NOT NULL,
          portal_url text,
          target_benchmark text NOT NULL,
          previous_rate_pct numeric,
          detected_rate_pct numeric,
          previous_price_millions_ngn numeric,
          detected_price_millions_ngn numeric,
          detected_price_display text,
          route_id text,
          listing_slug text,
          listing_title text,
          portal_reachable boolean DEFAULT true,
          status text NOT NULL DEFAULT 'PENDING_REVIEW',
          detected_at timestamp with time zone NOT NULL DEFAULT now(),
          applied_at timestamp with time zone
        );
      `).catch(() => {}),
      p.query(`
        UPDATE users
        SET email = 'stephen@fdealproperties.com',
            name = CASE WHEN name IN ('FDP Principal Admin', 'Admin', 'Super Admin') THEN 'Sir Stephen Alaekwe (Principal Admin)' ELSE name END
        WHERE LOWER(email) IN ('admin@fdealproperties.com', 'admin@fairdealng.com')
          AND NOT EXISTS (SELECT 1 FROM users WHERE LOWER(email) = 'stephen@fdealproperties.com');
      `).catch(() => {}),
    ]);

    // Optional env-driven bootstrap or emergency password reset for Principal Admin
    // (Credentials live strictly in AWS Amplify env vars, never in source code)
    const bootstrapPwd = (process.env.FDP_ADMIN_INITIAL_PASSWORD || '').trim();
    const resetPwd = (process.env.FDP_ADMIN_RESET_PASSWORD || '').trim();
    if (resetPwd.length >= 8) {
      const hash = await bcrypt.hash(resetPwd, 10);
      const updated = await p
        .query(
          `UPDATE users
           SET password_hash = $1, active = true
           WHERE LOWER(email) = 'stephen@fdealproperties.com'`,
          [hash]
        )
        .catch(() => ({ rowCount: 0 }));
      if (!updated.rowCount) {
        await p
          .query(
            `INSERT INTO users (name, email, password_hash, role, phone, active)
             VALUES ($1, $2, $3, 'SUPER_ADMIN', $4, true)
             ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, active = true`,
            ['Sir Stephen Alaekwe (Principal Admin)', 'stephen@fdealproperties.com', hash, '+2349049924198']
          )
          .catch(() => {});
      }
    } else if (bootstrapPwd.length >= 8) {
      const existing = await p
        .query(`SELECT id FROM users WHERE LOWER(email) = 'stephen@fdealproperties.com' LIMIT 1`)
        .catch(() => ({ rows: [] }));
      if (existing.rows.length === 0) {
        const hash = await bcrypt.hash(bootstrapPwd, 10);
        await p
          .query(
            `INSERT INTO users (name, email, password_hash, role, phone, active)
             VALUES ($1, $2, $3, 'SUPER_ADMIN', $4, true)
             ON CONFLICT (email) DO NOTHING`,
            ['Sir Stephen Alaekwe (Principal Admin)', 'stephen@fdealproperties.com', hash, '+2349049924198']
          )
          .catch(() => {});
      }
    }

    schemaInitialized = true;
  } catch {
    // Non-fatal if read-only replica
  }
}

export async function saveUploadedMedia(
  mimeType: string,
  base64Data: string,
  fileName?: string
): Promise<string> {
  const hash = createHash('sha1').update(base64Data).digest('hex').slice(0, 24);
  const id = `img_${hash}`;
  const cleanMime = mimeType || 'image/jpeg';
  inMemoryMediaStore.set(id, { mimeType: cleanMime, base64Data, fileName });

  const p = getDbPool();
  if (p) {
    try {
      await ensureSchemaColumns(p);
      await p.query(
        `INSERT INTO uploaded_media (id, mime_type, base64_data, file_name)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [id, cleanMime, base64Data, fileName || null]
      );
    } catch (err) {
      console.warn('[fdp:db] saveUploadedMedia warning:', err);
    }
  }
  return `/api/media/${id}`;
}

export async function getUploadedMediaById(
  id: string
): Promise<{ mimeType: string; base64Data: string; fileName?: string } | null> {
  if (!id) return null;
  const cached = inMemoryMediaStore.get(id);
  if (cached) return cached;

  const p = getDbPool();
  if (!p) return null;

  try {
    await ensureSchemaColumns(p);
    const res = await p.query(
      `SELECT mime_type as "mimeType", base64_data as "base64Data", file_name as "fileName"
       FROM uploaded_media
       WHERE id = $1
       LIMIT 1`,
      [id]
    );
    if (res.rows[0]?.base64Data) {
      const record = {
        mimeType: res.rows[0].mimeType || 'image/jpeg',
        base64Data: res.rows[0].base64Data,
        fileName: res.rows[0].fileName || undefined,
      };
      inMemoryMediaStore.set(id, record);
      return record;
    }
  } catch (err) {
    console.warn('[fdp:db] getUploadedMediaById warning:', err);
  }
  return null;
}

export async function offloadSinglePhotoUrl(url: string): Promise<string> {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed.startsWith('data:')) return trimmed;
  const match = trimmed.match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (!match) return trimmed;
  const mimeType = match[1] || 'image/jpeg';
  const base64Data = match[2].replace(/\s+/g, '');
  return saveUploadedMedia(mimeType, base64Data);
}

export async function offloadPhotoArray(urls: string[]): Promise<string[]> {
  if (!Array.isArray(urls) || urls.length === 0) return [];
  const results: string[] = [];
  for (const u of urls) {
    const offloaded = await offloadSinglePhotoUrl(u);
    if (offloaded && !results.includes(offloaded)) {
      results.push(offloaded);
    }
  }
  return results;
}

export function serializePhotoList(urls: string[]): string {
  const clean = urls.map((u) => u.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  return JSON.stringify(clean);
}

export function getDbPool(): Pool | null {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return null;
  }

  if (!pool) {
    const config: PoolConfig = {
      connectionString,
      ssl: {
        rejectUnauthorized: false,
      },
      max: Number(process.env.FDP_DB_POOL_MAX ?? 5),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 8000,
      application_name: 'fdp-nextjs-live',
    };

    pool = new Pool(config);
    pool.on('error', (err) => {
      console.error('[fdp:db] Idle pool client error:', err.message);
    });
  }

  return pool;
}

export async function query<T = any>(sql: string, params: any[] = []): Promise<T[]> {
  const p = getDbPool();
  if (!p) throw new Error('Database not configured. DATABASE_URL is missing.');
  const res = await p.query(sql, params);
  return res.rows as T[];
}

// ─── Listings Queries ────────────────────────────────────────────────────────

export function inferMillionsFromDisplay(priceDisplay?: string | null): number | null {
  if (!priceDisplay) return null;
  const s = String(priceDisplay).trim();
  if (!s) return null;
  const billionMatch = s.match(/([\d,.]+)\s*(b|bn|billion)/i);
  if (billionMatch) {
    const val = parseFloat(billionMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(val)) return Math.round(val * 1000 * 100) / 100;
  }
  const millionMatch = s.match(/([\d,.]+)\s*(m|mn|million)/i);
  if (millionMatch) {
    const val = parseFloat(millionMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(val)) return Math.round(val * 100) / 100;
  }
  const digitsOnly = s.replace(/[^0-9.]/g, '');
  if (!digitsOnly) return null;
  const num = parseFloat(digitsOnly);
  if (Number.isNaN(num) || num <= 0) return null;
  if (num >= 100000) {
    return Math.round((num / 1000000) * 100) / 100;
  }
  return Math.round(num * 100) / 100;
}

export function formatNairaDisplayFromMillions(millions?: number | null): string {
  if (millions === null || millions === undefined || Number.isNaN(Number(millions))) return '';
  const m = Number(millions);
  if (m <= 0) return '';
  if (m >= 1000) {
    const billions = m / 1000;
    return `₦${billions.toLocaleString('en-US', { maximumFractionDigits: 2 })}B`;
  }
  if (m >= 1) {
    return `₦${m.toLocaleString('en-US', { maximumFractionDigits: 1 })}M`;
  }
  return `₦${Math.round(m * 1000).toLocaleString('en-US')}K`;
}

export async function getLiveListings(filters: {
  source?: ListingSource;
  propertyType?: PropertyType;
  city?: City;
  diasporaFriendly?: boolean;
  mortgageEligible?: boolean;
  affordable?: boolean;
  offPlan?: boolean;
  maxPriceMillionsNGN?: number;
  search?: string;
  sort?: ListingSort;
  page?: number;
  pageSize?: number;
} = {}): Promise<{ total: number; listings: Listing[] }> {
  try {
    const p = getDbPool();
    const defaultSlugSet = new Set(defaultListings.map((l) => l.slug));
    const deletedSlugs = new Set<string>();
    const dbBySlug = new Map<string, Listing>();
    const customDbListings: Listing[] = [];

    for (const [slug, ov] of inMemoryListingOverrides.entries()) {
      if (ov.isDeleted) deletedSlugs.add(slug);
    }

    if (p) {
      await ensureSchemaColumns(p);
      const queryStr = `
        SELECT id, slug, title, subtitle, source, property_type as "propertyType",
               city, diaspora_friendly as "diasporaFriendly", mortgage_eligible as "mortgageEligible",
               affordable, off_plan as "offPlan", price_millions_ngn as "priceMillionsNGN",
               price_display as "priceDisplay", price_label as "priceLabel", listed_on as "listedOn",
               image, image_alt as "imageAlt", badges, location, specification, description,
               tags, amenities, verification_status as "verificationStatus",
               assigned_agent as "assignedAgentName", assigned_agent_id as "assignedAgentId",
               COALESCE(is_deleted, false) as "isDeleted"
        FROM listings
        ORDER BY created_at DESC NULLS LAST, id DESC
      `;
      const rowsRes = await p.query(queryStr);

      for (const rawRow of rowsRes.rows) {
        if (rawRow.isDeleted) {
          deletedSlugs.add(rawRow.slug);
          continue;
        }
        // Automatically offload any base64 data URLs in row.image to uploaded_media
        if (typeof rawRow.image === 'string' && rawRow.image.includes('data:')) {
          const parsedPhotos = parsePhotoList(rawRow.image);
          const offloaded = await offloadPhotoArray(parsedPhotos);
          const cleanImage = serializePhotoList(offloaded);
          rawRow.image = cleanImage;
          if (rawRow.id) {
            p.query(`UPDATE listings SET image = $2 WHERE id = $1`, [rawRow.id, cleanImage]).catch(() => {});
          }
        }
        const mapped = mapListingRow(rawRow);
        if (!defaultSlugSet.has(mapped.slug)) {
          mapped.isCustom = true;
          customDbListings.push(mapped);
        }
        dbBySlug.set(mapped.slug, mapped);
      }
    }

    const merged: Listing[] = [];
    const seenSlugs = new Set<string>();

    // 1. Custom listings created by Admin (DB first, then in-memory fallback)
    for (const custom of [...customDbListings, ...inMemoryCustomListings]) {
      if (deletedSlugs.has(custom.slug) || seenSlugs.has(custom.slug)) continue;
      const memOv = inMemoryListingOverrides.get(custom.slug);
      seenSlugs.add(custom.slug);
      merged.push({ ...custom, ...(memOv || {}), isCustom: true });
    }

    // 2. Curated seed listings merged with any DB row and in-memory override
    for (const seed of defaultListings) {
      if (deletedSlugs.has(seed.slug) || seenSlugs.has(seed.slug)) continue;
      const dbOv = dbBySlug.get(seed.slug);
      const memOv = inMemoryListingOverrides.get(seed.slug);
      seenSlugs.add(seed.slug);
      merged.push({
        ...seed,
        ...(dbOv || {}),
        ...(memOv || {}),
      });
    }

    return applyListingFiltersAndPagination(merged, filters);
  } catch (err) {
    console.error('[fdp:db] getLiveListings error, falling back to local dataset:', err);
    return fallbackListings(filters);
  }
}

export async function getLiveListingBySlug(slug: string): Promise<Listing | null> {
  const { listings } = await getLiveListings({ pageSize: 200 });
  return listings.find((l) => l.slug === slug || String(l.id) === slug) || null;
}

export async function createLiveListing(input: {
  title: string;
  subtitle?: string;
  source?: ListingSource;
  propertyType?: PropertyType;
  city?: City;
  diasporaFriendly?: boolean;
  mortgageEligible?: boolean;
  affordable?: boolean;
  offPlan?: boolean;
  priceMillionsNGN?: number | string | null;
  priceDisplay?: string;
  priceLabel?: string;
  image?: string | string[];
  imageAlt?: string;
  location: string;
  specification?: string;
  description?: string;
  verificationStatus?: string;
  assignedAgentId?: string | null;
  assignedAgentName?: string | null;
  badges?: string[];
  tags?: string[];
  amenities?: string[];
}): Promise<Listing> {
  const title = (input.title || '').trim();
  const location = (input.location || '').trim();
  const baseSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'property';
  const randomSuffix = Math.random().toString(36).substring(2, 6);
  const slug = `${baseSlug}-${randomSuffix}`;

  const parsedMillions =
    input.priceMillionsNGN !== undefined && input.priceMillionsNGN !== null && String(input.priceMillionsNGN).trim() !== ''
      ? parseFloat(String(input.priceMillionsNGN))
      : inferMillionsFromDisplay(input.priceDisplay);

  const cleanMillions = parsedMillions !== null && !Number.isNaN(parsedMillions) ? parsedMillions : null;
  const priceDisplay = (input.priceDisplay || '').trim() || formatNairaDisplayFromMillions(cleanMillions) || 'Price on Request';
  const priceLabel = (input.priceLabel || '').trim() || 'Verified Price';

  const rawPhotos = parsePhotoList(input.image);
  const offloadedPhotos = await offloadPhotoArray(rawPhotos);
  const serializedImage = serializePhotoList(offloadedPhotos) || '/assets/illustrations/i0.svg';
  const primaryImage = offloadedPhotos[0] || '/assets/illustrations/i0.svg';

  const source: ListingSource = (input.source as ListingSource) || 'fdp';
  const propertyType: PropertyType = (input.propertyType as PropertyType) || 'residential';
  const city: City = (input.city as City) || 'abuja';
  const subtitle = (input.subtitle || '').trim() || `${propertyType.charAt(0).toUpperCase() + propertyType.slice(1)} · ${city.charAt(0).toUpperCase() + city.slice(1)}`;
  const specification = (input.specification || '').trim() || 'Physical & title verification completed';
  const description = (input.description || '').trim() || 'Verified property opportunity available through Fair Deal Properties.';
  const verificationStatus = (input.verificationStatus || '').trim() || 'Verified by Fair Deal Properties Ltd';
  const listedOn = new Date().toISOString().split('T')[0];

  const badges = Array.isArray(input.badges) && input.badges.length > 0
    ? input.badges
    : ['FDP Verified', propertyType === 'residential' ? 'C of O' : "Gov't Consent"];
  const tags = Array.isArray(input.tags) && input.tags.length > 0
    ? input.tags
    : [input.offPlan ? 'Off-Plan' : 'Available Now', ...(input.diasporaFriendly ? ['Diaspora Friendly'] : [])];
  const amenities = Array.isArray(input.amenities) && input.amenities.length > 0
    ? input.amenities
    : ['Title Search Passed', 'Physical Inspection'];

  let assignedAgentId = input.assignedAgentId || null;
  let assignedAgentName = input.assignedAgentName || null;

  const p = getDbPool();
  if (p) {
    await ensureSchemaColumns(p);
    if (assignedAgentId && !assignedAgentName) {
      try {
        const uRes = await p.query(`SELECT name FROM users WHERE id::text = $1 LIMIT 1`, [assignedAgentId]);
        if (uRes.rows[0]?.name) assignedAgentName = uRes.rows[0].name;
      } catch {}
    }

    const res = await p.query(
      `INSERT INTO listings (
        slug, title, subtitle, source, property_type, city,
        diaspora_friendly, mortgage_eligible, affordable, off_plan,
        price_millions_ngn, price_display, price_label, listed_on,
        image, image_alt, badges, location, specification, description,
        tags, amenities, verification_status, assigned_agent, assigned_agent_id, is_deleted
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12, $13, $14,
        $15, $16, $17::jsonb, $18, $19, $20,
        $21::jsonb, $22::jsonb, $23, $24, $25, false
      ) RETURNING
        id, slug, title, subtitle, source, property_type as "propertyType",
        city, diaspora_friendly as "diasporaFriendly", mortgage_eligible as "mortgageEligible",
        affordable, off_plan as "offPlan", price_millions_ngn as "priceMillionsNGN",
        price_display as "priceDisplay", price_label as "priceLabel", listed_on as "listedOn",
        image, image_alt as "imageAlt", badges, location, specification, description,
        tags, amenities, verification_status as "verificationStatus",
        assigned_agent as "assignedAgentName", assigned_agent_id as "assignedAgentId"`,
      [
        slug,
        title,
        subtitle,
        source,
        propertyType,
        city,
        Boolean(input.diasporaFriendly),
        Boolean(input.mortgageEligible),
        Boolean(input.affordable),
        Boolean(input.offPlan),
        cleanMillions,
        priceDisplay,
        priceLabel,
        listedOn,
        serializedImage,
        input.imageAlt || title,
        JSON.stringify(badges),
        location,
        specification,
        description,
        JSON.stringify(tags),
        JSON.stringify(amenities),
        verificationStatus,
        assignedAgentName,
        assignedAgentId,
      ]
    );
    const created = mapListingRow(res.rows[0]);
    created.isCustom = true;
    return created;
  }

  const fallbackCreated: Listing = {
    id: `custom-${Date.now()}`,
    slug,
    title,
    subtitle,
    source,
    propertyType,
    city,
    diasporaFriendly: Boolean(input.diasporaFriendly),
    mortgageEligible: Boolean(input.mortgageEligible),
    affordable: Boolean(input.affordable),
    offPlan: Boolean(input.offPlan),
    priceMillionsNGN: cleanMillions,
    priceDisplay,
    priceLabel,
    listedOn,
    image: primaryImage,
    images: offloadedPhotos.length > 0 ? offloadedPhotos : [primaryImage],
    imageAlt: input.imageAlt || title,
    badges,
    location,
    specification,
    description,
    tags,
    amenities,
    verificationStatus,
    assignedAgentId,
    assignedAgent: (assignedAgentId || assignedAgentName) ? { id: assignedAgentId, name: assignedAgentName || 'Assigned Officer' } : null,
    isCustom: true,
  };
  inMemoryCustomListings.unshift(fallbackCreated);
  return fallbackCreated;
}

export async function updateLiveListing(
  idOrSlug: string,
  updates: Partial<{
    title: string;
    subtitle: string;
    source: ListingSource;
    propertyType: PropertyType;
    city: City;
    diasporaFriendly: boolean;
    mortgageEligible: boolean;
    affordable: boolean;
    offPlan: boolean;
    priceMillionsNGN: number | string | null;
    priceDisplay: string;
    priceLabel: string;
    image: string | string[];
    imageAlt: string;
    location: string;
    specification: string;
    description: string;
    verificationStatus: string;
    assignedAgentId: string | null;
    assignedAgentName: string | null;
  }>
): Promise<Listing | null> {
  const key = (idOrSlug || '').trim();
  if (!key) return null;

  // Offload any base64 image(s) if image was provided
  let serializedImage: string | undefined;
  let offloadedPhotos: string[] | undefined;
  if (updates.image !== undefined && updates.image !== null) {
    const rawPhotos = parsePhotoList(updates.image);
    if (rawPhotos.length > 0) {
      offloadedPhotos = await offloadPhotoArray(rawPhotos);
      serializedImage = serializePhotoList(offloadedPhotos);
    } else if (typeof updates.image === 'string' && updates.image.trim() === '') {
      // Do not overwrite existing image with empty string unless explicitly desired
      serializedImage = undefined;
    }
  }

  let cleanMillions: number | null | undefined = undefined;
  if (updates.priceMillionsNGN !== undefined) {
    if (updates.priceMillionsNGN === null || String(updates.priceMillionsNGN).trim() === '') {
      cleanMillions = inferMillionsFromDisplay(updates.priceDisplay);
    } else {
      const parsed = parseFloat(String(updates.priceMillionsNGN));
      cleanMillions = !Number.isNaN(parsed) ? parsed : inferMillionsFromDisplay(updates.priceDisplay);
    }
  } else if (updates.priceDisplay !== undefined) {
    const inferred = inferMillionsFromDisplay(updates.priceDisplay);
    if (inferred !== null) cleanMillions = inferred;
  }

  let cleanPriceDisplay: string | undefined =
    updates.priceDisplay !== undefined && updates.priceDisplay.trim() !== ''
      ? updates.priceDisplay.trim()
      : undefined;

  if (!cleanPriceDisplay && cleanMillions !== undefined && cleanMillions !== null) {
    cleanPriceDisplay = formatNairaDisplayFromMillions(cleanMillions);
  }

  const p = getDbPool();
  let assignedAgentName = updates.assignedAgentName;
  const assignedAgentId = updates.assignedAgentId;

  if (p) {
    await ensureSchemaColumns(p);

    if (assignedAgentId && !assignedAgentName) {
      try {
        const uRes = await p.query(`SELECT name FROM users WHERE id::text = $1 LIMIT 1`, [assignedAgentId]);
        if (uRes.rows[0]?.name) assignedAgentName = uRes.rows[0].name;
      } catch {}
    }

    // Check if row exists in DB
    const existingRes = await p.query(
      `SELECT id, slug FROM listings WHERE id::text = $1 OR slug = $1 LIMIT 1`,
      [key]
    );

    if (existingRes.rows.length === 0) {
      // Seed from defaultListings if it's one of the curated listings not yet in DB
      const seed = defaultListings.find((l) => l.slug === key || String(l.id) === key);
      if (seed) {
        await p.query(
          `INSERT INTO listings (
            slug, title, subtitle, source, property_type, city,
            diaspora_friendly, mortgage_eligible, affordable, off_plan,
            price_millions_ngn, price_display, price_label, listed_on,
            image, image_alt, badges, location, specification, description,
            tags, amenities, verification_status, is_deleted
          ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10,
            $11, $12, $13, $14,
            $15, $16, $17::jsonb, $18, $19, $20,
            $21::jsonb, $22::jsonb, $23, false
          ) ON CONFLICT (slug) DO NOTHING`,
          [
            seed.slug,
            seed.title,
            seed.subtitle,
            seed.source,
            seed.propertyType,
            seed.city,
            Boolean(seed.diasporaFriendly),
            Boolean(seed.mortgageEligible),
            Boolean(seed.affordable),
            Boolean(seed.offPlan),
            seed.priceMillionsNGN,
            seed.priceDisplay,
            seed.priceLabel,
            seed.listedOn,
            seed.image,
            seed.imageAlt,
            JSON.stringify(seed.badges || []),
            seed.location,
            seed.specification,
            seed.description,
            JSON.stringify(seed.tags || []),
            JSON.stringify(seed.amenities || []),
            seed.verificationStatus,
          ]
        );
      }
    }

    const updateRes = await p.query(
      `UPDATE listings
       SET title = COALESCE($2, title),
           subtitle = COALESCE($3, subtitle),
           source = COALESCE($4, source),
           property_type = COALESCE($5, property_type),
           city = COALESCE($6, city),
           diaspora_friendly = COALESCE($7, diaspora_friendly),
           mortgage_eligible = COALESCE($8, mortgage_eligible),
           affordable = COALESCE($9, affordable),
           off_plan = COALESCE($10, off_plan),
           price_millions_ngn = COALESCE($11, price_millions_ngn),
           price_display = COALESCE($12, price_display),
           price_label = COALESCE($13, price_label),
           image = COALESCE($14, image),
           location = COALESCE($15, location),
           specification = COALESCE($16, specification),
           description = COALESCE($17, description),
           verification_status = COALESCE($18, verification_status),
           assigned_agent = CASE WHEN $19::boolean THEN $20 ELSE assigned_agent END,
           assigned_agent_id = CASE WHEN $19::boolean THEN $21 ELSE assigned_agent_id END,
           is_deleted = false,
           updated_at = now()
       WHERE id::text = $1 OR slug = $1
       RETURNING
         id, slug, title, subtitle, source, property_type as "propertyType",
         city, diaspora_friendly as "diasporaFriendly", mortgage_eligible as "mortgageEligible",
         affordable, off_plan as "offPlan", price_millions_ngn as "priceMillionsNGN",
         price_display as "priceDisplay", price_label as "priceLabel", listed_on as "listedOn",
         image, image_alt as "imageAlt", badges, location, specification, description,
         tags, amenities, verification_status as "verificationStatus",
         assigned_agent as "assignedAgentName", assigned_agent_id as "assignedAgentId"`,
      [
        key,
        updates.title?.trim() || null,
        updates.subtitle?.trim() || null,
        updates.source || null,
        updates.propertyType || null,
        updates.city || null,
        updates.diasporaFriendly !== undefined ? Boolean(updates.diasporaFriendly) : null,
        updates.mortgageEligible !== undefined ? Boolean(updates.mortgageEligible) : null,
        updates.affordable !== undefined ? Boolean(updates.affordable) : null,
        updates.offPlan !== undefined ? Boolean(updates.offPlan) : null,
        cleanMillions !== undefined ? cleanMillions : null,
        cleanPriceDisplay || null,
        updates.priceLabel?.trim() || null,
        serializedImage || null,
        updates.location?.trim() || null,
        updates.specification?.trim() || null,
        updates.description?.trim() || null,
        updates.verificationStatus?.trim() || null,
        updates.assignedAgentId !== undefined || updates.assignedAgentName !== undefined,
        assignedAgentName ?? null,
        assignedAgentId ?? null,
      ]
    );

    if (updateRes.rows[0]) {
      const updated = mapListingRow(updateRes.rows[0]);
      inMemoryListingOverrides.set(updated.slug, updated);
      return updated;
    }
  }

  // Fallback in-memory update
  const seedTarget =
    defaultListings.find((l) => l.slug === key || String(l.id) === key) ||
    inMemoryCustomListings.find((l) => l.slug === key || String(l.id) === key);
  const slugKey = seedTarget?.slug || key;
  const prevOv = inMemoryListingOverrides.get(slugKey) || {};
  const nextOv: Partial<Listing> = {
    ...prevOv,
    ...(updates.title ? { title: updates.title.trim() } : {}),
    ...(updates.subtitle ? { subtitle: updates.subtitle.trim() } : {}),
    ...(updates.source ? { source: updates.source } : {}),
    ...(updates.propertyType ? { propertyType: updates.propertyType } : {}),
    ...(updates.city ? { city: updates.city } : {}),
    ...(updates.diasporaFriendly !== undefined ? { diasporaFriendly: Boolean(updates.diasporaFriendly) } : {}),
    ...(updates.mortgageEligible !== undefined ? { mortgageEligible: Boolean(updates.mortgageEligible) } : {}),
    ...(updates.affordable !== undefined ? { affordable: Boolean(updates.affordable) } : {}),
    ...(updates.offPlan !== undefined ? { offPlan: Boolean(updates.offPlan) } : {}),
    ...(cleanMillions !== undefined ? { priceMillionsNGN: cleanMillions } : {}),
    ...(cleanPriceDisplay ? { priceDisplay: cleanPriceDisplay } : {}),
    ...(updates.priceLabel ? { priceLabel: updates.priceLabel.trim() } : {}),
    ...(offloadedPhotos && offloadedPhotos.length > 0 ? { image: offloadedPhotos[0], images: offloadedPhotos } : {}),
    ...(updates.location ? { location: updates.location.trim() } : {}),
    ...(updates.specification ? { specification: updates.specification.trim() } : {}),
    ...(updates.description ? { description: updates.description.trim() } : {}),
    ...(updates.verificationStatus ? { verificationStatus: updates.verificationStatus.trim() } : {}),
    ...(updates.assignedAgentId !== undefined
      ? {
          assignedAgentId: updates.assignedAgentId,
          assignedAgent: updates.assignedAgentId
            ? { id: updates.assignedAgentId, name: assignedAgentName || 'Assigned Officer' }
            : null,
        }
      : {}),
  };
  inMemoryListingOverrides.set(slugKey, nextOv);
  return seedTarget ? { ...seedTarget, ...nextOv } : null;
}

export async function deleteLiveListing(idOrSlug: string): Promise<boolean> {
  const key = (idOrSlug || '').trim();
  if (!key) return false;

  const seed = defaultListings.find((l) => l.slug === key || String(l.id) === key);
  const slugKey = seed?.slug || key;
  inMemoryListingOverrides.set(slugKey, { isDeleted: true });

  const p = getDbPool();
  if (p) {
    await ensureSchemaColumns(p);
    const res = await p.query(
      `UPDATE listings SET is_deleted = true, updated_at = now() WHERE id::text = $1 OR slug = $1 RETURNING id`,
      [key]
    );
    if (res.rows.length === 0 && seed) {
      await p.query(
        `INSERT INTO listings (
          slug, title, subtitle, source, property_type, city,
          price_millions_ngn, price_display, location, is_deleted
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
        ON CONFLICT (slug) DO UPDATE SET is_deleted = true, updated_at = now()`,
        [
          seed.slug,
          seed.title,
          seed.subtitle,
          seed.source,
          seed.propertyType,
          seed.city,
          seed.priceMillionsNGN,
          seed.priceDisplay,
          seed.location,
        ]
      );
    }
  }
  return true;
}

function mapListingRow(row: any): Listing {
  const assignedAgentId = row.assignedAgentId || null;
  const assignedAgentName = row.assignedAgentName || null;
  let images: string[] = [];
  if (typeof row.image === 'string') {
    const trimmed = row.image.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          images = parsed.filter((u) => typeof u === 'string' && u.trim().length > 0);
        }
      } catch {
        images = [trimmed];
      }
    } else if (trimmed) {
      images = [trimmed];
    }
  }
  images = images.map((url) => {
    if (url.startsWith('/images/')) {
      const pType = String(row.propertyType || '').toLowerCase();
      if (pType === 'commercial') return '/assets/illustrations/i3.svg';
      if (pType === 'land') return '/assets/illustrations/i4.svg';
      return '/assets/illustrations/i2.svg';
    }
    return url;
  });
  const primaryImage = images[0] || '/assets/illustrations/i2.svg';

  return {
    ...row,
    image: primaryImage,
    images,
    priceMillionsNGN: row.priceMillionsNGN !== null && row.priceMillionsNGN !== undefined ? parseFloat(row.priceMillionsNGN) : null,
    badges: typeof row.badges === 'string' ? JSON.parse(row.badges) : (row.badges || []),
    tags: typeof row.tags === 'string' ? JSON.parse(row.tags) : (row.tags || []),
    amenities: typeof row.amenities === 'string' ? JSON.parse(row.amenities) : (row.amenities || []),
    assignedAgentId,
    assignedAgent: (assignedAgentId || assignedAgentName) ? {
      id: assignedAgentId,
      name: assignedAgentName || 'Assigned Officer',
    } : null,
  };
}

function applyListingFiltersAndPagination(allListings: Listing[], filters: any): { total: number; listings: Listing[] } {
  let res = [...allListings];
  if (filters.source) res = res.filter((l) => l.source === filters.source);
  if (filters.propertyType) res = res.filter((l) => l.propertyType === filters.propertyType);
  if (filters.city) res = res.filter((l) => l.city === filters.city);
  if (filters.diasporaFriendly !== undefined) res = res.filter((l) => Boolean(l.diasporaFriendly) === Boolean(filters.diasporaFriendly));
  if (filters.mortgageEligible !== undefined) res = res.filter((l) => Boolean(l.mortgageEligible) === Boolean(filters.mortgageEligible));
  if (filters.affordable !== undefined) res = res.filter((l) => Boolean(l.affordable) === Boolean(filters.affordable));
  if (filters.offPlan !== undefined) res = res.filter((l) => Boolean(l.offPlan) === Boolean(filters.offPlan));
  if (filters.maxPriceMillionsNGN) res = res.filter((l) => (l.priceMillionsNGN ?? 0) <= filters.maxPriceMillionsNGN);
  if (filters.search) {
    const q = String(filters.search).toLowerCase();
    res = res.filter(
      (l) =>
        (l.title || '').toLowerCase().includes(q) ||
        (l.location || '').toLowerCase().includes(q) ||
        (l.description || '').toLowerCase().includes(q) ||
        (l.specification || '').toLowerCase().includes(q)
    );
  }

  if (filters.sort === 'price-asc') {
    res.sort((a, b) => (a.priceMillionsNGN ?? Infinity) - (b.priceMillionsNGN ?? Infinity));
  } else if (filters.sort === 'price-desc') {
    res.sort((a, b) => (b.priceMillionsNGN ?? -Infinity) - (a.priceMillionsNGN ?? -Infinity));
  } else if (filters.sort === 'title') {
    res.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  }

  const total = res.length;
  const page = Math.max(1, filters.page || 1);
  const pageSize = Math.min(200, Math.max(1, filters.pageSize || 60));
  const offset = (page - 1) * pageSize;

  return {
    total,
    listings: res.slice(offset, offset + pageSize),
  };
}

function fallbackListings(filters: any): { total: number; listings: Listing[] } {
  return applyListingFiltersAndPagination(defaultListings, filters);
}

// ─── Inspections Queries ─────────────────────────────────────────────────────

const defaultInspections = [
  {
    id: 'ins-demo-1',
    reference: 'FDP-INS-890214',
    clientName: 'Dr. Chidi Okonkwo',
    clientEmail: 'chidi.okonkwo@gmail.com',
    clientPhone: '+2348035551234',
    propertyTitle: 'Plot 42, Hutu Exclusive Phase III, Airport Road',
    propertyLocation: 'Abuja FCT - Airport Road Corridor',
    stage: 4,
    officerName: 'Emeka Nwosu (Senior Surveyor)',
    assignedAgentId: 'agent-fallback-01',
    assignedAgent: { id: 'agent-fallback-01', name: 'Emeka Nwosu (Senior Surveyor)', email: 'emeka.agent@fdealproperties.com' },
    scheduledDate: '2026-11-12',
    notes: 'Boundary coordinates verification and beacon cross-check with AGIS cadastral map.',
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
  {
    id: 'ins-demo-2',
    reference: 'FDP-INS-DEMO01',
    clientName: 'Amina Bello',
    clientEmail: 'amina.bello@yahoo.com',
    clientPhone: '+2348091122334',
    propertyTitle: '4-Bedroom Contemporary Villa, Guzape Hills',
    propertyLocation: 'Guzape District, Abuja FCT',
    stage: 8,
    officerName: 'Aisha Bello (Field Surveyor)',
    assignedAgentId: 'agent-fallback-02',
    assignedAgent: { id: 'agent-fallback-02', name: 'Aisha Bello (Field Surveyor)', email: 'aisha.agent@fdealproperties.com' },
    scheduledDate: '2026-11-10',
    notes: 'Structural engineering examination completed. Final dossier review underway.',
    createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
  },
];

export interface ResolvedAgentProfile {
  ids: Set<string>;
  emails: Set<string>;
  baseNames: Set<string>;
  firstNames: Set<string>;
}

export async function resolveAgentProfile(p: Pool | null, agentId?: string): Promise<ResolvedAgentProfile | null> {
  if (!agentId || !agentId.trim()) return null;
  const raw = agentId.trim();
  const norm = raw.toLowerCase();

  const ids = new Set<string>([norm]);
  const emails = new Set<string>();
  const baseNames = new Set<string>();
  const firstNames = new Set<string>();

  const addName = (n?: string | null) => {
    if (!n) return;
    const clean = n.split('(')[0].trim().toLowerCase();
    if (!clean) return;
    baseNames.add(clean);
    const first = clean.split(/\s+/)[0];
    if (first && first.length >= 3) {
      firstNames.add(first);
    }
  };

  const testAgents = getTestAgents();
  for (const ta of testAgents) {
    const tid = ta.id.toLowerCase();
    const temail = ta.email.toLowerCase();
    const tbase = ta.name.split('(')[0].trim().toLowerCase();
    if (tid === norm || temail === norm || tbase === norm) {
      ids.add(tid);
      emails.add(temail);
      addName(ta.name);
    }
  }

  if (p) {
    try {
      const uRes = await p.query(
        `SELECT id, name, email FROM users WHERE id::text = $1 OR LOWER(email) = $2 OR LOWER(name) = $2 LIMIT 5`,
        [raw, norm]
      );
      for (const row of uRes.rows) {
        if (row.id) ids.add(String(row.id).toLowerCase());
        if (row.email) emails.add(String(row.email).toLowerCase());
        addName(row.name);
      }

      // Cross-match with testAgents by discovered email or firstName
      for (const ta of testAgents) {
        const temail = ta.email.toLowerCase();
        const tbase = ta.name.split('(')[0].trim().toLowerCase();
        const tfirst = tbase.split(/\s+/)[0];
        if (emails.has(temail) || baseNames.has(tbase) || (tfirst && firstNames.has(tfirst))) {
          ids.add(ta.id.toLowerCase());
          emails.add(temail);
          addName(ta.name);
        }
      }

      // Also cross-match DB users if agentId was a testAgent ID like 'agent-fallback-01'
      if (emails.size > 0) {
        const emailArr = Array.from(emails);
        const dbByEmail = await p.query(
          `SELECT id, name, email FROM users WHERE LOWER(email) = ANY($1::text[])`,
          [emailArr]
        );
        for (const row of dbByEmail.rows) {
          if (row.id) ids.add(String(row.id).toLowerCase());
          addName(row.name);
        }
      }
    } catch {
      // Ignore lookup warning
    }
  }

  return { ids, emails, baseNames, firstNames };
}

export function matchesAgentRecord(
  item: {
    assignedAgentId?: string | null;
    assignedAgentName?: string | null;
    officerName?: string | null;
    assignedAgent?: { id?: string | null; name?: string | null; email?: string | null } | null;
  },
  profile: ResolvedAgentProfile | null,
  includeUnassigned: boolean = false
): boolean {
  if (!profile) return true;

  const recId = (item.assignedAgentId || item.assignedAgent?.id || '').trim().toLowerCase();
  const recEmail = (item.assignedAgent?.email || '').trim().toLowerCase();
  const recName = (item.assignedAgentName || item.officerName || item.assignedAgent?.name || '').trim().toLowerCase();
  const recBase = recName.split('(')[0].trim();
  const recFirst = recBase.split(/\s+/)[0];

  // If record has no assigned agent yet, do not show to any agent unless explicitly requested
  if (!recId && !recName && !recEmail) {
    return includeUnassigned;
  }

  if (recId && profile.ids.has(recId)) return true;
  if (recEmail && profile.emails.has(recEmail)) return true;
  if (recBase && profile.baseNames.has(recBase)) return true;
  if (recFirst && recFirst.length >= 3 && profile.firstNames.has(recFirst)) return true;
  for (const bn of profile.baseNames) {
    if (bn && recName.includes(bn)) return true;
  }

  return false;
}

export async function getLiveInspections(agentId?: string): Promise<any[]> {
  const p = getDbPool();
  const profile = agentId ? await resolveAgentProfile(p, agentId) : null;

  if (!p) {
    if (profile) return defaultInspections.filter((i) => matchesAgentRecord(i, profile, false));
    return defaultInspections;
  }

  await ensureSchemaColumns(p);

  const sql = `
    SELECT i.id, i.reference, 
           COALESCE(i.client_name, '') as "clientName", 
           COALESCE(i.client_email, '') as "clientEmail",
           COALESCE(i.client_phone, '') as "clientPhone", 
           COALESCE(i.property_title, '') as "propertyTitle",
           COALESCE(i.property_location, '') as "propertyLocation", 
           i.stage, 
           COALESCE(i.officer_name, u.name, '') as "officerName",
           COALESCE(i.assigned_agent_id, i.agent_id, '') as "assignedAgentId",
           i.scheduled_date as "scheduledDate", 
           COALESCE(i.report_url, '') as "reportUrl",
           COALESCE(i.notes, '') as notes, 
           COALESCE(i.status, 'in_progress') as status,
           COALESCE(i.outcome, '') as outcome,
           COALESCE(i.current_step_done, false) as "currentStepDone",
           COALESCE(i.stage_history, '{}'::jsonb) as "stageHistory",
           i.created_at as "createdAt",
           COALESCE(i.updated_at, i.created_at) as "updatedAt",
           CASE 
             WHEN u.name IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name, 'email', u.email)
             WHEN i.assigned_agent IS NOT NULL AND i.assigned_agent != '' THEN json_build_object('id', COALESCE(i.assigned_agent_id, i.agent_id, ''), 'name', i.assigned_agent)
             WHEN i.officer_name IS NOT NULL AND i.officer_name != '' THEN json_build_object('name', i.officer_name)
             ELSE NULL
           END as "assignedAgent"
    FROM inspections i
    LEFT JOIN users u ON u.id::text = COALESCE(i.assigned_agent_id, i.agent_id)
    ORDER BY i.created_at DESC
  `;
  const res = await p.query(sql);
  const mapped = await Promise.all(
    res.rows.map(async (row) => {
      const assignedAgentId = row.assignedAgentId || row.assignedAgent?.id || null;
      const assignedAgentName = row.assignedAgent?.name || row.officerName || null;
      let cleanNotes = row.notes || '';
      let rawReportUrl = row.reportUrl || '';
      const photoMatch = cleanNotes.match(/Attached Survey \/ Site Photograph:\s*([^\n\r]+)/i);
      if (photoMatch) {
        if (!rawReportUrl) rawReportUrl = photoMatch[1].trim();
        cleanNotes = cleanNotes.replace(/Attached Survey \/ Site Photograph:\s*[^\n\r]+/i, '').trim();
      }
      const officerMessage = extractActualNote(cleanNotes, row.outcome);
      const rawPhotos = parsePhotoList(rawReportUrl);
      const photos = await offloadPhotoArray(rawPhotos);
      const reportUrl = serializePhotoList(photos);

      // Offload any base64 data URLs inside stageHistory as well
      let rawHistoryObj: Record<string, any> = {};
      let hadBase64InHistory = false;
      if (row.stageHistory && typeof row.stageHistory === 'object' && !Array.isArray(row.stageHistory)) {
        rawHistoryObj = { ...row.stageHistory };
        for (const [k, v] of Object.entries(rawHistoryObj)) {
          if (v && typeof v === 'object' && Array.isArray(v.photos)) {
            const hasData = v.photos.some((u: any) => typeof u === 'string' && u.trim().startsWith('data:'));
            if (hasData) {
              hadBase64InHistory = true;
              rawHistoryObj[k] = {
                ...v,
                photos: await offloadPhotoArray(v.photos),
              };
            }
          }
        }
      }

      const hadBase64InReport = rawPhotos.some((u) => u.startsWith('data:'));
      if ((hadBase64InReport || hadBase64InHistory) && row.id) {
        p.query(
          `UPDATE inspections SET report_url = $2, stage_history = $3::jsonb WHERE id = $1`,
          [row.id, reportUrl, JSON.stringify(rawHistoryObj)]
        ).catch(() => {});
      }

      const stageHistory = buildStageHistory(
        rawHistoryObj,
        Math.max(1, Math.min(9, Number(row.stage) || 1)),
        Boolean(row.currentStepDone),
        officerMessage,
        photos,
        assignedAgentName
      );
      return {
        ...row,
        notes: cleanNotes,
        reportUrl,
        photos,
        stageHistory,
        officerMessage,
        currentStepDone: Boolean(row.currentStepDone),
        assignedAgentId,
        assignedAgent: assignedAgentName
          ? {
              id: assignedAgentId,
              name: assignedAgentName,
              email: row.assignedAgent?.email || null,
            }
          : null,
      };
    })
  );

  if (profile) {
    return mapped.filter((ins) => matchesAgentRecord(ins, profile, false));
  }
  return mapped;
}

export function parsePhotoList(val?: string | string[] | null): string[] {
  if (!val) return [];
  if (Array.isArray(val)) {
    return Array.from(new Set(val.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)));
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)));
        }
      } catch {}
    }
    if (trimmed.includes('\n')) {
      return Array.from(new Set(trimmed.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)));
    }
    return [trimmed];
  }
  return [];
}

export function cleanNoteString(raw?: string | null): string {
  if (!raw) return '';
  let s = String(raw)
    .replace(/Attached Survey \/ Site Photograph:\s*[^\n\r]+/gi, '')
    .replace(/Officer Outcome:\s*/gi, '')
    .replace(/Scope:\s*[^\n\r]*?Window:\s*[^\n\r.]*\.?\s*/gi, '')
    .replace(/^Scope:\s*[^\n\r]+(\r?\n)?/gim, '')
    .replace(/^Window:\s*[^\n\r]+(\r?\n)?/gim, '')
    .replace(/\bNotes:\s*/gi, '')
    .trim();

  // Deduplicate repeated segments joined by " — " or newlines
  const parts = s
    .split(/\s+—\s+|\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const unique: string[] = [];
  for (const p of parts) {
    if (!unique.some((u) => u.toLowerCase() === p.toLowerCase())) {
      unique.push(p);
    }
  }
  return unique.join(' — ');
}

export const DEFAULT_STAGE_MESSAGES: Record<number, string> = {
  1: 'Client instruction, property target, inspection scope, and engagement terms verified and logged.',
  2: 'Title documents examined; AGIS / land registry files and root of title cross-checked.',
  3: 'Named registered field surveyor allocated; boundary beacon coordinates verified against cadastral chart.',
  4: 'Field inspection team mobilised; site access clearance, inspection window, and route confirmed.',
  5: 'Physical site attended; boundary beacons inspected and on-site photographic evidence captured.',
  6: 'Structural appraisal, market valuation assessment, and physical snagging audit completed.',
  7: 'Planning authority approvals, zoning compliance, and encumbrance clearance verified.',
  8: 'Written assurance report, annotated photographs, and survey findings compiled into client dossier.',
  9: 'Final assurance dossier issued to client and post-inspection advisor debrief completed.',
};

export function buildStageHistory(
  rawHistory: any,
  currentStage: number,
  currentStepDone: boolean,
  currentNote: string | null,
  currentPhotos: string[],
  officerName: string | null
): Record<string, { stage: number; note: string; photos: string[]; officerName?: string; updatedAt?: string }> {
  let parsed: Record<string, any> = {};
  if (rawHistory && typeof rawHistory === 'object' && !Array.isArray(rawHistory)) {
    parsed = { ...rawHistory };
  } else if (typeof rawHistory === 'string' && rawHistory.trim().startsWith('{')) {
    try {
      parsed = JSON.parse(rawHistory);
    } catch {}
  }

  const result: Record<string, { stage: number; note: string; photos: string[]; officerName?: string; updatedAt?: string }> = {};
  const usedCustomNotes = new Set<string>();

  // Pass 1: Process from currentStage down to 1 so the latest stage keeps a carried-over custom note
  // while earlier stages get their own distinct note or stage-specific message.
  for (let s = Math.min(9, currentStage); s >= 1; s--) {
    const key = String(s);
    const existing = parsed[key];
    const isCurrent = s === currentStage;
    const isCompletedOrCurrent = s < currentStage || (isCurrent && (currentStepDone || Boolean(currentNote)));

    if (!isCompletedOrCurrent) continue;

    let stageNote = '';
    let stagePhotos: string[] = [];
    let stageOfficer = officerName || undefined;
    let stageUpdatedAt: string | undefined = undefined;

    if (existing && typeof existing === 'object') {
      const cleanedExisting = cleanNoteString(existing.note);
      const normExisting = cleanedExisting.toLowerCase();
      // Only use cleanedExisting if it wasn't already claimed by a later stage
      if (cleanedExisting && !usedCustomNotes.has(normExisting)) {
        stageNote = cleanedExisting;
        usedCustomNotes.add(normExisting);
      }
      stagePhotos = parsePhotoList(existing.photos);
      stageOfficer = existing.officerName || stageOfficer;
      stageUpdatedAt = existing.updatedAt || undefined;
    }

    if (!stageNote) {
      if (isCurrent && currentNote) {
        const cleanedCur = cleanNoteString(currentNote);
        const normCur = cleanedCur.toLowerCase();
        if (cleanedCur && !usedCustomNotes.has(normCur)) {
          stageNote = cleanedCur;
          usedCustomNotes.add(normCur);
        }
      }
    }

    if (!stageNote) {
      stageNote = DEFAULT_STAGE_MESSAGES[s] || `Stage ${s} verified and completed.`;
    }

    if (stagePhotos.length === 0 && isCurrent && currentPhotos.length > 0) {
      stagePhotos = currentPhotos;
    }

    result[key] = {
      stage: s,
      note: stageNote,
      photos: stagePhotos,
      officerName: stageOfficer,
      updatedAt: stageUpdatedAt,
    };
  }

  return result;
}

export function extractActualNote(notes?: string | null, outcome?: string | null): string | null {
  const parsedNotes = cleanNoteString(notes);
  const cleanOutcome = cleanNoteString(outcome);

  const isGenericNotes = !parsedNotes || /^(checked|done|completed|resolved|closed|ok|yes)$/i.test(parsedNotes);
  const isGenericOutcome = !cleanOutcome || /^(checked|done|completed|resolved|closed|ok|yes)$/i.test(cleanOutcome);

  if (!isGenericNotes) return parsedNotes;
  if (!isGenericOutcome) return cleanOutcome;
  return null;
}

export async function getLiveInspectionByRef(reference: string): Promise<any | null> {
  const normRef = (reference || '').trim().toLowerCase();
  const fallbackMatch = defaultInspections.find((i) => i.reference.toLowerCase() === normRef);

  const p = getDbPool();
  if (!p) return fallbackMatch || null;

  try {
    await p.query(`
      ALTER TABLE inspections 
      ADD COLUMN IF NOT EXISTS assigned_agent text,
      ADD COLUMN IF NOT EXISTS assigned_agent_id text,
      ADD COLUMN IF NOT EXISTS agent_id text,
      ADD COLUMN IF NOT EXISTS report_url text,
      ADD COLUMN IF NOT EXISTS officer_name text,
      ADD COLUMN IF NOT EXISTS stage_history jsonb DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS status text,
      ADD COLUMN IF NOT EXISTS outcome text,
      ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone;
    `);
  } catch (e) {}

  let res = await p.query(
    `SELECT i.id, i.reference, 
            COALESCE(i.client_name, '') as "clientName", 
            COALESCE(i.client_email, '') as "clientEmail",
            COALESCE(i.client_phone, '') as "clientPhone", 
            COALESCE(i.property_title, '') as "propertyTitle",
            COALESCE(i.property_location, '') as "propertyLocation", 
            i.stage, 
            COALESCE(i.officer_name, u.name, s.closed_by, '') as "officerName",
            COALESCE(i.assigned_agent_id, i.agent_id, s.assigned_agent_id, '') as "assignedAgentId",
            i.scheduled_date as "scheduledDate", 
            COALESCE(i.report_url, '') as "reportUrl",
            COALESCE(i.notes, '') as notes, 
            COALESCE(i.status, s.status, 'in_progress') as status,
            COALESCE(i.outcome, s.outcome, '') as outcome,
            COALESCE(i.current_step_done, false) as "currentStepDone",
            COALESCE(i.stage_history, '{}'::jsonb) as "stageHistory",
            i.created_at as "createdAt",
            COALESCE(i.updated_at, s.closed_at, i.created_at) as "updatedAt",
            CASE 
              WHEN u.name IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name, 'email', u.email)
              WHEN i.assigned_agent IS NOT NULL AND i.assigned_agent != '' THEN json_build_object('id', COALESCE(i.assigned_agent_id, i.agent_id, ''), 'name', i.assigned_agent)
              WHEN i.officer_name IS NOT NULL AND i.officer_name != '' THEN json_build_object('name', i.officer_name)
              WHEN s.closed_by IS NOT NULL AND s.closed_by != '' THEN json_build_object('name', s.closed_by)
              ELSE NULL
            END as "assignedAgent"
     FROM inspections i
     LEFT JOIN users u ON u.id::text = COALESCE(i.assigned_agent_id, i.agent_id)
     LEFT JOIN submissions s ON LOWER(s.reference) = LOWER(i.reference)
     WHERE LOWER(i.reference) = LOWER($1) LIMIT 1`,
    [reference]
  );

  if (!res.rows[0]) {
    // If not yet in inspections table, check submissions table
    try {
      const subRes = await p.query(
        `SELECT s.id, s.reference,
                COALESCE(s.payload->>'clientName', s.payload->>'name', '') as "clientName",
                COALESCE(s.payload->>'clientEmail', s.payload->>'email', '') as "clientEmail",
                COALESCE(s.payload->>'clientPhone', s.payload->>'phone', '') as "clientPhone",
                COALESCE(s.payload->>'propertyReference', s.payload->>'propertyTitle', 'Property Inspection') as "propertyTitle",
                COALESCE(s.payload->>'propertyLocation', s.payload->>'location', 'Abuja FCT') as "propertyLocation",
                COALESCE((s.payload->>'stage')::int, 1) as stage,
                COALESCE(s.closed_by, s.assigned_agent, '') as "officerName",
                COALESCE(s.assigned_agent_id, '') as "assignedAgentId",
                COALESCE(s.payload->>'reportUrl', s.payload->>'sitePhotoUrl', '') as "reportUrl",
                COALESCE(s.payload->>'notes', '') as notes,
                COALESCE(s.status, 'in_progress') as status,
                COALESCE(s.outcome, '') as outcome,
                s.received_at as "createdAt",
                COALESCE(s.closed_at, s.received_at) as "updatedAt"
         FROM submissions s
         WHERE LOWER(s.reference) = LOWER($1) LIMIT 1`,
        [reference]
      );
      if (subRes.rows[0]) {
        res = subRes;
      }
    } catch (subErr) {}
  }

  if (!res.rows[0]) return fallbackMatch || null;
  const row = res.rows[0];
  const assignedAgentId = row.assignedAgentId || row.assignedAgent?.id || null;
  const assignedAgentName = row.assignedAgent?.name || row.officerName || null;
  let cleanNotes = row.notes || '';
  let reportUrl = row.reportUrl || '';
  const photoMatch = cleanNotes.match(/Attached Survey \/ Site Photograph:\s*([^\n\r]+)/i);
  if (photoMatch) {
    if (!reportUrl) reportUrl = photoMatch[1].trim();
    cleanNotes = cleanNotes.replace(/Attached Survey \/ Site Photograph:\s*[^\n\r]+/i, '').trim();
  }

  const effectiveStage = Math.max(1, Math.min(9, Number(row.stage) || 1));
  const isCompleted = effectiveStage >= 9;
  const currentStepDone = row.currentStepDone !== undefined
    ? Boolean(row.currentStepDone)
    : Boolean(row.outcome || (row.status === 'closed' || row.status === 'resolved'));
  const officerMessage = extractActualNote(cleanNotes, row.outcome);
  const rawPhotos = parsePhotoList(reportUrl);
  const photos = await offloadPhotoArray(rawPhotos);
  reportUrl = serializePhotoList(photos);

  let rawHistoryObj: Record<string, any> = {};
  if (row.stageHistory && typeof row.stageHistory === 'object' && !Array.isArray(row.stageHistory)) {
    rawHistoryObj = { ...row.stageHistory };
    for (const [k, v] of Object.entries(rawHistoryObj)) {
      if (v && typeof v === 'object' && Array.isArray(v.photos)) {
        rawHistoryObj[k] = {
          ...v,
          photos: await offloadPhotoArray(v.photos),
        };
      }
    }
  }

  const stageHistory = buildStageHistory(
    rawHistoryObj,
    effectiveStage,
    currentStepDone,
    officerMessage,
    photos,
    assignedAgentName
  );

  return {
    ...row,
    stage: effectiveStage,
    isCompleted,
    currentStepDone,
    officerMessage,
    notes: cleanNotes,
    reportUrl,
    photos,
    stageHistory,
    assignedAgentId,
    assignedAgent: assignedAgentName ? {
      id: assignedAgentId,
      name: assignedAgentName,
      email: row.assignedAgent?.email || null,
    } : null,
  };
}

export async function updateLiveInspectionStage(
  id: string,
  stage: number,
  notes?: string,
  officerName?: string,
  reportUrl?: string,
  markStepDone?: boolean,
  assignedAgentId?: string | null,
  assignedAgentName?: string | null
): Promise<any> {
  const p = getDbPool();
  if (!p) {
    return {
      id,
      stage,
      notes: notes || '',
      officerName: officerName || '',
      reportUrl: reportUrl || '',
      currentStepDone: Boolean(markStepDone),
      assignedAgentId: assignedAgentId || null,
      message: 'Inspection stage and notes updated successfully.',
    };
  }

  try {
    await p.query(`
      ALTER TABLE inspections 
      ADD COLUMN IF NOT EXISTS assigned_agent text,
      ADD COLUMN IF NOT EXISTS assigned_agent_id text,
      ADD COLUMN IF NOT EXISTS agent_id text,
      ADD COLUMN IF NOT EXISTS report_url text,
      ADD COLUMN IF NOT EXISTS officer_name text,
      ADD COLUMN IF NOT EXISTS current_step_done boolean DEFAULT false,
      ADD COLUMN IF NOT EXISTS stage_history jsonb DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS status text,
      ADD COLUMN IF NOT EXISTS outcome text,
      ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone;
    `);
  } catch (e) {}

  let currentStage = Number(stage) || 1;
  let dbCurrentStepDone = false;
  let curRow: any = null;
  try {
    const curRes = await p.query(
      `SELECT * FROM inspections WHERE id::text = $1 OR reference = $1 LIMIT 1`,
      [id]
    );
    if (curRes.rows[0]) {
      curRow = curRes.rows[0];
      currentStage = Number(curRow.stage) || 1;
      dbCurrentStepDone = Boolean(curRow.current_step_done);
    }
  } catch (cErr) {}

  const isOfficerSubmit = markStepDone === true;

  // When Admin clicks "Save & Dispatch Updates" (isOfficerSubmit === false) on a stage that was already completed by the officer,
  // automatically advance to the next stage even if the dropdown was still on currentStage.
  let finalStage = Number(stage) || currentStage;
  if (!isOfficerSubmit && dbCurrentStepDone && finalStage === currentStage && currentStage < 9) {
    finalStage = currentStage + 1;
  }
  finalStage = Math.max(1, Math.min(9, finalStage));

  // If officer submitted -> true. If Admin dispatched -> false (for stages 1-8) so officer sees "Work In Progress (Officer Action Required)"
  const finalStepDone = isOfficerSubmit ? true : finalStage >= 9;
  const finalStatus = finalStage >= 9 && finalStepDone ? 'closed' : 'in_progress';
  const rawIncomingNotes = notes !== undefined ? notes : '';
  const finalOfficerName =
    officerName && officerName.trim()
      ? officerName.trim()
      : assignedAgentName && assignedAgentName.trim()
      ? assignedAgentName.trim()
      : curRow?.officer_name || '';
  const finalReportUrl = reportUrl !== undefined ? reportUrl : (curRow?.report_url ?? '');
  const finalAssignedAgent =
    assignedAgentName !== undefined
      ? assignedAgentName || finalOfficerName || null
      : finalOfficerName || curRow?.assigned_agent || null;

  // Build and persist per-stage history so every stage retains its own specific note and photos
  let existingHistory: Record<string, any> = {};
  if (curRow?.stage_history && typeof curRow.stage_history === 'object') {
    existingHistory = { ...curRow.stage_history };
    for (const [k, v] of Object.entries(existingHistory)) {
      if (v && typeof v === 'object' && Array.isArray(v.photos)) {
        existingHistory[k] = {
          ...v,
          photos: await offloadPhotoArray(v.photos),
        };
      }
    }
  }
  const cleanedIncomingNote = cleanNoteString(rawIncomingNotes);
  const incomingPhotos = await offloadPhotoArray(parsePhotoList(finalReportUrl));
  const compactReportUrl = serializePhotoList(incomingPhotos);
  const nowIso = new Date().toISOString();

  // Preserve currentStage entry when advancing
  let prevStageSavedNote = '';
  if (currentStage !== finalStage) {
    const prevKey = String(currentStage);
    const prevExisting = existingHistory[prevKey] || {};
    const prevNote = cleanNoteString(prevExisting.note || curRow?.notes || curRow?.outcome);
    const prevPhotos = await offloadPhotoArray(parsePhotoList(prevExisting.photos || curRow?.report_url));
    prevStageSavedNote = prevNote || DEFAULT_STAGE_MESSAGES[currentStage] || `Stage ${currentStage} verified and completed.`;
    existingHistory[prevKey] = {
      stage: currentStage,
      note: prevStageSavedNote,
      photos: prevPhotos.length > 0 ? prevPhotos : incomingPhotos,
      officerName: prevExisting.officerName || finalOfficerName || undefined,
      completed: true,
      updatedAt: prevExisting.updatedAt || nowIso,
    };
  }

  // Record entry for finalStage: if advancing to a new stage and the incoming note is identical to the previous stage's note,
  // use finalStage's own specific message so previous stage notes are never duplicated onto the new stage.
  const targetKey = String(finalStage);
  const prevTarget = existingHistory[targetKey] || {};
  const isDuplicateOfPrevStage =
    currentStage !== finalStage &&
    Boolean(cleanedIncomingNote) &&
    cleanedIncomingNote.toLowerCase() === prevStageSavedNote.toLowerCase();

  const targetStageNote =
    (!isDuplicateOfPrevStage && cleanedIncomingNote) ||
    cleanNoteString(prevTarget.note) ||
    DEFAULT_STAGE_MESSAGES[finalStage] ||
    `Stage ${finalStage} in progress.`;

  existingHistory[targetKey] = {
    stage: finalStage,
    note: targetStageNote,
    photos: incomingPhotos.length > 0 ? incomingPhotos : await offloadPhotoArray(parsePhotoList(prevTarget.photos)),
    officerName: finalOfficerName || prevTarget.officerName || undefined,
    completed: finalStepDone,
    updatedAt: nowIso,
  };

  const finalNotes = targetStageNote;
  const finalOutcome = finalStepDone ? targetStageNote : null;

  const res = await p.query(
    `UPDATE inspections
     SET stage = $2,
         status = $3,
         current_step_done = $4,
         outcome = $5,
         notes = $6,
         officer_name = $7,
         report_url = $8,
         assigned_agent = $9,
         stage_history = $10::jsonb,
         updated_at = now()
     WHERE id::text = $1 OR reference = $1
     RETURNING *`,
    [
      id,
      finalStage,
      finalStatus,
      finalStepDone,
      finalOutcome,
      finalNotes,
      finalOfficerName,
      compactReportUrl,
      finalAssignedAgent,
      JSON.stringify(existingHistory),
    ]
  );

  // Resolve and persist assigned_agent_id separately so UUID/FK constraints never block stage dispatch
  try {
    let resolvedAgentUuid = assignedAgentId || null;
    const lookupName = (finalAssignedAgent || finalOfficerName || '').split('(')[0].trim().toLowerCase();
    if (resolvedAgentUuid || lookupName) {
      const uRes = await p.query(
        `SELECT id, name FROM users
         WHERE ($1::text IS NOT NULL AND id::text = $1)
            OR ($2::text != '' AND (LOWER(name) = $2 OR LOWER(name) LIKE $3))
         LIMIT 1`,
        [resolvedAgentUuid, lookupName, `${lookupName.split(/\s+/)[0]}%`]
      );
      if (uRes.rows[0]?.id) {
        resolvedAgentUuid = String(uRes.rows[0].id);
      }
    }
    if (resolvedAgentUuid !== null || assignedAgentId === null) {
      await p
        .query(
          `UPDATE inspections SET assigned_agent_id = $2 WHERE id::text = $1 OR reference = $1`,
          [id, resolvedAgentUuid]
        )
        .catch(() => {});
      await p
        .query(
          `UPDATE inspections SET agent_id = $2 WHERE id::text = $1 OR reference = $1`,
          [id, resolvedAgentUuid]
        )
        .catch(() => {});
    }
  } catch (agErr) {}

  // Sync submissions table if matching reference exists
  try {
    if (res.rows[0]?.reference) {
      await p.query(
        `UPDATE submissions 
         SET status = $2,
             outcome = $3,
             assigned_agent = COALESCE($4, assigned_agent),
             updated_at = now()
         WHERE reference = $1`,
        [
          res.rows[0].reference,
          finalStatus,
          finalOutcome,
          finalAssignedAgent,
        ]
      );
    }
  } catch (subResetErr) {}

  return (
    res.rows[0] || {
      id,
      stage: finalStage,
      notes: finalNotes,
      officerName: finalOfficerName,
      reportUrl: finalReportUrl,
      currentStepDone: finalStepDone,
    }
  );
}

export async function markSectionNotificationsSeen(
  userKey: string,
  section: string
): Promise<void> {
  if (!userKey || !section) return;
  const normUser = userKey.trim().toLowerCase();
  const normSection = section.trim().toLowerCase();
  inMemoryNotificationReads.set(`${normUser}:${normSection}`, new Date(Date.now() + 2000).toISOString());

  const p = getDbPool();
  if (!p) return;

  try {
    await ensureSchemaColumns(p);
    await p.query(
      `INSERT INTO notification_reads (user_key, section, last_seen_at)
       VALUES (
         $1,
         $2,
         GREATEST(
           now(),
           COALESCE((SELECT MAX(COALESCE(updated_at, received_at, created_at)) FROM submissions), now()),
           COALESCE((SELECT MAX(COALESCE(updated_at, created_at)) FROM inspections), now()),
           COALESCE((SELECT MAX(COALESCE(updated_at, created_at)) FROM listings), now()),
           COALESCE((SELECT MAX(created_at) FROM users), now())
         )
       )
       ON CONFLICT (user_key, section)
       DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at`,
      [normUser, normSection]
    );
  } catch (err) {
    console.warn('[fdp:db] markSectionNotificationsSeen warning:', err);
  }
}

export async function getLiveNotificationCounts(
  agentId?: string,
  isAgent?: boolean,
  userKey?: string,
  activeSection?: string
): Promise<{
  consultations: number;
  enquiries: number;
  alerts: number;
  inspections: number;
  compliance: number;
  listings: number;
  agents: number;
  rates: number;
}> {
  const effectiveUserKey = (userKey || agentId || (isAgent ? 'agent-default' : 'admin-default')).trim().toLowerCase();
  const currentActive = activeSection ? activeSection.trim().toLowerCase() : '';

  if (currentActive) {
    await markSectionNotificationsSeen(effectiveUserKey, currentActive);
  }

  const getMemSeen = (sec: string) => inMemoryNotificationReads.get(`${effectiveUserKey}:${sec}`) || null;

  const p = getDbPool();
  if (!p) {
    return {
      consultations: getMemSeen('consultations') ? 0 : 1,
      enquiries: getMemSeen('enquiries') ? 0 : 1,
      alerts: getMemSeen('alerts') ? 0 : 1,
      inspections: getMemSeen('inspections') ? 0 : 1,
      compliance: 0,
      listings: 0,
      agents: 0,
      rates: getMemSeen('rates') ? 0 : getScrapedLogs().filter((l) => l.status === 'PENDING_REVIEW').length,
    };
  }

  try {
    await ensureSchemaColumns(p);

    const seenRes = await p
      .query(`SELECT section, last_seen_at FROM notification_reads WHERE user_key = $1`, [effectiveUserKey])
      .catch(() => ({ rows: [] as any[] }));

    const seenMap: Record<string, string> = {};
    for (const r of seenRes.rows) {
      if (r.section && r.last_seen_at) {
        seenMap[String(r.section).toLowerCase()] = new Date(r.last_seen_at).toISOString();
      }
    }
    for (const [k, v] of inMemoryNotificationReads.entries()) {
      if (k.startsWith(`${effectiveUserKey}:`)) {
        const sec = k.slice(effectiveUserKey.length + 1);
        if (!seenMap[sec] || new Date(v) > new Date(seenMap[sec])) {
          seenMap[sec] = v;
        }
      }
    }

    // Initialize baseline for static catalog sections (listings, agents) on first check so existing seed catalog doesn't show a badge until something new is added
    for (const baseSec of ['listings', 'agents']) {
      if (!seenMap[baseSec]) {
        await markSectionNotificationsSeen(effectiveUserKey, baseSec);
        seenMap[baseSec] = new Date().toISOString();
      }
    }

    const buildQuery = (
      sectionKey: string,
      baseSql: string,
      tsExpr: string,
      extraParams: any[] = []
    ): Promise<{ rows: { count: string }[] }> => {
      if (currentActive === sectionKey) {
        return Promise.resolve({ rows: [{ count: '0' }] });
      }
      const seenAt = seenMap[sectionKey];
      if (seenAt) {
        const paramIdx = extraParams.length + 1;
        return p
          .query(`${baseSql} AND ${tsExpr} > $${paramIdx}::timestamptz`, [...extraParams, seenAt])
          .catch(() => ({ rows: [{ count: '0' }] }));
      }
      return p.query(baseSql, extraParams).catch(() => ({ rows: [{ count: '0' }] }));
    };

    // If agent portal, compute counts using resolveAgentProfile-aware helpers so UUID, fallback IDs, officer names, and open queue items all match consistently
    if (isAgent) {
      const [agentConsults, agentEnquiries, agentAlerts, agentInspections] = await Promise.all([
        getLiveSubmissions('contact', agentId).catch(() => []),
        getLiveSubmissions('enquiry', agentId).catch(() => []),
        getLiveSubmissions('alert', agentId).catch(() => []),
        getLiveInspections(agentId).catch(() => []),
      ]);

      const countUnseen = (sec: string, items: any[], getTs: (item: any) => string | null | undefined) => {
        if (currentActive === sec) return 0;
        const seenAt = seenMap[sec];
        if (!seenAt) return items.length;
        const seenTime = new Date(seenAt).getTime();
        return items.filter((it) => {
          const ts = getTs(it);
          return ts ? new Date(ts).getTime() > seenTime : false;
        }).length;
      };

      const openConsults = agentConsults.filter((s: any) => !s.closedAt && s.status !== 'closed');
      const openEnquiries = agentEnquiries.filter((s: any) => !s.closedAt && s.status !== 'closed');
      const openAlerts = agentAlerts.filter((s: any) => !s.closedAt && s.status !== 'closed');
      const openInspections = agentInspections.filter((i: any) => (Number(i.stage) || 1) < 9 && !i.currentStepDone);

      const lRes = await buildQuery(
        'listings',
        agentId ? `SELECT count(*) FROM listings WHERE assigned_agent_id = $1` : `SELECT count(*) FROM listings WHERE true`,
        'COALESCE(updated_at, created_at)',
        agentId ? [agentId] : []
      );

      return {
        consultations: countUnseen('consultations', openConsults, (s) => s.updatedAt || s.receivedAt || s.createdAt),
        enquiries: countUnseen('enquiries', openEnquiries, (s) => s.updatedAt || s.receivedAt || s.createdAt),
        alerts: countUnseen('alerts', openAlerts, (s) => s.updatedAt || s.receivedAt || s.createdAt),
        inspections: countUnseen('inspections', openInspections, (i) => i.updatedAt || i.createdAt),
        compliance: 0,
        listings: parseInt(lRes.rows[0]?.count || '0', 10),
        agents: 0,
        rates: 0,
      };
    }

    // Admin portal queries
    const consultBase = `SELECT count(*) FROM submissions WHERE collection = 'contact' AND closed_at IS NULL`;
    const enquiryBase = `SELECT count(*) FROM submissions WHERE collection = 'enquiry' AND closed_at IS NULL`;
    const alertBase = `SELECT count(*) FROM submissions WHERE collection = 'alert' AND closed_at IS NULL`;
    const insBase = `SELECT count(*) FROM inspections WHERE stage < 9`;
    const dsrBase = `SELECT count(*) FROM submissions WHERE collection IN ('dsr', 'snag') AND closed_at IS NULL`;
    const listingsBase = `SELECT count(*) FROM listings WHERE true`;
    const agentsBase = `SELECT count(*) FROM users WHERE true`;

    const [cRes, eRes, alRes, iRes, dRes, lRes, aRes] = await Promise.all([
      buildQuery('consultations', consultBase, 'COALESCE(updated_at, received_at, created_at)'),
      buildQuery('enquiries', enquiryBase, 'COALESCE(updated_at, received_at, created_at)'),
      buildQuery('alerts', alertBase, 'COALESCE(updated_at, received_at, created_at)'),
      buildQuery('inspections', insBase, 'COALESCE(updated_at, created_at)'),
      buildQuery('compliance', dsrBase, 'COALESCE(updated_at, received_at, created_at)'),
      buildQuery('listings', listingsBase, 'COALESCE(updated_at, created_at)'),
      buildQuery('agents', agentsBase, 'created_at'),
    ]);

    // 7. Rates & Scraper (Admin only)
    let ratesCount = 0;
    if (!isAgent && currentActive !== 'rates') {
      const allLogs = await getScrapedLogsAsync().catch(() => getScrapedLogs());
      const pendingLogs = allLogs.filter((l) => l.status === 'PENDING_REVIEW');
      const seenRatesAt = seenMap['rates'];
      if (seenRatesAt) {
        ratesCount = pendingLogs.filter((l) => new Date(l.detectedAt) > new Date(seenRatesAt)).length;
      } else {
        ratesCount = pendingLogs.length;
      }
    }

    return {
      consultations: parseInt(cRes.rows[0]?.count || '0', 10),
      enquiries: parseInt(eRes.rows[0]?.count || '0', 10),
      alerts: parseInt(alRes.rows[0]?.count || '0', 10),
      inspections: parseInt(iRes.rows[0]?.count || '0', 10),
      compliance: parseInt(dRes.rows[0]?.count || '0', 10),
      listings: parseInt(lRes.rows[0]?.count || '0', 10),
      agents: parseInt(aRes.rows[0]?.count || '0', 10),
      rates: ratesCount,
    };
  } catch (err) {
    console.warn('[fdp:db] getLiveNotificationCounts error:', err);
    return { consultations: 0, enquiries: 0, alerts: 0, inspections: 0, compliance: 0, listings: 0, agents: 0, rates: 0 };
  }
}

// ─── Submissions Queries ─────────────────────────────────────────────────────

export async function getLiveSubmissions(collection?: string, agentId?: string): Promise<any[]> {
  const defaultSubmissions = [
    {
      id: 'sub-demo-01',
      reference: 'FDP-CON-90214',
      collection: 'contact',
      receivedAt: new Date(Date.now() - 3600000 * 3).toISOString(),
      dueAt: new Date(Date.now() + 86400000 * 2).toISOString(),
      payload: {
        fullName: 'Ngozi Eze',
        email: 'ngozi.eze@gmail.com',
        phone: '+2348039876543',
        subject: 'Property Consultation & Due Diligence Advisory',
        preferredDate: '2026-11-15',
        budget: '₦150M - ₦300M',
        message: 'Looking to purchase a 4-bedroom detached duplex in Guzape or Katampe Extension. Need full legal verification.',
      },
      clientName: 'Ngozi Eze',
      clientEmail: 'ngozi.eze@gmail.com',
      clientPhone: '+2348039876543',
      assignedAgentName: 'Emeka Nwosu (Senior Surveyor)',
      assignedAgentId: 'agent-fallback-01',
      assignedAgent: { id: 'agent-fallback-01', name: 'Emeka Nwosu (Senior Surveyor)' },
      status: 'in_progress',
      closedAt: null,
      outcome: null,
    },
    {
      id: 'sub-demo-02',
      reference: 'FDP-ENQ-10492',
      collection: 'enquiry',
      receivedAt: new Date(Date.now() - 3600000 * 8).toISOString(),
      dueAt: new Date(Date.now() + 86400000 * 3).toISOString(),
      payload: {
        name: 'Tunde Bakare',
        email: 'tunde.b@diasporainvest.co.uk',
        phone: '+447911123456',
        propertyTitle: 'The Bel-Air Guzape Penthouse',
        propertyPrice: '₦450,000,000',
        buyerType: 'diaspora',
        financing: 'mortgage',
        preferredDate: '2026-11-20',
        message: 'Diaspora investor based in London. Want to arrange an inspection for my local representative next week.',
      },
      clientName: 'Tunde Bakare',
      clientEmail: 'tunde.b@diasporainvest.co.uk',
      clientPhone: '+447911123456',
      assignedAgentName: 'Aisha Bello (Field Surveyor)',
      assignedAgentId: 'agent-fallback-02',
      assignedAgent: { id: 'agent-fallback-02', name: 'Aisha Bello (Field Surveyor)' },
      status: 'in_progress',
      closedAt: null,
      outcome: null,
    },
    {
      id: 'sub-demo-03',
      reference: 'FDP-CON-88419',
      collection: 'contact',
      receivedAt: new Date(Date.now() - 3600000 * 18).toISOString(),
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      payload: {
        fullName: 'Alhaji Musa Danladi',
        email: 'musa.danladi@kallc.ng',
        phone: '+2348021122334',
        subject: 'Commercial Land Acquisition',
        preferredDate: '2026-11-18',
        budget: '₦500M+',
        message: 'Interested in commercial plot in Central Business District Abuja with statutory C of O.',
      },
      clientName: 'Alhaji Musa Danladi',
      clientEmail: 'musa.danladi@kallc.ng',
      clientPhone: '+2348021122334',
      assignedAgentName: null,
      assignedAgentId: null,
      assignedAgent: null,
      status: 'pending',
      closedAt: null,
      outcome: null,
    },
    {
      id: 'sub-demo-04',
      reference: 'FDP-ALE-30419',
      collection: 'alert',
      receivedAt: new Date(Date.now() - 3600000 * 6).toISOString(),
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      payload: {
        email: 'ibrahim.musa@gmail.com',
        propertyType: 'Residential',
        budgetRange: '₦100M - ₦300M',
      },
      clientName: 'ibrahim.musa@gmail.com',
      clientEmail: 'ibrahim.musa@gmail.com',
      clientPhone: null,
      assignedAgentName: null,
      assignedAgentId: null,
      assignedAgent: null,
      status: 'pending',
      closedAt: null,
      outcome: null,
    },
  ];

  const p = getDbPool();
  const profile = agentId ? await resolveAgentProfile(p, agentId) : null;

  if (!p) {
    let list = defaultSubmissions;
    if (collection) list = list.filter((s) => s.collection === collection);
    if (profile) list = list.filter((s) => matchesAgentRecord(s, profile, false));
    return list;
  }

  await ensureSchemaColumns(p);

  const conditions: string[] = [];
  const params: any[] = [];
  let paramIdx = 1;

  if (collection) {
    conditions.push(`s.collection = $${paramIdx++}`);
    params.push(collection);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const res = await p.query(
    `SELECT s.id, s.reference, s.collection, s.received_at as "receivedAt", s.due_at as "dueAt",
            s.payload, s.ip_hash as "ipHash", s.user_agent as "userAgent",
            s.closed_at as "closedAt", s.closed_by as "closedBy", s.outcome, s.created_at as "createdAt",
            COALESCE(s.updated_at, s.closed_at, s.received_at, s.created_at) as "updatedAt",
            COALESCE(s.status, s.payload->>'status', CASE WHEN s.closed_at IS NOT NULL THEN 'closed' WHEN s.assigned_agent_id IS NOT NULL OR s.assigned_agent IS NOT NULL THEN 'in_progress' ELSE 'pending' END) as status,
            s.assigned_agent as "assignedAgentName", s.assigned_agent_id as "assignedAgentId"
     FROM submissions s
     ${whereClause}
     ORDER BY s.received_at DESC`,
    params
  );

  const mapped = res.rows.map((row) => {
    const pl = row.payload || {};
    const assignedAgentId = row.assignedAgentId || pl.assignedAgentId || null;
    const assignedAgentName = row.assignedAgentName || pl.assignedAgent || null;
    const finalStatus = row.status || pl.status || (row.closedAt ? 'closed' : ((assignedAgentId || assignedAgentName) ? 'in_progress' : 'pending'));
    return {
      ...row,
      status: finalStatus,
      assignedAgentId,
      assignedAgentName,
      assignedAgent: (assignedAgentId || assignedAgentName) ? {
        id: assignedAgentId,
        name: assignedAgentName || 'Assigned Officer',
      } : null,
      clientName: pl.fullName || pl.name || pl.clientName || pl.email || null,
      clientEmail: pl.email || pl.clientEmail || null,
      clientPhone: pl.phone || pl.clientPhone || pl.telephone || null,
    };
  });

  if (profile) {
    return mapped.filter((s) => matchesAgentRecord(s, profile, false));
  }
  return mapped;
}

export async function closeLiveSubmission(
  id: string,
  outcome: string,
  closedBy: string,
  status: string = 'closed'
): Promise<any> {
  const p = getDbPool();
  if (!p) {
    return {
      id,
      outcome,
      closedBy,
      status,
      closedAt: status === 'closed' ? new Date().toISOString() : null,
      message: 'Outcome notes saved successfully.',
    };
  }

  try {
    await p.query(`
      ALTER TABLE submissions 
      ADD COLUMN IF NOT EXISTS outcome text,
      ADD COLUMN IF NOT EXISTS closed_by text,
      ADD COLUMN IF NOT EXISTS closed_at timestamp with time zone,
      ADD COLUMN IF NOT EXISTS status text;
    `);
  } catch (e) {}

  const isClosed = status === 'closed';

  const res = await p.query(
    `UPDATE submissions
     SET outcome = $2,
         status = $4,
         updated_at = now(),
         closed_by = CASE WHEN $4 = 'closed' THEN $3 ELSE closed_by END,
         closed_at = CASE WHEN $4 = 'closed' THEN COALESCE(closed_at, now()) ELSE NULL END,
         payload = jsonb_set(
           jsonb_set(COALESCE(payload, '{}'::jsonb), '{notes}', to_jsonb(COALESCE($2, ''))),
           '{status}', to_jsonb($4::text)
         )
     WHERE id::text = $1 OR reference = $1 
     RETURNING *`,
    [id, outcome, closedBy, status]
  );

  // If this submission is an inspection (e.g. FDP-INS-...), also sync into inspections table
  try {
    await p.query(`
      ALTER TABLE inspections 
      ADD COLUMN IF NOT EXISTS status text,
      ADD COLUMN IF NOT EXISTS outcome text,
      ADD COLUMN IF NOT EXISTS updated_at timestamp with time zone;
    `);
    await p.query(
      `UPDATE inspections
       SET status = $2,
           outcome = $3,
           notes = CASE 
             WHEN $3 != '' AND notes IS NOT NULL AND notes NOT LIKE '%' || $3 || '%' THEN notes || E'\nOfficer Outcome: ' || $3
             WHEN $3 != '' AND notes IS NULL THEN $3
             ELSE notes
           END,
           updated_at = now()
       WHERE id::text = $1 OR reference = $1`,
      [id, status, outcome || '']
    );
  } catch (insSyncErr) {
    console.warn('[fdp:db] Could not sync inspection outcome:', insSyncErr);
  }

  return res.rows[0] || { id, outcome, closedBy, status };
}

// ─── Financing Queries ───────────────────────────────────────────────────────

function applyInMemoryFinancingOverrides(routes: FinancingRoute[]): FinancingRoute[] {
  return routes.map((r) => {
    const ov = inMemoryFinancingOverrides.get(r.id);
    return ov ? { ...r, ...ov } : r;
  });
}

export async function getLiveFinancingRoutes(): Promise<FinancingRoute[]> {
  try {
    const p = getDbPool();
    if (!p) return applyInMemoryFinancingOverrides([...defaultFinancingRoutes]);

    await ensureSchemaColumns(p);

    const res = await p.query(
      `SELECT id, name, institution, interest_rate_pct as "interestRatePct",
              max_term_years as "maxTermYears", min_equity_pct as "minEquityPct",
              eligibility, best_for as "bestFor", constraints, last_verified as "lastVerified",
              verification_note as "verificationNote"
       FROM financing_routes`
    );

    const dbById = new Map<string, any>();
    for (const r of res.rows) {
      dbById.set(r.id, {
        ...r,
        interestRatePct: r.interestRatePct !== null && r.interestRatePct !== undefined ? parseFloat(r.interestRatePct) : null,
        maxTermYears: r.maxTermYears !== null && r.maxTermYears !== undefined ? parseInt(String(r.maxTermYears), 10) : null,
        minEquityPct: r.minEquityPct !== null && r.minEquityPct !== undefined ? parseFloat(r.minEquityPct) : null,
      });
    }

    const merged: FinancingRoute[] = defaultFinancingRoutes.map((seed) => {
      const dbRow = dbById.get(seed.id);
      if (!dbRow) return { ...seed };
      return {
        ...seed,
        name: dbRow.name || seed.name,
        institution: dbRow.institution || seed.institution,
        interestRatePct: dbRow.interestRatePct !== undefined ? dbRow.interestRatePct : seed.interestRatePct,
        maxTermYears: dbRow.maxTermYears !== undefined && dbRow.maxTermYears !== null ? dbRow.maxTermYears : seed.maxTermYears,
        minEquityPct: dbRow.minEquityPct !== undefined && dbRow.minEquityPct !== null ? dbRow.minEquityPct : seed.minEquityPct,
        eligibility: dbRow.eligibility || seed.eligibility,
        bestFor: dbRow.bestFor || seed.bestFor,
        constraints: dbRow.constraints || seed.constraints,
        lastVerified: dbRow.lastVerified || seed.lastVerified,
        verificationNote: dbRow.verificationNote || seed.verificationNote,
      };
    });

    // Also include any custom DB financing routes not in defaultFinancingRoutes
    for (const [id, dbRow] of dbById.entries()) {
      if (!defaultFinancingRoutes.some((s) => s.id === id)) {
        merged.push(dbRow as FinancingRoute);
      }
    }

    return applyInMemoryFinancingOverrides(merged);
  } catch (err) {
    console.error('[fdp:db] getLiveFinancingRoutes error:', err);
    return applyInMemoryFinancingOverrides([...defaultFinancingRoutes]);
  }
}

export async function updateLiveFinancingRoute(id: string, updates: {
  name?: string;
  institution?: string;
  interestRatePct?: number | null;
  maxTermYears?: number | null;
  minEquityPct?: number | null;
  verificationNote?: string;
  lastVerified?: string;
}): Promise<any> {
  const seed = defaultFinancingRoutes.find((r) => r.id === id);
  const existingMem = inMemoryFinancingOverrides.get(id) || {};
  const nextMem: Partial<FinancingRoute> = { ...existingMem };
  if (updates.name !== undefined) nextMem.name = updates.name;
  if (updates.institution !== undefined) nextMem.institution = updates.institution;
  if (updates.interestRatePct !== undefined) nextMem.interestRatePct = updates.interestRatePct;
  if (updates.maxTermYears !== undefined && updates.maxTermYears !== null) nextMem.maxTermYears = updates.maxTermYears;
  if (updates.minEquityPct !== undefined && updates.minEquityPct !== null) nextMem.minEquityPct = updates.minEquityPct;
  if (updates.verificationNote !== undefined) nextMem.verificationNote = updates.verificationNote;
  nextMem.lastVerified = updates.lastVerified || new Date().toISOString().slice(0, 10);
  inMemoryFinancingOverrides.set(id, nextMem);

  const p = getDbPool();
  if (!p) {
    return { ...(seed || { id }), ...nextMem };
  }

  try {
    await ensureSchemaColumns(p);

    const baseName = updates.name || seed?.name || id;
    const baseInstitution = updates.institution || seed?.institution || 'Institutional Partner';
    const baseRate = updates.interestRatePct !== undefined ? updates.interestRatePct : (seed?.interestRatePct ?? null);
    const baseTerm = updates.maxTermYears !== undefined && updates.maxTermYears !== null ? updates.maxTermYears : (seed?.maxTermYears ?? 20);
    const baseEquity = updates.minEquityPct !== undefined && updates.minEquityPct !== null ? updates.minEquityPct : (seed?.minEquityPct ?? 20);
    const baseEligibility = seed?.eligibility || '';
    const baseBestFor = seed?.bestFor || '';
    const baseConstraints = seed?.constraints || '';
    const baseVerified = updates.lastVerified || new Date().toISOString().slice(0, 10);
    const baseNote = updates.verificationNote || seed?.verificationNote || '';

    const res = await p.query(
      `INSERT INTO financing_routes (
         id, name, institution, interest_rate_pct, max_term_years, min_equity_pct,
         eligibility, best_for, constraints, last_verified, verification_note, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
       ON CONFLICT (id) DO UPDATE SET
         name = COALESCE($12, financing_routes.name),
         institution = COALESCE($13, financing_routes.institution),
         interest_rate_pct = CASE WHEN $14::boolean THEN $4 ELSE financing_routes.interest_rate_pct END,
         max_term_years = COALESCE($15, financing_routes.max_term_years),
         min_equity_pct = COALESCE($16, financing_routes.min_equity_pct),
         verification_note = COALESCE($17, financing_routes.verification_note),
         last_verified = COALESCE($10, financing_routes.last_verified),
         updated_at = now()
       RETURNING id, name, institution, interest_rate_pct as "interestRatePct",
                 max_term_years as "maxTermYears", min_equity_pct as "minEquityPct",
                 last_verified as "lastVerified", verification_note as "verificationNote"`,
      [
        id,
        baseName,
        baseInstitution,
        baseRate,
        baseTerm,
        baseEquity,
        baseEligibility,
        baseBestFor,
        baseConstraints,
        baseVerified,
        baseNote,
        updates.name || null,
        updates.institution || null,
        updates.interestRatePct !== undefined,
        updates.maxTermYears !== undefined ? updates.maxTermYears : null,
        updates.minEquityPct !== undefined ? updates.minEquityPct : null,
        updates.verificationNote || null,
      ]
    );
    return res.rows[0] || { ...(seed || { id }), ...nextMem };
  } catch (err) {
    console.error('[fdp:db] updateLiveFinancingRoute error:', err);
    return { ...(seed || { id }), ...nextMem };
  }
}

// ─── Analytics Overview ──────────────────────────────────────────────────────

export async function getLiveAnalyticsOverview(agentId?: string): Promise<any> {
  const allScrapedLogs = await getScrapedLogsAsync().catch(() => getScrapedLogs());
  const pendingRateAlerts = allScrapedLogs.filter((l) => l.status === 'PENDING_REVIEW').length;

  try {
    const p = getDbPool();
    const livePortfolio = await getLiveListings({}).catch(() => ({ total: defaultListings.length, listings: defaultListings }));

    if (!p) {
      return {
        totalListings: livePortfolio.total,
        activeInspections: 0,
        completedInspections: 0,
        pendingSubmissions: 0,
        priceAlertsCount: pendingRateAlerts,
        recentInspections: [],
        recentSubmissions: [],
      };
    }

    await ensureSchemaColumns(p);

    // If agentId is provided (Field Officer dashboard), use the profile-aware helpers so all metrics & tables match the agent sections
    if (agentId) {
      const [agentIns, agentSubs] = await Promise.all([
        getLiveInspections(agentId).catch(() => []),
        getLiveSubmissions(undefined, agentId).catch(() => []),
      ]);

      const activeInspections = agentIns.filter((i: any) => (Number(i.stage) || 1) < 9).length;
      const completedInspections = agentIns.filter((i: any) => (Number(i.stage) || 1) >= 9).length;
      const actionableSubs = agentSubs.filter((s: any) => s.collection === 'enquiry' || s.collection === 'contact' || s.collection === 'alert');
      const pendingSubmissions = actionableSubs.filter((s: any) => !s.closedAt && s.status !== 'closed').length;

      return {
        totalListings: livePortfolio.total,
        activeInspections,
        completedInspections,
        pendingSubmissions,
        priceAlertsCount: pendingRateAlerts,
        recentInspections: agentIns.slice(0, 5).map((r: any) => ({
          id: r.id,
          reference: r.reference,
          clientName: r.clientName || 'Anonymous Client',
          stage: r.stage || 1,
          assignedAgent: r.assignedAgent || (r.officerName ? { name: r.officerName } : null),
        })),
        recentSubmissions: actionableSubs.slice(0, 5).map((r: any) => ({
          id: r.id,
          reference: r.reference,
          collection: r.collection,
          clientName: r.clientName || r.clientEmail || r.payload?.email || 'Anonymous Client',
          closedAt: r.closedAt,
          status: r.status || (r.closedAt ? 'closed' : 'pending'),
          assignedAgent: r.assignedAgent || null,
        })),
      };
    }

    const [activeInsCount, compInsCount, subCount, recentIns, recentSubs] = await Promise.all([
      p.query(`SELECT count(*) FROM inspections WHERE stage < 9`).catch(() => ({ rows: [{ count: '0' }] })),
      p.query(`SELECT count(*) FROM inspections WHERE stage >= 9`).catch(() => ({ rows: [{ count: '0' }] })),
      p.query(`SELECT count(*) FROM submissions WHERE closed_at IS NULL`).catch(() => ({ rows: [{ count: '0' }] })),
      p.query(
        `
        SELECT i.id, i.reference, 
               COALESCE(i.client_name, 'Anonymous Client') as "clientName", 
               i.stage, 
               COALESCE(NULLIF(i.officer_name, ''), NULLIF(i.assigned_agent, ''), u.name, '') as "assignedAgentName"
        FROM inspections i
        LEFT JOIN users u ON u.id::text = COALESCE(i.assigned_agent_id, i.agent_id)
        ORDER BY i.created_at DESC
        LIMIT 5
        `
      ).catch(() => ({ rows: [] })),
      p.query(
        `
        SELECT s.id, s.reference, s.collection,
               COALESCE(s.payload->>'fullName', s.payload->>'name', s.payload->>'clientName', s.payload->>'email', 'Anonymous Client') as "clientName",
               s.closed_at as "closedAt",
               COALESCE(s.status, s.payload->>'status', CASE WHEN s.closed_at IS NOT NULL THEN 'closed' WHEN s.assigned_agent_id IS NOT NULL OR s.assigned_agent IS NOT NULL THEN 'in_progress' ELSE 'pending' END) as status,
               COALESCE(s.assigned_agent, s.payload->>'assignedAgent', '') as "assignedAgentName"
        FROM submissions s
        ORDER BY s.received_at DESC
        LIMIT 5
        `
      ).catch(() => ({ rows: [] })),
    ]);

    return {
      totalListings: livePortfolio.total,
      activeInspections: parseInt(activeInsCount.rows[0]?.count || '0', 10),
      completedInspections: parseInt(compInsCount.rows[0]?.count || '0', 10),
      pendingSubmissions: parseInt(subCount.rows[0]?.count || '0', 10),
      priceAlertsCount: pendingRateAlerts,
      recentInspections: recentIns.rows.map((r: any) => ({
        id: r.id,
        reference: r.reference,
        clientName: r.clientName,
        stage: r.stage || 1,
        assignedAgent: r.assignedAgentName ? { name: r.assignedAgentName } : null,
      })),
      recentSubmissions: recentSubs.rows.map((r: any) => ({
        id: r.id,
        reference: r.reference,
        collection: r.collection,
        clientName: r.clientName,
        closedAt: r.closedAt,
        status: r.status || (r.closedAt ? 'closed' : 'pending'),
        assignedAgent: r.assignedAgentName ? { name: r.assignedAgentName } : null,
      })),
    };
  } catch (err) {
    console.error('[fdp:db] getLiveAnalyticsOverview error:', err);
    return {
      totalListings: defaultListings.length,
      activeInspections: 0,
      completedInspections: 0,
      pendingSubmissions: 0,
      priceAlertsCount: pendingRateAlerts,
      recentInspections: [],
      recentSubmissions: [],
    };
  }
}

// ─── User Authentication Queries ─────────────────────────────────────────────

export async function getUserByEmail(email: string): Promise<any | null> {
  const p = getDbPool();
  if (!p) return null;

  await ensureSchemaColumns(p);
  const res = await p.query(
    `SELECT id, name, email, password_hash as "passwordHash", role, phone, active
     FROM users
     WHERE LOWER(email) = LOWER($1) AND active = true LIMIT 1`,
    [email]
  );
  return res.rows[0] || null;
}

export async function getLiveUsers(): Promise<any[]> {
  const testAgents = getTestAgents();
  const p = getDbPool();
  if (!p) return testAgents;

  try {
    await ensureSchemaColumns(p);

    const [usersRes, insRes, listRes] = await Promise.all([
      p.query(
        `SELECT u.id, u.name, u.email, u.role, u.phone, u.active, u.created_at as "createdAt"
         FROM users u
         ORDER BY u.created_at ASC`
      ),
      p.query(
        `SELECT COALESCE(assigned_agent_id, agent_id, '') as "agentId",
                COALESCE(officer_name, assigned_agent, '') as "agentName"
         FROM inspections`
      ).catch(() => ({ rows: [] })),
      p.query(
        `SELECT COALESCE(assigned_agent_id, '') as "agentId",
                COALESCE(assigned_agent, '') as "agentName"
         FROM listings`
      ).catch(() => ({ rows: [] })),
    ]);

    const countForUser = (u: { id: string; name: string }) => {
      const uid = String(u.id || '').toLowerCase();
      const uname = String(u.name || '').toLowerCase();
      const baseName = uname.split('(')[0].trim();

      const assignedInspections = insRes.rows.filter((r: any) => {
        const rid = String(r.agentId || '').toLowerCase();
        const rname = String(r.agentName || '').toLowerCase();
        return (uid && rid === uid) || (baseName && rname && (rname === uname || rname.includes(baseName)));
      }).length;

      const assignedListings = listRes.rows.filter((r: any) => {
        const rid = String(r.agentId || '').toLowerCase();
        const rname = String(r.agentName || '').toLowerCase();
        return (uid && rid === uid) || (baseName && rname && (rname === uname || rname.includes(baseName)));
      }).length;

      return { assignedInspections, assignedListings };
    };

    const dbUsers = usersRes.rows.map((row) => ({
      ...row,
      _count: countForUser(row),
    }));

    // Production PostgreSQL is the sole source of truth — never inject demo agents
    return dbUsers;
  } catch (err) {
    console.error('[fdp:db] getLiveUsers error:', err);
    return [];
  }
}

export async function deleteLiveUser(
  idOrEmail: string
): Promise<{ deleted: boolean; error?: string; user?: { id: string; email: string; name: string } }> {
  const p = getDbPool();
  if (!p) {
    return { deleted: false, error: 'Database unavailable' };
  }

  await ensureSchemaColumns(p);
  const foundRes = await p.query(
    `SELECT id, name, email, role FROM users WHERE id::text = $1 OR LOWER(email) = LOWER($1) LIMIT 1`,
    [idOrEmail]
  );

  if (foundRes.rows.length === 0) {
    return { deleted: false, error: 'Account not found.' };
  }

  const target = foundRes.rows[0];
  if (target.role === 'SUPER_ADMIN') {
    const countRes = await p.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'SUPER_ADMIN'`);
    if ((countRes.rows[0]?.cnt ?? 0) <= 1) {
      return { deleted: false, error: 'Cannot delete the Principal Admin account.' };
    }
  }

  const targetId = String(target.id);
  const targetEmail = String(target.email);

  // Unassign any active references cleanly before deletion
  await Promise.all([
    p.query(
      `UPDATE inspections
       SET assigned_agent = NULL, assigned_agent_id = NULL, agent_id = NULL
       WHERE assigned_agent_id = $1 OR agent_id = $1`,
      [targetId]
    ).catch(() => {}),
    p.query(
      `UPDATE listings
       SET assigned_agent = NULL, assigned_agent_id = NULL
       WHERE assigned_agent_id = $1`,
      [targetId]
    ).catch(() => {}),
    p.query(
      `UPDATE submissions
       SET assigned_agent = NULL, assigned_agent_id = NULL
       WHERE assigned_agent_id = $1`,
      [targetId]
    ).catch(() => {}),
  ]);

  await p.query(`DELETE FROM users WHERE id = $1`, [target.id]);
  return { deleted: true, user: { id: targetId, email: targetEmail, name: target.name } };
}
