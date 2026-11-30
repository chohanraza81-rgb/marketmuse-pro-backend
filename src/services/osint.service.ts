// src/services/osint.service.ts - v3.0 - Evidence-scored OSINT
// OSINT data collection for counterfeit intelligence
// NEVER throws — returns empty arrays on failure
// ═══════════════════════════════════════════════════════════════════════════
// v3.0 CHANGES (over v2.0):
//   (1) Every result is now CLASSIFIED (listing / seller_site / social / forum /
//       article / official / lookalike_domain). v2.0 treated news articles,
//       "how to spot a fake" guides and even the brand's OWN website as
//       "suspected counterfeit listings".
//   (2) Risk is scored from EVIDENCE in the result (counterfeit language,
//       purchase intent, brand-in-domain, price vs retail reference, platform),
//       not just from the platform name. A normal eBay listing is no longer
//       "High" by default.
//   (3) Official / authorized domains can be allow-listed (options).
//   (4) Duplicate URLs merged; tracking params stripped; full ISO timestamps.
//   (5) Shopping results (with prices) are collected as listings.
//   (6) Keywords are scanned in parallel (bounded) instead of one by one.
//   (7) NEW: scanLookalikeDomains() — typo/keyword domain permutations checked
//       with real DNS resolution (no API key needed).
//   (8) REMOVED fake "modeled" keyword volumes/CPC/KD. Without DataForSEO the
//       metrics are null (unknown) — never invented numbers.
//   (9) Honest logging: results are "suspected", never "verified".
// ═══════════════════════════════════════════════════════════════════════════

import { promises as dns } from 'dns';
import { getSearchResults } from './serpapi';
import { getSerperResults } from './serper';
import { getScraperAPISearch } from './scraperapi';
import { isDataForSEOAvailable, fetchRealKeywordMetrics } from './dataforseo.service';
import { COUNTERFEIT_PLATFORMS, getCounterfeitKeywordsForBrand } from '../data/counterfeit-keywords';

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════

export type FindingClass =
  | 'listing' // known marketplace page
  | 'seller_site' // independent shop / website
  | 'social' // social / messaging
  | 'forum' // discussion / review site (context only)
  | 'article' // news / guide / informational (context only)
  | 'official' // brand's own or allow-listed domain (excluded)
  | 'lookalike_domain'; // permutation domain that resolves (needs manual review)

export type RiskLevel = 'Critical' | 'High' | 'Medium' | 'Low';

export interface OSINTFinding {
  keyword: string;
  platform: string;
  url: string;
  title: string;
  snippet: string;
  riskLevel: RiskLevel;
  timestamp: string; // full ISO retrieval time (chain of custody)
  source: 'live' | 'modeled';
  // v3.0
  classification: FindingClass;
  suspected: boolean; // true only for sellable results with enough counterfeit signals
  suspicionScore: number; // 0-100
  evidenceStrength: 'Strong' | 'Moderate' | 'Weak' | 'None';
  signals: string[]; // human-readable reasons for the score
  price: number | null; // local currency, when the result exposed a price
  matchedKeywords: string[];
}

export interface PlatformDistribution {
  platform: string;
  domain: string;
  findingsCount: number;
  riskLevel: string;
}

export interface KeywordAnalysis {
  keyword: string;
  volume: number | null;
  cpc: number | null;
  kd: number | null;
  intent: string;
  isModeled: boolean; // true = metrics unavailable / not verified (values are null)
  source?: 'dataforseo' | 'unavailable';
}

export interface OSINTOptions {
  officialDomains?: string[]; // brand's own domains (excluded from findings)
  authorizedDomains?: string[]; // authorized retailers (excluded)
  retailPrice?: number; // reference retail price in LOCAL currency (enables undercut signal)
  resultsPerKeyword?: number; // default 5
  concurrency?: number; // default 3
}

export interface LookalikeOptions {
  maxCandidates?: number; // default 60
  concurrency?: number; // default 10
  timeoutMs?: number; // default 2500
}

// ═══════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════

const brandSlug = (brand: string): string => brand.toLowerCase().replace(/[^a-z0-9]/g, '');

