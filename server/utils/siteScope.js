import { normalizeRole } from '../middleware/auth.js';

export const DEFAULT_SITE = 'Baisgodam';

export const COMPANY_SITES = [
  {
    code: 'Baisgodam',
    label: 'Baisgodam (22 Godam)',
    shortCode: 'BGD',
    description: 'Main Plant — 22 Godam Industrial Area, Jaipur',
  },
  {
    code: 'Sitapura',
    label: 'Sitapura',
    shortCode: 'SIT',
    description: 'Sitapura Plant — Jaipur',
  },
];

const SITE_ALIASES = new Map([
  ['baisgodam', 'Baisgodam'],
  ['22godam', 'Baisgodam'],
  ['22 godam', 'Baisgodam'],
  ['bgd', 'Baisgodam'],
  ['baisgodam / 22 godam', 'Baisgodam'],
  ['baisgodam (22 godam)', 'Baisgodam'],
  ['main', 'Baisgodam'],
  ['main plant', 'Baisgodam'],
  ['vitromed', 'Baisgodam'],
  ['vitromed bg', 'Baisgodam'],
  ['sitapura', 'Sitapura'],
  ['sit', 'Sitapura'],
  ['sitapura plant', 'Sitapura'],
]);

export const VALID_SITE_CODES = new Set(COMPANY_SITES.map((s) => s.code));

export const isSuperAdminUser = (user) => normalizeRole(user?.role) === 'Super Admin';

/**
 * Normalize a raw site string to a canonical site code ('Baisgodam' | 'Sitapura'),
 * or return null when unrecognized (when allowNull=true).
 */
export const normalizeSite = (raw, fallback = DEFAULT_SITE) => {
  if (raw === undefined || raw === null) return fallback;
  const key = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return fallback;
  if (SITE_ALIASES.has(key)) return SITE_ALIASES.get(key);
  const exact = COMPANY_SITES.find((s) => s.code.toLowerCase() === key);
  if (exact) return exact.code;
  return fallback;
};

export const parseRequestedSite = (raw) => {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (s.toUpperCase() === 'ALL') return 'ALL';
  return normalizeSite(s, null);
};

export const getSiteShortCode = (site) => {
  const normalized = normalizeSite(site, DEFAULT_SITE);
  return COMPANY_SITES.find((s) => s.code === normalized)?.shortCode || 'BGD';
};

export const getSiteLabel = (site) => {
  const normalized = normalizeSite(site, DEFAULT_SITE);
  return COMPANY_SITES.find((s) => s.code === normalized)?.label || normalized;
};

export const getUserSite = (user) => {
  if (!user) return DEFAULT_SITE;
  return normalizeSite(user.site, DEFAULT_SITE);
};

/**
 * Resolve the read-scope site filter for the incoming request.
 * - Non-Super Admin (Admin / User): strictly locked to req.user.site (cannot override via header or query).
 * - Super Admin: may pass X-Active-Plant header or ?site= query ('ALL', 'Baisgodam', or 'Sitapura').
 *   Defaults to 'ALL' when unspecified.
 */
export const resolveActiveSiteFilter = (req) => {
  const user = req?.user;
  if (!user) {
    return { mode: 'single', site: DEFAULT_SITE };
  }

  if (!isSuperAdminUser(user)) {
    return { mode: 'single', site: getUserSite(user) };
  }

  const rawRequested =
    req?.headers?.['x-active-plant'] ??
    req?.query?.site ??
    req?.query?.activePlant ??
    null;

  const parsed = parseRequestedSite(rawRequested);
  if (!parsed || parsed === 'ALL') {
    return { mode: 'all', site: null };
  }

  return { mode: 'single', site: parsed };
};

/**
 * Resolve the target site for creating a new record.
 * - Non-Super Admin: ALWAYS locked to req.user.site (ignores req.body.site / header / query).
 * - Super Admin: uses requestedSite -> req.body.site -> X-Active-Plant header -> query.site -> DEFAULT_SITE.
 */
export const resolveWriteSite = (req, requestedSite = null) => {
  const user = req?.user;
  if (!user) return DEFAULT_SITE;

  if (!isSuperAdminUser(user)) {
    return getUserSite(user);
  }

  const candidates = [
    requestedSite,
    req?.body?.site,
    req?.headers?.['x-active-plant'],
    req?.query?.site,
    req?.query?.activePlant,
  ];

  for (const cand of candidates) {
    const parsed = parseRequestedSite(cand);
    if (parsed && parsed !== 'ALL') {
      return parsed;
    }
  }

  return DEFAULT_SITE;
};

/**
 * Merge mandatory site scoping into a Mongoose-style query object.
 * Always overwrites any caller-supplied `site` key for non-Super Admin callers.
 */
export const applySiteScope = (query = {}, req) => {
  const scope = resolveActiveSiteFilter(req);
  const nextQuery = { ...(query || {}) };
  if (scope.mode === 'single') {
    nextQuery.site = scope.site;
  }
  return nextQuery;
};

/**
 * Get a bare `{ site }` filter object (or `{}` for Super Admin in ALL mode).
 */
export const getSiteDbFilter = (req) => {
  const scope = resolveActiveSiteFilter(req);
  return scope.mode === 'single' ? { site: scope.site } : {};
};

/**
 * Verify a fetched DB record belongs to the caller's allowed site.
 */
export const canAccessSiteRecord = (record, req) => {
  if (!record) return false;
  if (isSuperAdminUser(req?.user)) return true;
  const userSite = getUserSite(req?.user);
  const recordSite = normalizeSite(record.site, DEFAULT_SITE);
  return recordSite === userSite;
};

/**
 * Strip `site` from update payloads for non-Super Admins so they cannot move records across plants.
 * For Super Admins, normalize `site` if explicitly provided (or drop if invalid/ALL).
 */
export const sanitizeSiteInUpdatePayload = (payload, req) => {
  if (!payload || typeof payload !== 'object') return payload;
  const clean = { ...payload };
  if (!isSuperAdminUser(req?.user)) {
    delete clean.site;
  } else if ('site' in clean) {
    const parsed = parseRequestedSite(clean.site);
    if (parsed && parsed !== 'ALL') {
      clean.site = parsed;
    } else {
      delete clean.site;
    }
  }
  return clean;
};

/**
 * Consistent denial response when a record exists in another plant.
 * Returns 404 to avoid leaking existence of records across plants.
 */
export const sendCrossSiteDenied = (res, label = 'Record') =>
  res.status(404).json({ success: false, message: `${label} not found` });

/**
 * Build a site-aware document number prefix.
 * Preserves legacy 'VIT' prefix for Baisgodam so existing conventions stay 100% unchanged.
 */
export const getSiteDocPrefix = (site) => {
  const normalized = normalizeSite(site, DEFAULT_SITE);
  return normalized === DEFAULT_SITE ? 'VIT' : getSiteShortCode(normalized);
};

export default {
  DEFAULT_SITE,
  COMPANY_SITES,
  VALID_SITE_CODES,
  isSuperAdminUser,
  normalizeSite,
  parseRequestedSite,
  getSiteShortCode,
  getSiteLabel,
  getUserSite,
  resolveActiveSiteFilter,
  resolveWriteSite,
  applySiteScope,
  getSiteDbFilter,
  canAccessSiteRecord,
  sanitizeSiteInUpdatePayload,
  sendCrossSiteDenied,
  getSiteDocPrefix,
};