const cap = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const normalizeDomain = (d: string): string =>
  String(d || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');

// FIXED (kept from v2.0): Clean Google redirect links - Extract real URL or discard
export function cleanSerpUrl(rawUrl: string): string | null {
  if (!rawUrl) return null;

  if (rawUrl.includes('google.com/goto')) {
    try {
      const parsed = new URL(rawUrl);
      const inner = parsed.searchParams.get('url');
      if (inner) {
        try {
          const decoded = decodeURIComponent(inner);
          if (decoded.startsWith('http')) return decoded;
        } catch {
          if (inner.startsWith('http')) return inner;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  if (rawUrl.includes('google.com/search') || rawUrl.includes('google.com/url')) return null;
  if (!rawUrl.startsWith('http')) return null;
  return rawUrl;
}

const TRACKING_PARAMS = /^(utm_|fbclid|gclid|msclkid|igshid|mc_|ref$|ref_|source$|spm$|_ga)/i;

// Strip tracking params / hash / trailing slash so duplicates merge
function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    Array.from(u.searchParams.keys()).forEach(k => {
      if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
    });
    let out = u.toString();
    if (u.pathname !== '/' && out.endsWith('/')) out = out.slice(0, -1);
    return out;
  } catch {
    return url;
  }
}

export function extractDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    if (hostname === 'google.com' || hostname.endsWith('.google.com')) return 'unknown';
    return hostname;
  } catch {
    return 'unknown';
  }
}

function parsePrice(v: any): number | null {
  if (typeof v === 'number') return isFinite(v) && v > 0 ? v : null;
  if (typeof v !== 'string') return null;
  const m = v.replace(/\s/g, '').match(/\d[\d.,]*/);
  if (!m) return null;
  let s = m[0].replace(/[.,]+$/, '');
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot > -1 && lastComma > -1) {
    const dec = lastDot > lastComma ? '.' : ',';
    const th = dec === '.' ? ',' : '.';
    s = s.split(th).join('').replace(dec, '.');
  } else if (lastDot > -1 || lastComma > -1) {
    const sep = lastDot > -1 ? '.' : ',';
    const count = s.split(sep).length - 1;
    const after = s.length - s.lastIndexOf(sep) - 1;
    s = count > 1 || after === 3 ? s.split(sep).join('') : s.replace(sep, '.');
  }
  const n = parseFloat(s);
  return isFinite(n) && n > 0 ? n : null;
}

// Bounded parallel map (proper pool — workers pull the next item)
async function mapPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length || 1) }, worker));
}

// ═══════════════════════════════════════════════════════════════════════════
// SIGNALS & CLASSIFICATION
// ═══════════════════════════════════════════════════════════════════════════

const COUNTERFEIT_RE =
  /\b(replicas?|fake|counterfeits?|knock[\s-]?offs?|clones?|1\s?:\s?1|aaa\+*|mirror[\s-]?quality|super[\s-]?copy|first[\s-]?copy|master[\s-]?copy|dupes?|imitation|ua\s?quality|high[\s-]?quality\s+copy|unauthori[sz]ed)\b/i;
const COMMERCIAL_RE =
  /\b(buy|shop|order|price|cheap|sale|discount|outlet|wholesale|free shipping|cash on delivery|cod|in stock|add to cart|whatsapp|dm to order)\b/i;
const ARTICLE_RE =
  /\b(how to (spot|identify|tell)|spot(ting)? (a )?fake|real vs\.? fake|authenticity guide|guide|news|lawsuit|seized|raid|arrested|crackdown|study|warning|beware|scam alert|review|what is)\b/i;
const AUTHENTIC_RE = /\b(authentic|authori[sz]ed (dealer|retailer)|official (store|site)|genuine)\b/i;
const SALES_DOMAIN_RE = /(outlet|sale|cheap|discount|replica|factory|wholesale|shop|store)/i;
const PRODUCT_PATH_RE = /\/(itm|dp|gp\/product|product|products|item|items|listing|listings|p|shop|store|collections?|buy)(\/|$)/;
const SOCIAL_HOSTS = ['instagram', 'facebook', 'tiktok', 'telegram', 't.me', 'whatsapp', 'twitter', 'x.com', 'pinterest', 'snapchat', 'youtube'];
const FORUM_HOSTS = ['reddit', 'quora', 'forum', 'stackexchange', 'trustpilot'];

function levelOf(score: number): RiskLevel {
  return score >= 75 ? 'Critical' : score >= 55 ? 'High' : score >= 35 ? 'Medium' : 'Low';
}

const SELLABLE: FindingClass[] = ['listing', 'seller_site', 'social'];

function classifyFinding(args: {
  host: string;
  path: string;
  title: string;
  snippet: string;
  isKnownPlatform: boolean;
  official: boolean;
}): FindingClass {
  const { host, path, title, snippet, isKnownPlatform, official } = args;
  if (official) return 'official';
  if (FORUM_HOSTS.some(h => host.includes(h))) return 'forum';
  if (SOCIAL_HOSTS.some(h => host.includes(h))) return 'social';
  const articleish = ARTICLE_RE.test(title) || /\/(blog|news|article|articles|guide|guides|press|learn|wiki)(\/|$)/.test(path);
  if (articleish && !PRODUCT_PATH_RE.test(path)) return 'article';
  if (isKnownPlatform) return 'listing';
  const text = `${title} ${snippet}`;
  if (!COMMERCIAL_RE.test(text) && !COUNTERFEIT_RE.test(text) && !PRODUCT_PATH_RE.test(path)) return 'article';
  return 'seller_site';
}

function scoreFinding(args: {
  classification: FindingClass;
  title: string;
  snippet: string;
  platformRisk: string | undefined;
  host: string;
  slug: string;
  official: boolean;
  isKnownPlatform: boolean;
  price: number | null;
  retailPrice: number | undefined;
}): { score: number; signals: string[]; strength: 'Strong' | 'Moderate' | 'Weak' | 'None' } {
  const signals: string[] = [];
  let score = 0;
  const text = `${args.title} ${args.snippet}`;

  const tHit = COUNTERFEIT_RE.exec(args.title);
  const sHit = COUNTERFEIT_RE.exec(args.snippet);
  if (tHit) {
    score += 40;
    signals.push(`counterfeit language in title ("${tHit[0].toLowerCase()}")`);
  }
  if (sHit) {
    score += tHit ? 10 : 25;
    signals.push(`counterfeit language in snippet ("${sHit[0].toLowerCase()}")`);
  }
  const commercial = COMMERCIAL_RE.test(text);
  if (commercial) {
    score += 12;
    signals.push('commercial / purchase intent');
  }

  const platformPts: Record<string, number> = { Critical: 15, High: 10, Medium: 5, Low: 0 };
  const pp = platformPts[String(args.platformRisk)] ?? 0;
  if (pp >= 10) {
    score += pp;
    signals.push(`platform with elevated counterfeit risk (${args.platformRisk})`);
  }

  const hostCompact = args.host.replace(/[^a-z0-9]/g, '');
  if (!args.official && !args.isKnownPlatform && args.slug.length >= 3 && hostCompact.includes(args.slug)) {
    score += 20;
    signals.push('brand name used in a non-official domain');
    if (SALES_DOMAIN_RE.test(args.host)) {
      score += 10;
      signals.push('sales-style words in domain');
    }
  }

  if (args.classification === 'social' && commercial) {
    score += 8;
    signals.push('sold via social / messaging channel');
  }

  if (args.price !== null && args.retailPrice && args.retailPrice > 0 && args.price <= args.retailPrice * 0.6) {
    const pct = Math.round((1 - args.price / args.retailPrice) * 100);
    score += 15;
    signals.push(`price ${pct}% below the retail reference`);
  }

  if (AUTHENTIC_RE.test(text)) {
    score -= 10;
    signals.push('claims authenticity (unverified)');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const hasLanguage = !!(tHit || sHit);
  const strength: 'Strong' | 'Moderate' | 'Weak' | 'None' =
    hasLanguage && commercial ? 'Strong' : score >= 40 ? 'Moderate' : score >= 25 ? 'Weak' : 'None';
  return { score, signals, strength };
}

// ═══════════════════════════════════════════════════════════════════════════
// COLLECTION
// ═══════════════════════════════════════════════════════════════════════════

async function searchOnce(keyword: string, country: string): Promise<{ organic: any[]; shopping: any[] }> {
  let d: any = await getSearchResults(keyword, country).catch(() => null);
  if (!d?.organic_results?.length) d = await getScraperAPISearch(keyword, country).catch(() => null);
  if (!d?.organic_results?.length) d = await getSerperResults(keyword, country).catch(() => null);
  return {
    organic: Array.isArray(d?.organic_results) ? d.organic_results : [],
    shopping: [...(Array.isArray(d?.shopping_results) ? d.shopping_results : []), ...(Array.isArray(d?.inline_shopping_results) ? d.inline_shopping_results : [])],
  };
}

interface Ctx {
  slug: string;
  allow: string[];
  retailPrice: number | undefined;
  retrievedAt: string;
}

const isAllowed = (host: string, allow: string[]): boolean => allow.some(d => d && (host === d || host.endsWith('.' + d)));

const isOfficialByLabel = (host: string, slug: string): boolean => {
  const parts = host.split('.');
  const label = parts.length > 2 && ['co', 'com'].includes(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2] || parts[0];
  return label === slug && /\.(com|net|org)$|\.co\.[a-z]{2}$|\.com\.[a-z]{2}$/.test(host);
};

function buildFinding(args: { keyword: string; rawUrl: string; title: string; snippet: string; priceRaw?: any }, ctx: Ctx): OSINTFinding | null {
  const cleaned = cleanSerpUrl(args.rawUrl || '');
  if (!cleaned) return null;
  const url = normalizeUrl(cleaned);
  const host = extractDomain(url);
  if (host === 'unknown') return null;

  let path = '';
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    /* ignore */
  }

  const platform = COUNTERFEIT_PLATFORMS.find(p => host.includes(String(p.domain).replace('www.', '')));
  const official = isAllowed(host, ctx.allow) || isOfficialByLabel(host, ctx.slug);
  const title = args.title || 'Untitled listing';
  const snippet = args.snippet || '';
  const classification = classifyFinding({ host, path, title, snippet, isKnownPlatform: !!platform, official });
  const price = parsePrice(args.priceRaw);
  const { score, signals, strength } = scoreFinding({
    classification,
    title,
    snippet,
    platformRisk: platform?.risk as string | undefined,
    host,
    slug: ctx.slug,
    official,
    isKnownPlatform: !!platform,
    price,
    retailPrice: ctx.retailPrice,
  });

  const sellable = SELLABLE.includes(classification);
  const suspected = sellable && score >= 35;
  const hostLabel = cap(host.split('.').slice(-2, -1)[0] || host);
  const platformName = platform?.name || (classification === 'social' ? hostLabel : 'Web');

  return {
    keyword: args.keyword,
    platform: platformName,
    url,
    title,
    snippet,
    riskLevel: sellable ? levelOf(score) : 'Low',
    timestamp: ctx.retrievedAt,
    source: 'live',
    classification,
    suspected,
    suspicionScore: score,
    evidenceStrength: sellable ? strength : 'None',
    signals,
    price,
    matchedKeywords: [args.keyword],
  };
}

// ✅ Collect OSINT findings for a brand
export async function collectOSINTFindings(
  brand: string,
  country: string,
  maxKeywords: number = 10,
  options: OSINTOptions = {}
): Promise<OSINTFinding[]> {
  const keywords = getCounterfeitKeywordsForBrand(brand).slice(0, maxKeywords);
  const ctx: Ctx = {
    slug: brandSlug(brand),
    allow: [...(options.officialDomains || []), ...(options.authorizedDomains || [])].map(normalizeDomain).filter(Boolean),
    retailPrice: options.retailPrice && options.retailPrice > 0 ? options.retailPrice : undefined,
    retrievedAt: new Date().toISOString(),
  };
  const perKeyword = options.resultsPerKeyword ?? 5;
  const byUrl = new Map<string, OSINTFinding>();

  console.log(`🔍 [OSINT] Scanning ${keywords.length} keywords for ${brand}...`);

  const add = (f: OSINTFinding | null): void => {
    if (!f) return;
    const existing = byUrl.get(f.url);
    if (!existing) {
      byUrl.set(f.url, f);
      return;
    }
    const merged = Array.from(new Set([...existing.matchedKeywords, ...f.matchedKeywords]));
    const keep = f.suspicionScore > existing.suspicionScore ? f : existing;
    byUrl.set(f.url, { ...keep, matchedKeywords: merged });
  };

  await mapPool(keywords, options.concurrency ?? 3, async keyword => {
    try {
      const { organic, shopping } = await searchOnce(keyword, country);
      for (const r of organic.slice(0, perKeyword)) {
        const priceRaw = r?.rich_snippet?.top?.detected_extensions?.price ?? r?.rich_snippet?.bottom?.detected_extensions?.price ?? r?.price;
        add(buildFinding({ keyword, rawUrl: r.link || '', title: r.title || '', snippet: r.snippet || '', priceRaw }, ctx));
      }
      for (const s of shopping.slice(0, 5)) {
        add(
          buildFinding(
            { keyword, rawUrl: s.link || s.product_link || '', title: s.title || '', snippet: [s.source, s.snippet].filter(Boolean).join(' - '), priceRaw: s.extracted_price ?? s.price },
            ctx
          )
        );
      }
    } catch (e: any) {
      console.warn(`⚠️ [OSINT] Keyword "${keyword}" failed: ${e?.message}`);
    }
  });

  const findings = Array.from(byUrl.values()).sort((a, b) => b.suspicionScore - a.suspicionScore);
  const suspectedCount = findings.filter(f => f.suspected).length;
  console.log(`✅ [OSINT] Collected ${findings.length} results (${suspectedCount} suspected; none are verified counterfeit).`);
  return findings;
}

export const getSuspectedFindings = (findings: OSINTFinding[]): OSINTFinding[] => findings.filter(f => f.suspected);

// ═══════════════════════════════════════════════════════════════════════════
// LOOKALIKE DOMAINS (real DNS resolution, no API key)
// ═══════════════════════════════════════════════════════════════════════════

function lookalikeCandidates(slug: string, skipDomains: Set<string>, max: number): string[] {
  const typos = new Set<string>();
  const glyph: Record<string, string> = { o: '0', l: '1', i: '1', m: 'rn', w: 'vv' };
  if (slug.length >= 4) {
    for (let i = 0; i < slug.length; i++) {
      typos.add(slug.slice(0, i) + slug.slice(i + 1)); // omission
      typos.add(slug.slice(0, i) + slug[i] + slug.slice(i)); // duplication
      if (i < slug.length - 1) typos.add(slug.slice(0, i) + slug[i + 1] + slug[i] + slug.slice(i + 2)); // swap
      const g = glyph[slug[i]];
      if (g) typos.add(slug.slice(0, i) + g + slug.slice(i + 1)); // look-alike glyph
    }
  }
  typos.delete(slug);
  const typoList = Array.from(typos).filter(t => t.length >= 3);

  const words = ['official', 'outlet', 'sale', 'shop', 'store', 'online', 'discount', 'cheap', 'replica', 'factory'];
  const tlds = ['net', 'org', 'shop', 'store', 'online', 'xyz', 'co', 'top', 'site', 'info'];

  const ordered: string[] = [];
  typoList.forEach(t => ordered.push(`${t}.com`));
  words.forEach(w => {
    ordered.push(`${slug}${w}.com`);
    ordered.push(`${slug}-${w}.com`);
  });
  tlds.forEach(t => ordered.push(`${slug}.${t}`));
  typoList.forEach(t => ordered.push(`${t}.net`));

  const out: string[] = [];
  const seen = new Set<string>();
  for (const d of ordered) {
    if (seen.has(d) || skipDomains.has(d)) continue;
    seen.add(d);
    out.push(d);
    if (out.length >= max) break;
  }
  return out;
}

async function resolveIp(domain: string, timeoutMs: number): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      dns.resolve4(domain),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return Array.isArray(res) && res.length ? res[0] : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Resolving does NOT prove abuse (brands own many defensive domains). These are
// "domains to review", never counted as suspected listings.
export async function scanLookalikeDomains(brand: string, officialDomains: string[] = [], opts: LookalikeOptions = {}): Promise<OSINTFinding[]> {
  const slug = brandSlug(brand);
  if (slug.length < 3) return [];
  const skip = new Set(officialDomains.map(normalizeDomain).filter(Boolean));
  const candidates = lookalikeCandidates(slug, skip, opts.maxCandidates ?? 60);
  const retrievedAt = new Date().toISOString();
  const out: OSINTFinding[] = [];

  await mapPool(candidates, opts.concurrency ?? 10, async domain => {
    const ip = await resolveIp(domain, opts.timeoutMs ?? 2500);
    if (!ip) return;
    out.push({
      keyword: `lookalike:${domain}`,
      platform: 'Web',
      url: `https://${domain}`,
      title: `Lookalike domain resolves: ${domain}`,
      snippet: `Domain resolves to ${ip}. Registration owner and page content have NOT been checked; resolving alone does not prove abuse.`,
      riskLevel: 'Medium',
      timestamp: retrievedAt,
      source: 'live',
      classification: 'lookalike_domain',
      suspected: false,
      suspicionScore: 30,
      evidenceStrength: 'Weak',
      signals: ['domain resembles the brand name', 'DNS A record resolves'],
      price: null,
      matchedKeywords: [`lookalike:${domain}`],
    });
  });

  console.log(`✅ [OSINT] Lookalike scan: ${out.length} of ${candidates.length} candidate domains resolve (review manually).`);
  return out.sort((a, b) => a.url.localeCompare(b.url));
}

// ═══════════════════════════════════════════════════════════════════════════
// ANALYSIS
// ═══════════════════════════════════════════════════════════════════════════

const LEVEL_ORDER: RiskLevel[] = ['Low', 'Medium', 'High', 'Critical'];

// Platform distribution of SUSPECTED findings only, grouped by real domain
export function analyzePlatformDistribution(findings: OSINTFinding[]): PlatformDistribution[] {
  const map = new Map<string, PlatformDistribution>();
  for (const f of findings.filter(x => x.suspected)) {
    const domain = extractDomain(f.url);
    const key = domain !== 'unknown' ? domain : f.platform;
    const existing = map.get(key);
    if (existing) {
      existing.findingsCount++;
      if (LEVEL_ORDER.indexOf(f.riskLevel) > LEVEL_ORDER.indexOf(existing.riskLevel as RiskLevel)) existing.riskLevel = f.riskLevel;
    } else {
      map.set(key, { platform: f.platform, domain, findingsCount: 1, riskLevel: f.riskLevel });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.findingsCount - a.findingsCount);
}

// ✅ Keyword metrics: REAL (DataForSEO) or unavailable (null) — never invented
export async function analyzeCounterfeitKeywords(brand: string, country: string): Promise<KeywordAnalysis[]> {
  const keywords = getCounterfeitKeywordsForBrand(brand).slice(0, 15);

  if (isDataForSEOAvailable()) {
    try {
      const metrics = await fetchRealKeywordMetrics(keywords, country);
      if (metrics.length > 0) {
        console.log(`✅ [OSINT] DataForSEO keyword metrics: ${metrics.length} results.`);
        return metrics.map(m => ({
          keyword: m.keyword,
          volume: m.volume ?? null,
          cpc: m.cpc ?? null,
          kd: m.kd ?? null,
          intent: m.intent || 'transactional',
          isModeled: false,
          source: 'dataforseo' as const,
        }));
      }
    } catch (e: any) {
      console.warn(`⚠️ [OSINT] DataForSEO keyword analysis failed: ${e?.message}`);
    }
  }

  console.log('ℹ️ [OSINT] Keyword metrics unavailable (DataForSEO not connected/failed) — returning keywords without numbers.');
  return keywords.map(kw => ({
    keyword: kw,
    volume: null,
    cpc: null,
    kd: null,
    intent: 'unknown',
    isModeled: true,
    source: 'unavailable' as const,
  }));
}

// Kept for backward compatibility (not used by the generator)
export function formatEstimatedMoney(amount: number, currency: string = '$'): string {
  if (amount >= 1000000) return `${currency}${(amount / 1000000).toFixed(1)}M (Modeled Estimate)`;
  if (amount >= 1000) return `${currency}${(amount / 1000).toFixed(1)}K (Modeled Estimate)`;
  return `${currency}${Math.round(amount)} (Modeled Estimate)`;
}

export function roundLossEstimate(amount: number): number {
  return Math.round(amount / 10000) * 10000;
}
