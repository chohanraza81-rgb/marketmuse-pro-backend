// seo.report.generator.ts - v8.0 - CLEAN, REALISTIC, RESELLABLE
// ═══════════════════════════════════════════════════════════════════════════
// v8.0 CHANGES (found by reviewing a real generated report):
//   KEYWORD REALISM
//   (1) A typo in the niche ("setartup") flowed into 15+ keywords, titles and
//       pitches -> typos are detected against live SERP/suggestions and fixed
//       (the report states "interpreted as ...").
//   (2) Template "fallback" keywords ("what is X", "X guide") that no human types
//       are REMOVED. Keywords come from natural AI queries + real search
//       suggestions; no padding to 50 with fake ones.
//   (3) Near-duplicate keywords are merged ("...website" / "...website aud").
//   (4) Estimated metrics are reshaped to a realistic long-tail curve, scaled
//       to market size, rounded (~1.3K, not 2,315) and made consistent
//       (KD vs volume, CPC vs intent). Real DataForSEO metrics are used
//       untouched when available (optional ./dataforseo.service).
//   REPORT CLEAN-UP
//   (5) Removed filler sections: Client Value Proposition, Growth Accelerators,
//       Related Resources, SWOT, CEO Summary, generic On-Page Checklist,
//       static "Competitive Landscape", Case Studies placeholder.
//   (6) New Executive Summary (5 findings + 5 actions), consolidated 30/60/90
//       plan, risks, link targets from the LIVE SERP, and content outlines.
//   (7) Roadmap avoids keyword cannibalization (near-duplicate keywords are
//       grouped as "also target" on one page). Outdated years in titles fixed.
//   (8) Financial projection with made-up AOV/CVR replaced by "traffic value"
//       (estimated clicks x CPC), a standard SEO metric.
//   (9) AI figures not found in the data are flagged with a dagger; AI hype
//       phrases are dropped; AI failure is shown (Report Status: PARTIAL).
//   (10) Google Trends retried with a simplified term when the phrase is long.
//   Backward compatible: generateSEOReport(niche, country, clientName | options)
// ═══════════════════════════════════════════════════════════════════════════

import { cacheService } from './cache';
import { getGoogleTrends } from './trends';
import { getSearchResults, getKeywordSuggestions } from './serpapi';
import { getSerperResults } from './serper';
import { getScraperAPISearch } from './scraperapi';
import { convertCurrency } from './exchange';
import { runGroqWithRetry } from './groq';
import { getCountryData, getPublishers, getBacklinkSources, detectIndustry, type CountryData } from './countries';

// ═══════════════════════════════════════════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════════════════════════════════════════

const VERSION = 'v8.0';
const AI_PARALLEL = true;
const CACHE_TTL_OK = 86400;
const CACHE_TTL_DEGRADED = 900;
const TARGET_KEYWORDS = 50;
const MIN_KEYWORDS_FOR_REAL = 30;

const CLUSTER_NAMES = ['Foundations & Education', 'Tools & Comparisons', 'Commercial & Local', 'Advanced & Technical', 'Audience-Specific'];

// Rough size of the English-language search market relative to the US (heuristic, used only for ESTIMATED volumes)
const SEARCH_SCALE: Record<string, number> = { us: 1, gb: 0.22, ca: 0.12, au: 0.09, de: 0.08, sg: 0.025, sa: 0.03, ae: 0.03, pk: 0.06, in: 0.45, tr: 0.04, my: 0.05 };
const LOCAL_LANGUAGE: Record<string, string> = { de: 'German', sa: 'Arabic', ae: 'Arabic', tr: 'Turkish', my: 'Malay', pk: 'Urdu', in: 'Hindi' };

export interface SeoReportOptions {
  clientName?: string;
  autoCorrectNiche?: boolean; // default true
}

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════

interface KeywordType {
  keyword: string;
  volume: number | null;
  cpc: number | null; // USD until final conversion
  kd: number | null;
  intent: string;
  potential: string;
  cluster: string;
  source: 'ai' | 'suggest' | 'dataforseo';
  demand: number | null; // AI relative popularity index (1-100), estimates only
}

interface ClusterType {
  cluster_name: string;
  intent: string;
  difficulty: string;
  avg_kd: number;
  keyword_count: number;
  total_volume: number;
  target_pages: number;
  estimated_traffic_potential: number;
  priority: string;
}

// ═══════════════════════════════════════════════════════════════════════════
// GENERIC HELPERS
// ═══════════════════════════════════════════════════════════════════════════

const safeNumber = (val: any, fallback: number | null = null): number | null => {
  const num = Number(val);
  if (val === null || val === undefined || val === '' || isNaN(num) || num === 0) return fallback;
  return num;
};

const safeString = (val: any, fallback: string = ''): string => {
  if (!val || val === 'undefined' || val === 'null') return fallback;
  return String(val).replace(/[-.]mock$/i, '').trim() || fallback;
};

const clamp = (v: number, lo = 0, hi = 100): number => Math.min(hi, Math.max(lo, v));
const cap = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const cell = (val: any): string =>
  String(val ?? '')
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();

const hashUnit = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
};

const round2sig = (n: number): number => {
  if (!isFinite(n) || n <= 0) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(n)) - 1);
  return Math.round(n / p) * p;
};

const mostCommon = (arr: string[], fallback: string): string => {
  const counts = new Map<string, number>();
  arr.forEach(a => counts.set(a, (counts.get(a) || 0) + 1));
  let best = fallback;
  let bestN = 0;
  counts.forEach((n, k) => {
    if (n > bestN) {
      best = k;
      bestN = n;
    }
  });
  return best;
};

const toStrings = (x: any): string[] => (Array.isArray(x) ? x : []).map((v: any) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean);

// ── JSON extraction with stack-based truncation repair ─────────────────────
const repairJSON = (s: string): string => {
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if ((ch === '}' || ch === ']') && stack.length && stack[stack.length - 1] === ch) stack.pop();
  }
  let out = s;
  if (inStr) out += '"';
  out = out.replace(/,\s*$/, '').replace(/:\s*$/, ': null');
  while (stack.length) out += stack.pop();
  return out;
};

const extractJSON = (raw: any): any => {
  if (typeof raw === 'object' && raw !== null) return raw;
  if (!raw || typeof raw !== 'string') throw new Error('Empty or invalid AI response');
  let text = raw.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
  const start = text.indexOf('{');
  if (start === -1) throw new Error('No JSON object found');
  text = text.slice(start);
  const tryParse = (s: string): { ok: boolean; v: any } => {
    try {
      return { ok: true, v: JSON.parse(s) };
    } catch {
      return { ok: false, v: null };
    }
  };
  const light = (s: string): string => s.replace(/,\s*([}\]])/g, '$1').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '');
  const end = text.lastIndexOf('}');
  if (end > 0) {
    const body = text.slice(0, end + 1);
    let r = tryParse(body);
    if (r.ok) return r.v;
    r = tryParse(light(body));
    if (r.ok) return r.v;
  }
  let attempt = light(text);
  for (let i = 0; i < 400; i++) {
    const r = tryParse(repairJSON(attempt));
    if (r.ok) return r.v;
    const idx = attempt.lastIndexOf(',');
    if (idx <= 0) break;
    attempt = attempt.slice(0, idx);
  }
  throw new Error('AI response is not valid JSON');
};

// ═══════════════════════════════════════════════════════════════════════════
// TEXT HYGIENE (typos, old years, hype, unverified figures)
// ═══════════════════════════════════════════════════════════════════════════

const BANNED = [
  "in today's digital landscape", 'digital landscape', 'game-changer', 'game changer', 'unlock', 'leverage', 'delve', 'robust', 'seamless',
  'cutting-edge', 'holistic', 'synergy', "it's important to note", 'in conclusion', 'tapestry', 'ever-evolving', 'supercharge', 'elevate your',
  'dive into', 'revolutionize', 'transformative', 'unleash', 'harness the power', 'technically pristine', 'lightning-fast',
];
const hasBanned = (s: string): boolean => {
  const t = s.toLowerCase();
  return BANNED.some(p => t.includes(p));
};

function lev(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

// A niche word that appears NOWHERE in live results (search engines auto-correct) but has a close,
// frequent neighbour is probably a typo.
function detectTypoFixes(niche: string, docs: string[]): Array<{ from: string; to: string }> {
  if (docs.length < 6) return [];
  const freq = new Map<string, number>();
  docs.forEach(d => (d.toLowerCase().match(/[a-z]{3,}/g) || []).forEach(w => freq.set(w, (freq.get(w) || 0) + 1)));
  const fixes: Array<{ from: string; to: string }> = [];
  for (const t of niche.toLowerCase().match(/[a-z]{6,}/g) || []) {
    if (freq.has(t)) continue;
    let bestW = '';
    let bestD = 99;
    let bestF = 0;
    for (const [w, f] of Array.from(freq.entries())) {
      if (f < 3 || Math.abs(w.length - t.length) > 2) continue;
      const d = lev(t, w);
      if (d <= 2 && (d < bestD || (d === bestD && f > bestF))) {
        bestW = w;
        bestD = d;
        bestF = f;
      }
    }
    if (bestW) fixes.push({ from: t, to: bestW });
  }
  return fixes;
}

const applyFixes = (text: string, fixes: Array<{ from: string; to: string }>): string =>
  fixes.reduce((t, f) => t.replace(new RegExp(`\\b${f.from}\\b`, 'gi'), m => (m[0] === m[0].toUpperCase() ? cap(f.to) : f.to)), text);

const fixYears = (text: string, year: number): string => text.replace(/\b(20\d{2})\b/g, (m, y) => (Number(y) < year ? String(year) : m));

// ═══════════════════════════════════════════════════════════════════════════
// KEYWORD LOGIC
// ═══════════════════════════════════════════════════════════════════════════

const STOP = new Set(['a', 'an', 'the', 'to', 'for', 'of', 'in', 'on', 'and', 'or', 'how', 'what', 'is', 'are', 'do', 'does', 'can', 'i', 'my', 'your', 'with', 'at', 'by', 'from', 'it', 'be', 'vs', 'best', 'top']);
const tokens = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w && !STOP.has(w))
    .map(w => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w));
const jaccard = (a: string[], b: string[]): number => {
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  A.forEach(x => {
    if (B.has(x)) inter++;
  });
  const uni = A.size + B.size - inter;
  return uni ? inter / uni : 0;
};

const normalizeIntent = (v: any): string => {
  const s = String(v || '').toLowerCase();
  if (s.startsWith('trans')) return 'Transactional';
  if (s.startsWith('comm')) return 'Commercial';
  if (s.startsWith('nav')) return 'Navigational';
  return 'Informational';
};
const clusterForIntent = (intent: string): string => (intent === 'Informational' ? CLUSTER_NAMES[0] : intent === 'Commercial' ? CLUSTER_NAMES[1] : CLUSTER_NAMES[2]);
const potentialOf = (kd: number | null): string => (kd === null ? 'To be validated' : kd < 30 ? 'Easy Win' : kd < 60 ? 'Moderate' : 'Long Game');
const potentialIcon = (kd: number | null): string => (kd === null ? '⚪ TBD' : kd < 30 ? '🟢 Easy Win' : kd < 60 ? '🟡 Moderate' : '🔴 Long Game');
const ctrByKd = (kd: number | null): number => (kd === null ? 0.08 : kd < 20 ? 0.25 : kd < 30 ? 0.18 : kd < 40 ? 0.12 : kd < 60 ? 0.07 : 0.04);
const estTraffic = (k: KeywordType): number => Math.round((k.volume || 0) * ctrByKd(k.kd));
const opportunityScore = (k: KeywordType): number => (k.volume || 0) * (1 - (k.kd ?? 50) / 100) * (1 + Math.min(k.cpc || 0, 15) / 30);

function normalizeKeywords(list: any, seedSet: Set<string>, fixes: Array<{ from: string; to: string }>, year: number): KeywordType[] {
  if (!Array.isArray(list)) return [];
  const out: KeywordType[] = [];
  for (const k of list) {
    let kw = typeof k?.keyword === 'string' ? k.keyword.trim().toLowerCase().replace(/\s+/g, ' ') : '';
    kw = fixYears(applyFixes(kw, fixes), year);
    const wc = kw.split(' ').length;
    if (kw.length < 3 || kw.length > 90 || wc > 9) continue;
    if (/(.)\1{3,}/.test(kw)) continue; // "aaaa"
    const words = kw.split(' ');
    if (new Set(words).size < words.length - 1 && words.length > 3) continue; // heavy repetition
    const intent = normalizeIntent(k.intent);
    const kd = safeNumber(k.kd, null);
    const demand = safeNumber(k.demand_index ?? k.volume, null);
    const cpc = safeNumber(k.cpc, null);
    out.push({
      keyword: kw,
      volume: null,
      cpc: cpc !== null ? Math.max(0.1, Number(cpc.toFixed(2))) : null,
      kd: kd !== null ? Math.round(clamp(kd, 3, 85)) : null,
      intent,
      potential: 'To be validated',
      cluster: CLUSTER_NAMES.includes(String(k.cluster)) ? String(k.cluster) : clusterForIntent(intent),
      source: seedSet.has(kw) ? 'suggest' : 'ai',
      demand,
    });
  }
  return out;
}

// Drop near-duplicates, keeping the one with higher demand
function dedupeKeywords(list: KeywordType[]): KeywordType[] {
  const sorted = [...list].sort((a, b) => (b.demand ?? 0) - (a.demand ?? 0));
  const kept: Array<{ k: KeywordType; t: string[] }> = [];
  for (const k of sorted) {
    const t = tokens(k.keyword);
    if (!t.length) continue;
    if (kept.some(x => x.k.keyword === k.keyword || jaccard(x.t, t) >= 0.8)) continue;
    kept.push({ k, t });
  }
  return kept.map(x => x.k);
}

// Reshape ESTIMATED metrics to a realistic, internally consistent profile. Never applied to real data.
function shapeEstimates(list: KeywordType[], country: string): KeywordType[] {
  const scale = SEARCH_SCALE[country.toLowerCase()] ?? 0.08;
  const cap30 = Math.max(300, Math.round(30000 * scale));
  const sorted = [...list].sort((a, b) => (b.demand ?? 20) - (a.demand ?? 20) || hashUnit(a.keyword) - hashUnit(b.keyword));
  const maxIdx = clamp(sorted[0]?.demand ?? 70, 10, 100);
  const head = cap30 * (0.25 + 0.75 * (maxIdx / 100));
  const cpcRange: Record<string, [number, number]> = { Informational: [0.2, 6], Commercial: [1, 15], Transactional: [2, 25], Navigational: [0.2, 5] };

  return sorted.map((k, i) => {
    const damp = k.intent === 'Transactional' ? 0.6 : k.intent === 'Commercial' ? 0.8 : 1;
    const jitter = 0.85 + 0.3 * hashUnit(k.keyword + 'v');
    const volume = Math.max(10, round2sig(head * Math.pow(i + 1, -0.75) * damp * jitter));
    const intentAdj = k.intent === 'Transactional' ? 3 : k.intent === 'Commercial' ? 3 : 0;
    const localAdj = k.cluster === 'Commercial & Local' ? -3 : 0;
    const expectedKd = 14 + 8 * Math.log10(volume) + intentAdj + localAdj;
    const kd = Math.round(clamp(k.kd !== null ? 0.6 * k.kd + 0.4 * expectedKd : expectedKd, 5, 80));
    const [lo, hi] = cpcRange[k.intent] || [0.2, 8];
    const cpc = Number(clamp(k.cpc ?? (lo + hi) / 4, lo, hi).toFixed(2));
    return { ...k, volume, kd, cpc, potential: potentialOf(kd) };
  });
}

async function loadRealMetrics(keywords: string[], country: string): Promise<Map<string, { volume: number | null; cpc: number | null; kd: number | null; intent?: string }>> {
  const out = new Map<string, { volume: number | null; cpc: number | null; kd: number | null; intent?: string }>();
  try {
    const modPath = './dataforseo.service';
    const mod: any = await import(modPath);
    if (typeof mod?.isDataForSEOAvailable !== 'function' || !mod.isDataForSEOAvailable()) return out;
    const rows: any[] = (await mod.fetchRealKeywordMetrics(keywords, country)) || [];
    rows.forEach(r => {
      if (r?.keyword) out.set(String(r.keyword).toLowerCase().trim(), { volume: safeNumber(r.volume, null), cpc: safeNumber(r.cpc, null), kd: safeNumber(r.kd, null), intent: r.intent });
    });
  } catch {
    /* DataForSEO not connected */
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════
// COMPUTED ANALYTICS
// ═══════════════════════════════════════════════════════════════════════════

const kdLabel = (kd: number | null): string => (kd === null ? '⚪ TBD' : kd < 20 ? '🟢 Easy' : kd < 40 ? '🟡 Moderate' : kd < 60 ? '🟠 Hard' : '🔴 Very Hard');
const effortFor = (kd: number | null): string => (kd === null ? 'TBD' : kd < 20 ? '2-4 weeks' : kd < 40 ? '1-3 months' : kd < 60 ? '3-6 months' : '6-12 months');

function buildClusters(keywords: KeywordType[]): ClusterType[] {
  const groups = new Map<string, KeywordType[]>();
  keywords.forEach(k => groups.set(k.cluster, [...(groups.get(k.cluster) || []), k]));
  const raw = Array.from(groups.entries()).map(([name, kws]) => {
    const kds = kws.map(k => k.kd).filter((v): v is number => v !== null);
    const avgKd = kds.length ? Math.round(kds.reduce((a, b) => a + b, 0) / kds.length) : 35;
    return {
      cluster_name: name,
      intent: mostCommon(kws.map(k => k.intent), 'Informational'),
      difficulty: avgKd < 25 ? 'Easy' : avgKd < 40 ? 'Moderate' : 'Hard',
      avg_kd: avgKd,
      keyword_count: kws.length,
      total_volume: kws.reduce((s, k) => s + (k.volume || 0), 0),
      target_pages: Math.max(1, Math.ceil(kws.length / 3)),
      estimated_traffic_potential: kws.reduce((s, k) => s + estTraffic(k), 0),
      priority: 'P3',
    };
  });
  raw.sort((a, b) => b.estimated_traffic_potential - a.estimated_traffic_potential);
  raw.forEach((c, i) => (c.priority = i < 2 ? 'P1' : i < 4 ? 'P2' : 'P3'));
  return raw;
}

function computeRankingScore(keywords: KeywordType[]): number {
  if (!keywords.length) return 50;
  const kds = keywords.map(k => k.kd).filter((v): v is number => v !== null);
  const avgKd = kds.length ? kds.reduce((a, b) => a + b, 0) / kds.length : 40;
  const easyShare = keywords.filter(k => (k.kd ?? 50) < 30).length / keywords.length;
  const totalVol = keywords.reduce((s, k) => s + (k.volume || 0), 0);
  const volScore = Math.min(100, (Math.log10(totalVol + 1) / 5) * 100);
  return Math.round(clamp(easyShare * 100 * 0.45 + (100 - avgKd) * 0.35 + volScore * 0.2));
}

function classifySerp(url: string): { kind: 'community' | 'video' | 'platform' | 'learning' | 'institution' | 'site'; strengths: string; weaknesses: string; gap: string } {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    /* ignore */
  }
  if (/reddit\.|quora\.|stackoverflow\.|stackexchange\.|forum/.test(host))
    return { kind: 'community', strengths: 'Authentic user discussion and freshness.', weaknesses: 'Unstructured answers of uneven quality.', gap: 'A structured, expert-reviewed guide answering the same questions.' };
  if (/youtube\.|vimeo\./.test(host))
    return { kind: 'video', strengths: 'Video visibility and engagement.', weaknesses: 'Hard to skim; little searchable depth.', gap: 'A written step-by-step companion with templates.' };
  if (/coursera\.|udemy\.|edx\.|skillshare\.|linkedin\.com|codecademy\.|datacamp\.|pluralsight\.|udacity\./.test(host))
    return { kind: 'learning', strengths: 'Brand trust and structured curriculum.', weaknesses: 'Often gated; generic, not local.', gap: 'Free, localized content with practical examples.' };
  if (/medium\.|substack\.|dev\.to|hashnode\./.test(host))
    return { kind: 'platform', strengths: 'Built-in distribution on a trusted platform.', weaknesses: 'No topical authority for the author; variable quality.', gap: 'A dedicated topic hub with consistent depth and internal links.' };
  if (/wikipedia\./.test(host) || /\.gov(\.|$)|\.edu(\.|$)/.test(host))
    return { kind: 'institution', strengths: 'Very high authority.', weaknesses: 'Dry and rarely actionable.', gap: 'Practitioner-led, actionable content with local context.' };
  return { kind: 'site', strengths: 'Currently ranking for this query.', weaknesses: 'Depth and local relevance should be checked.', gap: 'A deeper, more current, localized resource.' };
}

const SKIP_LINK_HOSTS = /reddit\.|quora\.|youtube\.|medium\.|linkedin\.|facebook\.|wikipedia\.|pinterest\.|twitter\.|x\.com|github\.|stackoverflow\./;

// ═══════════════════════════════════════════════════════════════════════════
// PROMPTS
// ═══════════════════════════════════════════════════════════════════════════

const JSON_RULES = 'Return ONLY valid JSON. NO markdown. NO code blocks. NO commentary. Start with { and end with }.';
const STYLE = `STYLE: write like a senior consultant. Specific, plain, short sentences. Every recommendation names a concrete keyword, competitor, page, or fact from the data. No hype or filler words (for example: leverage, unlock, robust, seamless, game-changer, holistic). No emojis. Do not invent statistics, prices, or sources; if something is not in the data, leave it out.`;

const buildKeywordPrompt = (niche: string, country: string, batch: 'A' | 'B' | 'C', ctx: { seeds: string[]; serpTitles: string[]; exclude: string[] }, year: number): string => {
  const cd = getCountryData(country);
  const focus: Record<string, string> = {
    A: `Informational demand: how-to, learning, beginner and problem-aware queries about the topic. At least 4 include a ${cd.name} modifier.`,
    B: `Commercial and local demand: tools, platforms, services, agencies, pricing, costs, setup help, courses. At least 8 include a ${cd.name} modifier (state, city, local program, local rules).`,
    C: `Questions and comparisons: "vs" queries, "is it worth it", "how long", "how much", legal/cost/time questions a person asks before deciding. Mix of local and general.`,
  };
  return `TASK: KEYWORDS-${batch}
You are a senior SEO strategist. ${JSON_RULES}

Topic: "${niche}" | Target market: ${cd.name} | Current year: ${year}

Generate EXACTLY 25 UNIQUE search queries that real people in ${cd.name} would type about this topic.
${focus[batch]}

Real queries seen in live search suggestions (use relevant ones verbatim): ${ctx.seeds.slice(0, 20).join(' ; ') || 'none'}
Titles of pages ranking now (topical context only): ${ctx.serpTitles.slice(0, 8).join(' ; ') || 'none'}
Do NOT repeat: ${ctx.exclude.slice(0, 40).join(' ; ') || 'none'}

Rules:
- Natural queries only, exactly how a person types them: lowercase, 2-8 words. No templates ("what is X", "X guide") unless a person would really type that. No stuffing. No near-duplicates of each other.
- Use no year except ${year}.
- "demand_index": integer 1-100, the RELATIVE popularity of the query in ${cd.name} (100 = the most searched query on this topic). Use a realistic spread: a few high, most low (5-35). Do not give absolute search volumes.
- "kd": 5-75 (higher for broad or commercial terms). "cpc": USD (informational 0.2-4, commercial 1-12, transactional 2-20).
- "intent": Informational, Commercial, Transactional, or Navigational. "cluster": exactly one of ${CLUSTER_NAMES.map(c => `"${c}"`).join(', ')}.

Return: {"keywords":[{"keyword":"<query>","demand_index":<int>,"cpc":<usd>,"kd":<int>,"intent":"<intent>","cluster":"<cluster>"}]}`;
};

const buildRoadmapPrompt = (niche: string, country: string, picks: Array<{ k: KeywordType; also: string[] }>, year: number): string => {
  const cd = getCountryData(country);
  const list = picks.map((p, i) => `${i + 1}. "${p.k.keyword}" (intent ${p.k.intent}, est. volume ${p.k.volume ?? 'n/a'}, KD ${p.k.kd ?? 'n/a'})${p.also.length ? ` | also covers: ${p.also.join('; ')}` : ''}`).join('\n');
  return `TASK: ROADMAP
You are a senior SEO strategist. ${JSON_RULES}
${STYLE}

Topic: "${niche}" | Market: ${cd.name} | Current year: ${year}

Create a 12-week content roadmap. Page N targets keyword N (same order). Page 1 is the pillar page.
${list}

For each page return a title (max 70 characters, natural, keyword used once, ${cd.name} angle only where it fits, no "Week N:" prefix, use no year except ${year}), a content type, a word count (1200-3500), and 4 H2 headings that a reader would expect.
content type: one of Pillar Article, Tutorial Guide, Comparison, Technical Guide, Checklist, Local Resource Guide, Case Study.

Return: {"content_roadmap":[{"week":1,"title":"","type":"","word_count":0,"h2_outline":["","","",""]}]} with exactly 12 items.`;
};

const buildInsightsPrompt = (niche: string, country: string, top: KeywordType[], serp: string[], trendNote: string, regs: string): string => {
  const cd = getCountryData(country);
  return `TASK: INSIGHTS
You are a senior SEO strategist. ${JSON_RULES}
${STYLE}

Topic: "${niche}" | Market: ${cd.name}
Top keyword opportunities (estimated metrics): ${top.slice(0, 12).map(k => `${k.keyword} (vol ~${k.volume ?? '?'}, KD ${k.kd ?? '?'})`).join(' ; ')}
Pages ranking now: ${serp.join(' ; ') || 'unavailable'}
Trend data: ${trendNote}
Local rules (database): ${regs}

Return:
{
  "key_findings": [ { "finding": "<max 35 words, evidence from the data>", "so_what": "<max 20 words>" } ],
  "top_actions": [ { "action": "<imperative, max 25 words, names a keyword or competitor>", "why": "<max 20 words>", "impact": "High|Medium|Low", "effort": "High|Medium|Low" } ],
  "trend_assessment": "<2-3 sentences; if trend data is unavailable say so once and describe the SERP instead>",
  "local_notes": [ "<3 market-specific points about ${cd.name} relevant to this topic; no numbers unless in the data above>" ]
}
key_findings: exactly 5. top_actions: exactly 5, ordered by impact then effort.`;
};

const buildSerpLinkPrompt = (
  niche: string,
  country: string,
  serp: Array<{ position: number; title: string; link: string; snippet: string }>,
  publishers: Array<{ name: string; sector: string }>
): string => {
  const cd = getCountryData(country);
  return `TASK: SERP-LINKS
You are a senior SEO strategist. ${JSON_RULES}
${STYLE}

Topic: "${niche}" | Market: ${cd.name}

PART A - live results (use ONLY title, URL and snippet; no invented metrics):
${serp.map(s => `#${s.position} ${s.title} | ${s.link} | ${s.snippet.slice(0, 160)}`).join('\n') || 'none'}

PART B - publishers for guest-post pitches:
${publishers.map(p => `- ${p.name} (${p.sector})`).join('\n') || 'none'}

Return:
{
  "serp_analysis": [ { "position": 1, "strengths": "<1 sentence>", "weaknesses": "<1 sentence>", "gap": "<1 sentence: what a new ${cd.name}-focused page can do better>" } ],
  "link_pitches": [ { "site": "<exact publisher name>", "pitch": "<1-2 sentences, specific to the topic and that publisher's audience>" } ],
  "guest_posts": ["<5 specific titles>"]
}`;
};

const buildPlanPrompt = (niche: string, country: string, titles: string[]): string => {
  const cd = getCountryData(country);
  return `TASK: PLAN
You are a senior SEO strategist. ${JSON_RULES}
${STYLE}

Topic: "${niche}" | Market: ${cd.name}
Roadmap pages: ${titles.join(' ; ')}

Return:
{
  "plan_30_60_90": { "days_30": ["<3 tasks>"], "days_60": ["<3 tasks>"], "days_90": ["<3 tasks>"] },
  "risks": [ { "risk": "<max 25 words>", "mitigation": "<max 25 words>", "impact": "High|Medium|Low" } ]
}
Tasks build on each other, each max 25 words and tied to the roadmap pages above. risks: exactly 3, specific to this topic and market.`;
};

// ═══════════════════════════════════════════════════════════════════════════
// DATA FETCHING
// ═══════════════════════════════════════════════════════════════════════════

async function fetchSerp(niche: string, country: string): Promise<any> {
  let d: any = await getScraperAPISearch(niche, country).catch(() => null);
  if (!d?.organic_results?.length) d = await getSearchResults(niche, country).catch(() => null);
  if (!d?.organic_results?.length) d = await getSerperResults(niche, country).catch(() => null);
  return d;
}

async function fetchSuggestions(niche: string, country: string): Promise<string[]> {
  try {
    const raw: any = await (getKeywordSuggestions as any)(niche, country);
    const arr: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.suggestions) ? raw.suggestions : Array.isArray(raw?.keywords) ? raw.keywords : [];
    return arr
      .map((x: any) => (typeof x === 'string' ? x : x?.keyword || x?.query || x?.suggestion || x?.value || ''))
      .map((s: any) => String(s).trim().toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
}

const TREND_STOP = new Set(['method', 'methods', 'making', 'make', 'tool', 'tools', 'guide', 'best', 'how', 'to', 'for', 'the', 'a', 'an', 'of', 'and', 'in']);
async function fetchTrends(niche: string, country: string): Promise<{ data: number[]; term: string }> {
  const first: any = await getGoogleTrends(niche, country).catch(() => []);
  const clean = (x: any): number[] => (Array.isArray(x) ? x : []).map((v: any) => Number(v)).filter((v: number) => isFinite(v));
  if (clean(first).length >= 3) return { data: clean(first), term: niche };
  const short = niche.toLowerCase().replace(/\b20\d\d\b/g, '').split(/\s+/).filter(w => w && !TREND_STOP.has(w)).slice(0, 3).join(' ');
  if (short && short !== niche.toLowerCase()) {
    const second: any = await getGoogleTrends(short, country).catch(() => []);
    if (clean(second).length >= 3) return { data: clean(second), term: short };
  }
  return { data: clean(first), term: niche };
}

async function callAI(label: string, prompt: string, niche: string, country: string): Promise<any | null> {
  try {
    const res = await runGroqWithRetry(prompt, JSON.stringify({ niche, country }), 3);
    const parsed = extractJSON(res);
    console.log(`✅ [${label}] OK`);
    return parsed;
  } catch (err: any) {
    console.error(`❌ [${label}] Failed:`, err?.message);
    return null;
  }
}

async function runJobs<T>(jobs: Array<() => Promise<T>>): Promise<T[]> {
  if (AI_PARALLEL) return Promise.all(jobs.map(j => j()));
  const out: T[] = [];
  for (const j of jobs) out.push(await j());
  return out;
}

async function getUsdToLocalRate(country: string, fallback: number): Promise<number> {
  try {
    const r = Number(await convertCurrency(1, 'USD', country.toUpperCase()));
    if (isFinite(r) && r > 0) return r;
  } catch {
    /* fallback */
  }
  return fallback;
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN GENERATOR
// ═══════════════════════════════════════════════════════════════════════════

export async function generateSEOReport(nicheInput: string, country: string, optionsOrClient: string | SeoReportOptions = '[Client Name]') {
  const opts: SeoReportOptions = typeof optionsOrClient === 'string' ? { clientName: optionsOrClient } : optionsOrClient || {};
  const clientName = opts.clientName || '[Client Name]';
  const nicheEntered = (nicheInput || '').trim();
  const cacheKey = `seo_v8_${nicheEntered.toLowerCase()}_${country.toLowerCase()}_${clientName}_${opts.autoCorrectNiche === false ? 'x' : 'a'}`;
  const cached = cacheService.get(cacheKey);
  if (cached) return cached;

  console.log(`🔍 [SEO ${VERSION}] Generating for "${nicheEntered}" in ${country}...`);

  const countryData: CountryData = getCountryData(country);
  const currency = countryData.currency;
  const countryName = countryData.name;
  const industry = detectIndustry(nicheEntered);
  const year = new Date().getFullYear();
  const sym = currency.symbol.trim();

  // ── 1. LIVE DATA ──────────────────────────────────────────────────────────
  const [searchData, suggestions] = await Promise.all([fetchSerp(nicheEntered, country), fetchSuggestions(nicheEntered, country)]);

  const seenUrls = new Set<string>();
  const serpResults: any[] = (searchData?.organic_results || [])
    .filter((r: any) => {
      if (!r?.link || r.link.includes('google.com/goto?url=') || seenUrls.has(r.link)) return false;
      seenUrls.add(r.link);
      return true;
    })
    .slice(0, 10);

  const related: string[] = [
    ...(searchData?.related_searches || []).map((x: any) => x?.query || x?.title || ''),
    ...(searchData?.related_questions || searchData?.people_also_ask || []).map((x: any) => x?.question || x?.title || ''),
  ].map((s: any) => String(s).trim().toLowerCase());

  // ── 2. NICHE TYPO CHECK ───────────────────────────────────────────────────
  const corpusDocs = [...serpResults.map((r: any) => `${r.title || ''} ${r.snippet || ''}`), ...suggestions, ...related];
  const fixes = opts.autoCorrectNiche === false ? [] : detectTypoFixes(nicheEntered, corpusDocs);
  const niche = fixes.length ? applyFixes(nicheEntered, fixes) : nicheEntered;
  if (fixes.length) console.warn(`⚠️ [Niche] Interpreted "${nicheEntered}" as "${niche}"`);

  const seeds = Array.from(new Set([...suggestions, ...related].map(s => applyFixes(s, fixes)).filter(s => s && s.length < 90))).slice(0, 30);
  const seedSet = new Set(seeds);
  const serpTitles = serpResults.map((r: any) => safeString(r.title)).filter(Boolean);

  const trend = await fetchTrends(niche, country);
  const trendData = trend.data;
  const trendAvailable = trendData.length >= 3;

  console.log(`✅ [Data] SERP ${serpResults.length} | seeds ${seeds.length} | trend pts ${trendData.length}`);

  // ── 3. KEYWORDS ───────────────────────────────────────────────────────────
  const [kwA, kwB, kwC] = await runJobs<any>([
    () => callAI('KW-A', buildKeywordPrompt(niche, country, 'A', { seeds, serpTitles, exclude: [] }, year), niche, country),
    () => callAI('KW-B', buildKeywordPrompt(niche, country, 'B', { seeds, serpTitles, exclude: [] }, year), niche, country),
    () => callAI('KW-C', buildKeywordPrompt(niche, country, 'C', { seeds, serpTitles, exclude: [] }, year), niche, country),
  ]);

  let candidates = [...normalizeKeywords(kwA?.keywords, seedSet, fixes, year), ...normalizeKeywords(kwB?.keywords, seedSet, fixes, year), ...normalizeKeywords(kwC?.keywords, seedSet, fixes, year)];

  // Real search suggestions the AI did not produce (natural queries by definition)
  const have = new Set(candidates.map(k => k.keyword));
  seeds
    .filter(s => !have.has(s) && s.split(' ').length >= 2 && s.split(' ').length <= 8)
    .slice(0, 10)
    .forEach(s => candidates.push({ keyword: s, volume: null, cpc: null, kd: null, intent: 'Informational', potential: 'To be validated', cluster: CLUSTER_NAMES[0], source: 'suggest', demand: 30 }));

  candidates = dedupeKeywords(candidates);

  // Real metrics (DataForSEO) if connected and coverage is good; otherwise shaped estimates
  const realMap = await loadRealMetrics(candidates.map(k => k.keyword), country);
  const coverage = candidates.length ? realMap.size / candidates.length : 0;
  let keywords: KeywordType[];
  let metricsSource: 'dataforseo' | 'estimated' = 'estimated';
  if (coverage >= 0.6 && realMap.size >= MIN_KEYWORDS_FOR_REAL) {
    metricsSource = 'dataforseo';
    keywords = candidates
      .filter(k => realMap.has(k.keyword) && (realMap.get(k.keyword)!.volume ?? 0) > 0)
      .map(k => {
        const r = realMap.get(k.keyword)!;
        const kd = r.kd !== null ? Math.round(r.kd) : null;
        return { ...k, volume: Math.round(r.volume as number), cpc: r.cpc, kd, intent: r.intent ? normalizeIntent(r.intent) : k.intent, potential: potentialOf(kd), source: 'dataforseo' as const };
      });
  } else {
    keywords = shapeEstimates(candidates, country);
  }

  keywords.sort((a, b) => opportunityScore(b) - opportunityScore(a));
  keywords = keywords.slice(0, TARGET_KEYWORDS);
  const suggestCount = keywords.filter(k => k.source === 'suggest').length;

  // ── 4. ROADMAP PICKS (no cannibalization) ─────────────────────────────────
  const pool = [...keywords];
  const picksRaw: Array<{ k: KeywordType; also: string[] }> = [];
  for (const k of pool) {
    const t = tokens(k.keyword);
    const group = picksRaw.find(p => jaccard(tokens(p.k.keyword), t) >= 0.5);
    if (group) {
      if (group.also.length < 3) group.also.push(k.keyword);
      continue;
    }
    if (picksRaw.length < 12) picksRaw.push({ k, also: [] });
  }
  if (picksRaw.length > 1) {
    let maxI = 0;
    picksRaw.forEach((p, i) => {
      if ((p.k.volume || 0) > (picksRaw[maxI].k.volume || 0)) maxI = i;
    });
    const [pillar] = picksRaw.splice(maxI, 1);
    picksRaw.unshift(pillar);
  }
  const picks = picksRaw;

  // ── 5. AI PHASE 2 ─────────────────────────────────────────────────────────
  const publishers = getPublishers(country).slice(0, 5);
  const regsText = `${countryData.regulations.dataPrivacy.law}; ${countryData.regulations.tax.framework}; ${countryData.regulations.compliance.join('; ')}`;
  const trendNote = trendAvailable ? `available (${trendData.length} points${trend.term !== niche ? `, measured on "${trend.term}"` : ''})` : 'UNAVAILABLE';
  const serpForAI = serpResults.slice(0, 8).map((r: any, i: number) => ({ position: i + 1, title: safeString(r.title, 'Untitled'), link: safeString(r.link), snippet: safeString(r.snippet) }));
  const roadmapTitlesHint = picks.map(p => cap(p.k.keyword));

  const [roadmapAI, insightsAI, serpLinkAI, planAI] = await runJobs<any>([
    () => callAI('Roadmap', buildRoadmapPrompt(niche, country, picks, year), niche, country),
    () => callAI('Insights', buildInsightsPrompt(niche, country, keywords, serpTitles, trendNote, regsText), niche, country),
    () => callAI('SERP+Links', buildSerpLinkPrompt(niche, country, serpForAI, publishers.map(p => ({ name: p.name, sector: p.sector }))), niche, country),
    () => callAI('Plan', buildPlanPrompt(niche, country, roadmapTitlesHint), niche, country),
  ]);

  const aiOk = {
    keywords: !!(kwA?.keywords?.length || kwB?.keywords?.length || kwC?.keywords?.length),
    roadmap: !!roadmapAI?.content_roadmap?.length,
    insights: !!insightsAI,
    serpLinks: !!serpLinkAI,
    plan: !!planAI,
  };
  const degraded = Object.values(aiOk).some(v => !v) || keywords.length < 30;

  // ── 6. CURRENCY ───────────────────────────────────────────────────────────
  const usdToLocal = await getUsdToLocalRate(country, currency.rateToUSD);
  keywords = keywords.map(k => ({ ...k, cpc: k.cpc !== null ? Number((Math.round(k.cpc * usdToLocal * 20) / 20).toFixed(2)) : null }));

  // ── 7. COMPUTED ANALYTICS ─────────────────────────────────────────────────
  const clusters = buildClusters(keywords);
  const rankingScore = computeRankingScore(keywords);
  const rankingLabel = rankingScore >= 70 ? 'High' : rankingScore >= 45 ? 'Medium' : 'Low';
  const kdVals = keywords.map(k => k.kd).filter((v): v is number => v !== null);
  const avgKd = kdVals.length ? Math.round(kdVals.reduce((a, b) => a + b, 0) / kdVals.length) : 40;
  const easyShare = Math.round((keywords.filter(k => (k.kd ?? 50) < 30).length / Math.max(1, keywords.length)) * 100);
  const commercialShare = Math.round((keywords.filter(k => k.intent === 'Commercial' || k.intent === 'Transactional').length / Math.max(1, keywords.length)) * 100);
  const topKds = keywords.slice(0, 10).map(k => k.kd).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const medianTopKd = topKds.length ? topKds[Math.floor(topKds.length / 2)] : null;

  // ── 8. TEXT CLEANING + GUARD ──────────────────────────────────────────────
  const corpusText = [
    serpResults.map((r: any) => `${r.title || ''} ${r.snippet || ''}`).join(' '),
    regsText,
    keywords.map(k => `${k.keyword} ${k.volume} ${k.kd} ${k.cpc}`).join(' '),
    clusters.map(c => `${c.total_volume} ${c.avg_kd} ${c.estimated_traffic_potential}`).join(' '),
    String(year),
  ].join(' ');
  const corpusNums = new Set((corpusText.match(/\d[\d,]*\.?\d*/g) || []).map(n => n.replace(/,/g, '').replace(/\.$/, '')));
  let flagged = 0;
  const guard = (s: string): string => {
    if (!s || s.endsWith('†')) return s;
    const claims = s.match(/\d[\d,]*\.?\d*\s?%|(?:US\$|A\$|C\$|S\$|RM|AED|SAR|PKR|AUD|USD|\$|£|€|₹|₺|₨)\s?\d[\d,]*\.?\d*/gi) || [];
    const bad = claims.some(c => {
      const n = ((c.match(/\d[\d,]*\.?\d*/) || [''])[0] || '').replace(/,/g, '').replace(/\.$/, '');
      return n !== '' && !corpusNums.has(n);
    });
    if (bad) {
      flagged++;
      return `${s} †`;
    }
    return s;
  };
  const clean = (s: any): string => {
    let t = safeString(s);
    if (!t || hasBanned(t)) return '';
    t = fixYears(applyFixes(t, fixes), year);
    return guard(t);
  };
  const cleanList = (x: any): string[] => toStrings(x).map(clean).filter(Boolean);

  // Roadmap
  const aiRoad: any[] = Array.isArray(roadmapAI?.content_roadmap) ? roadmapAI.content_roadmap : [];
  const fallbackTitle = (k: KeywordType, i: number): string => {
    const kw = cap(k.keyword);
    return i === 0 ? `${kw}: The Complete ${year} Guide` : /^how /.test(k.keyword) ? `${kw}: Step-by-Step` : `${kw}: What ${countryName} Readers Need to Know`;
  };
  const roadmap = picks.map((p, i) => {
    const a = aiRoad.find((x: any) => Number(x?.week) === i + 1) || aiRoad[i] || {};
    let title = clean(String(a.title || '').replace(/^Week\s*\d+\s*[:\-–]\s*/i, ''));
    if (!title || title.length > 90) title = fallbackTitle(p.k, i);
    const outline = cleanList(a.h2_outline).slice(0, 5);
    return {
      week: i + 1,
      title,
      primary_keyword: p.k.keyword,
      also_target: p.also,
      type: safeString(a.type, i === 0 ? 'Pillar Article' : p.k.intent === 'Commercial' ? 'Comparison' : 'Tutorial Guide'),
      expected_traffic: estTraffic(p.k),
      word_count: Math.round(clamp(Number(a.word_count) || (i === 0 ? 2800 : 1800), 1000, 4000) / 100) * 100,
      priority: i < 4 ? 'P1' : i < 8 ? 'P2' : 'P3',
      outline,
    };
  });
  const trafficEstimate = roadmap.reduce((s, r) => s + (r.expected_traffic || 0), 0);
  const trafficValueMonthly = picks.reduce((s, p) => s + estTraffic(p.k) * (keywords.find(k => k.keyword === p.k.keyword)?.cpc ?? 0), 0);

  // SERP composition
  const serpKinds = serpResults.map((r: any) => classifySerp(r.link || '').kind);
  const listPages = serpResults.filter((r: any) => /(^|\s)(\d{1,3}\+?\s+(best|top|ideas|tools|blogs|ways)|best|top \d+|list of)/i.test(r.title || '')).length;

  // Trend line
  let trendLine = '';
  let trendDirection = 'Unknown';
  if (trendAvailable) {
    const n = Math.min(3, Math.floor(trendData.length / 2));
    const first = trendData.slice(0, n).reduce((a, b) => a + b, 0) / n;
    const last = trendData.slice(-n).reduce((a, b) => a + b, 0) / n;
    const change = first > 0 ? ((last - first) / first) * 100 : 0;
    trendDirection = change > 10 ? 'Rising' : change < -10 ? 'Declining' : 'Stable';
    const sparkChars = '▁▂▃▄▅▆▇█';
    const mx = Math.max(...trendData);
    const mn = Math.min(...trendData);
    const spark = trendData.map(v => sparkChars[Math.floor(((v - mn) / (mx - mn || 1)) * 7)]).join('');
    trendLine = `12-month search interest${trend.term !== niche ? ` (measured on "${trend.term}")` : ''}: ${spark}  ${trendDirection}${first > 0 ? ` (${change >= 0 ? '+' : ''}${Math.round(change)}%)` : ''}`;
  } else {
    trendLine = 'Search-trend data: unavailable for this topic in this market.';
  }

  // Insights (AI with data-driven fallback)
  const ins: any = insightsAI || {};
  const normAct = (x: any) => ({
    action: clean(x?.action),
    why: clean(x?.why),
    impact: ['High', 'Medium', 'Low'].includes(x?.impact) ? x.impact : 'Medium',
    effort: ['High', 'Medium', 'Low'].includes(x?.effort) ? x.effort : 'Medium',
  });
  let findings: Array<{ finding: string; so_what: string }> = (Array.isArray(ins.key_findings) ? ins.key_findings : []).map((x: any) => ({ finding: clean(x?.finding), so_what: clean(x?.so_what) })).filter((x: any) => x.finding);
  const topCluster = clusters[0];
  const easiest = keywords.filter(k => (k.kd ?? 99) < 30).sort((a, b) => (b.volume || 0) - (a.volume || 0))[0];
  if (findings.length < 3) {
    findings = [
      topCluster ? { finding: `"${topCluster.cluster_name}" is the largest opportunity: ${topCluster.keyword_count} keywords, est. ${topCluster.estimated_traffic_potential.toLocaleString()} visits/month potential.`, so_what: 'Start content here.' } : null,
      easiest ? { finding: `"${easiest.keyword}" combines KD ${easiest.kd} with est. volume ${easiest.volume?.toLocaleString()}.`, so_what: 'Best first page to publish.' } : null,
      serpResults.length ? { finding: `${listPages} of the top ${serpResults.length} results are list-style articles; ${serpKinds.filter(k => k === 'community').length} are forum threads.`, so_what: 'A practical, structured guide can stand out.' } : null,
      { finding: `${keywords.filter(k => k.intent === 'Transactional' || k.intent === 'Commercial').length} of ${keywords.length} keywords show commercial or transactional intent.`, so_what: 'These pages can convert, not only attract.' },
      { finding: trendAvailable ? `Search interest is ${trendDirection.toLowerCase()} over 12 months.` : 'Trend data was unavailable for this topic.', so_what: trendAvailable ? 'Plan content timing accordingly.' : 'Validate demand in Search Console after launch.' },
    ].filter(Boolean) as Array<{ finding: string; so_what: string }>;
  }
  let actions = (Array.isArray(ins.top_actions) ? ins.top_actions : []).map(normAct).filter((a: any) => a.action);
  if (actions.length < 3) {
    actions = picks.slice(0, 5).map((p, i) => ({
      action: `Publish "${roadmap[i].title}" targeting "${p.k.keyword}".`,
      why: `Est. volume ${p.k.volume?.toLocaleString() ?? 'n/a'}, KD ${p.k.kd ?? 'n/a'}.`,
      impact: i < 2 ? 'High' : 'Medium',
      effort: (p.k.kd ?? 40) < 30 ? 'Low' : 'Medium',
    }));
  }
  const trendAssessment = clean(ins.trend_assessment) || (trendAvailable ? `Search interest appears ${trendDirection.toLowerCase()} over the last 12 months.` : 'No trend data; validate demand in Search Console after indexing.');
  const localNotes = cleanList(ins.local_notes);

  // SERP analysis
  const aiSerp: any[] = Array.isArray(serpLinkAI?.serp_analysis) ? serpLinkAI.serp_analysis : [];
  const serp = serpResults.slice(0, 8).map((r: any, i: number) => {
    const h = classifySerp(r.link || '');
    const a = aiSerp.find((x: any) => Number(x?.position) === i + 1) || {};
    return {
      position: i + 1,
      title: safeString(r.title, 'Untitled'),
      link: r.link || '#',
      snippet: safeString(r.snippet),
      kind: h.kind,
      strengths: clean(a.strengths) || h.strengths,
      weaknesses: clean(a.weaknesses) || h.weaknesses,
      gap: clean(a.gap) || h.gap,
    };
  });

  // Link targets
  const liveTargets = serpResults
    .map((r: any) => {
      let host = '';
      try {
        host = new URL(r.link).hostname.replace(/^www\./, '');
      } catch {
        /* ignore */
      }
      return { host, title: safeString(r.title), link: r.link };
    })
    .filter((t: any) => t.host && !SKIP_LINK_HOSTS.test(t.host))
    .filter((t: any, i: number, arr: any[]) => arr.findIndex(x => x.host === t.host) === i)
    .slice(0, 5);
  const aiPitches: any[] = Array.isArray(serpLinkAI?.link_pitches) ? serpLinkAI.link_pitches : [];
  const regional = publishers.map(p => {
    const m = aiPitches.find((x: any) => String(x?.site || '').toLowerCase().includes(p.name.toLowerCase().split(/[\s.]/)[0]));
    return { site: p.name, type: p.sector, pitch: clean(m?.pitch) || p.whatWorks };
  });
  let guestPosts = cleanList(serpLinkAI?.guest_posts).slice(0, 5);
  if (guestPosts.length < 3) guestPosts = roadmap.slice(0, 3).map(r => r.title);

  // Plan & risks
  const plan = planAI?.plan_30_60_90 || {};
  const planFor = (a: any, fb: string[]): string[] => {
    const l = cleanList(a).slice(0, 3);
    return l.length ? l : fb;
  };
  const planDays = {
    d30: planFor(plan.days_30, [`Publish "${roadmap[0]?.title}" (pillar).`, `Publish "${roadmap[1]?.title}".`, 'Connect Google Search Console and submit the sitemap.']),
    d60: planFor(plan.days_60, [`Publish pages ${roadmap[2] ? '3' : ''}-6 from the roadmap.`, 'Link every new page to the pillar and to each other.', 'Start outreach to the sites in the link-targets section.']),
    d90: planFor(plan.days_90, ['Publish pages 7-12 from the roadmap.', 'Review Search Console: refresh pages ranking on positions 5-20.', 'Review and repeat outreach for pages with traction.']),
  };
  const risksAI = (Array.isArray(planAI?.risks) ? planAI.risks : [])
    .map((r: any) => ({ risk: clean(r?.risk), mitigation: clean(r?.mitigation), impact: ['High', 'Medium', 'Low'].includes(r?.impact) ? r.impact : 'Medium' }))
    .filter((r: any) => r.risk);
  const risks = risksAI.length
    ? risksAI.slice(0, 3)
    : [
        { risk: 'Established sites already hold the top positions for the broad terms.', mitigation: 'Target the lower-difficulty keywords first and build topical depth.', impact: 'High' },
        { risk: 'AI answers reduce clicks on simple informational queries.', mitigation: 'Add tools, templates or data that need a visit to the page.', impact: 'Medium' },
        { risk: 'Estimated metrics may differ from real search demand.', mitigation: 'Validate with Search Console data after indexing and adjust priorities.', impact: 'Medium' },
      ];

  // Traffic value scenarios
  const scenarios = ([['Conservative', 0.5], ['Base', 1], ['Optimistic', 1.5]] as Array<[string, number]>).map(([name, f]) => ({
    name,
    visits: Math.round(trafficEstimate * f),
    value: trafficValueMonthly * f,
  }));
  const money = (v: number): string => `${sym}${Math.round(v).toLocaleString()}`;

  // Volume/CPC formatters
  const real = metricsSource === 'dataforseo';
  const fmtVol = (n: number | null): string => (n === null ? 'TBD' : real ? n.toLocaleString() : n >= 1000 ? `~${(Math.round(n / 100) / 10).toString().replace(/\.0$/, '')}K` : `~${n}`);
  const fmtCpc = (n: number | null): string => (n === null ? 'TBD' : `${sym}${n.toFixed(2)}`);

  // Limitations
  const lang = LOCAL_LANGUAGE[country.toLowerCase()];
  const limitations: string[] = [
    real
      ? 'Keyword volume, CPC and difficulty come from a licensed keyword-data provider (Google Ads based); difficulty is the provider\'s own score.'
      : 'Keyword volume, CPC and difficulty are modeled estimates (rounded, scaled to market size); validate with a licensed provider export and Google Search Console.',
    trendAvailable ? 'Trend data is a normalized interest index, not absolute demand.' : 'Search-trend data was unavailable for this topic in this market.',
    'Third-party authority metrics (DA, backlinks, word count) are not included.',
    'Traffic figures use a modeled click-through assumption by difficulty and are not a forecast.',
  ];
  if (lang) limitations.push(`Keywords are in English. Search demand in ${lang} is not covered and may be larger in ${countryName}.`);
  if (fixes.length) limitations.push(`The niche as entered ("${nicheEntered}") was interpreted as "${niche}" based on live search results. Re-run with the exact wording if this is wrong.`);
  if (suggestCount > 0) limitations.push(`${suggestCount} keywords were matched to live search suggestions or related queries (marked 🔎).`);
  if (keywords.length < TARGET_KEYWORDS) limitations.push(`Only ${keywords.length} distinct, natural keywords were found; the list is not padded with generic variations.`);
  if (!serpResults.length) limitations.push('Live SERP data was unavailable; the SERP analysis is omitted.');
  if (flagged > 0) limitations.push(`${flagged} AI-written statement${flagged === 1 ? '' : 's'} contain figures not found in the data and are marked †.`);

  // ═════════════════════════════════════════════════════════════════════════
  // MARKDOWN
  // ═════════════════════════════════════════════════════════════════════════
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const reference = `MKT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const LINE = '━'.repeat(68);
  const md: string[] = [];
  let n = 0;
  const partOk: Record<string, boolean> = { insights: aiOk.insights, roadmap: aiOk.roadmap, serp: aiOk.serpLinks, plan: aiOk.plan };
  const sec = (title: string, part?: string) => {
    md.push(`\n${++n}. ${title}\n${LINE}\n`);
    if (part && !partOk[part]) md.push('⚠️ AI analysis unavailable for this section — data-driven fallback shown.\n');
  };
  const bar = (label: string, value: number, invert = false): string => {
    const pct = clamp(value);
    const filled = Math.round((pct / 100) * 20);
    const good = invert ? 100 - pct : pct;
    return `${good >= 70 ? '🟢' : good >= 40 ? '🟡' : '🔴'} ${label.padEnd(28)} ${'█'.repeat(filled)}${'░'.repeat(20 - filled)} ${Math.round(value)}/100`;
  };

  md.push(`${LINE}
MusePRO
Real-Time Market Research | Intelligence Division
${LINE}

                    SEO RESEARCH REPORT

Prepared For:      ${clientName}
Topic:             ${niche}${fixes.length ? `   (entered as "${nicheEntered}")` : ''}
Target Market:     ${countryName}
Date:              ${today}
Reference:         ${reference}
Classification:    CONFIDENTIAL
Report Status:     ${degraded ? 'PARTIAL — some analysis unavailable (marked ⚠️)' : 'COMPLETE'}
Keyword Metrics:   ${real ? 'Licensed provider data' : 'Modeled estimates (rounded)'}
${LINE}

📊 OPPORTUNITY DASHBOARD (computed from keyword data)
${LINE}

${bar('Ranking Opportunity', rankingScore)}
${bar('Easy-Win Keyword Share', easyShare)}
${bar('Keyword Ease (100 - avg KD)', 100 - avgKd)}
${bar('Commercial/Transactional Mix', commercialShare)}

Verdict:           ${rankingLabel.toUpperCase()} OPPORTUNITY
Time to results:   ${effortFor(medianTopKd)} for top-opportunity keywords
Modeled potential: ~${trafficEstimate.toLocaleString()} organic visits/month once the 12 roadmap pages rank
${LINE}`);

  sec('EXECUTIVE SUMMARY', 'insights');
  md.push('KEY FINDINGS');
  findings.slice(0, 5).forEach((f, i) => md.push(`  ${i + 1}. ${f.finding}${f.so_what ? ` → ${f.so_what}` : ''}`));
  md.push('\nTOP ACTIONS (in order)');
  actions.slice(0, 5).forEach((a: any, i: number) => md.push(`  ${i + 1}. ${a.action}${a.why ? ` — ${a.why}` : ''}\n     Impact: ${a.impact} | Effort: ${a.effort}`));

  sec('TREND & SEASONALITY', 'insights');
  md.push(trendLine);
  md.push(`\n${trendAssessment}`);
  md.push('\nSeasonality (country database):');
  countryData.calendar.forEach((c: any) => {
    const icon = c.contentPriority === 'MAXIMUM' || c.contentPriority === 'HIGH' ? '🟢' : c.contentPriority === 'MEDIUM' ? '🟡' : '🔴';
    md.push(`  ${icon} ${c.period}: ${c.event} (${c.contentPriority})`);
  });

  sec('KEYWORD CLUSTERS');
  md.push(`| # | Cluster | Intent | Avg KD | Keywords | Volume${real ? '' : ' (est.)'} | Pages | Est. Traffic | Priority |
|---|---------|--------|--------|----------|--------|-------|--------------|----------|`);
  clusters.forEach((c, i) =>
    md.push(`| ${i + 1} | ${cell(c.cluster_name)} | ${c.intent} | ${kdLabel(c.avg_kd)} (${c.avg_kd}) | ${c.keyword_count} | ${fmtVol(c.total_volume)} | ${c.target_pages} | ${fmtVol(c.estimated_traffic_potential)}/mo | ${c.priority} |`)
  );

  sec(`KEYWORD OPPORTUNITIES (TOP ${keywords.length}, ranked by opportunity score)`);
  md.push(`| # | Keyword | Volume${real ? '' : ' (est.)'} | KD | CPC (${sym}) | Intent | Potential | Cluster |
|---|---------|--------|----|-----|--------|-----------|---------|`);
  keywords.forEach((k, i) =>
    md.push(`| ${i + 1} | ${cell(k.keyword)}${k.source === 'suggest' ? ' 🔎' : ''} | ${fmtVol(k.volume)} | ${k.kd ?? 'TBD'} | ${fmtCpc(k.cpc)} | ${k.intent} | ${potentialIcon(k.kd)} | ${cell(k.cluster)} |`)
  );
  md.push(`\nLegend: 🔎 matched to a live search suggestion. ${real ? 'Metrics: licensed provider data.' : 'Volumes are modeled estimates rounded to 2 significant figures (~); KD and CPC are modeled.'}`);

  sec("SERP LANDSCAPE — WHO YOU'RE COMPETING WITH", 'serp');
  if (serp.length) {
    serp.forEach(s => {
      md.push(`#${s.position} ${s.title}`);
      md.push(`    URL: ${s.link}`);
      md.push(`    Strength: ${s.strengths}`);
      md.push(`    Weakness: ${s.weaknesses}`);
      md.push(`    Gap: ${s.gap}\n`);
    });
  } else {
    md.push('SERP data unavailable: live search results could not be retrieved for this topic.');
  }

  sec('CONTENT ROADMAP — 12 WEEKS', 'roadmap');
  md.push(`| Week | Priority | Title | Target Keyword | Also Target | Type | Words | Est. Traffic |
|------|----------|-------|----------------|-------------|------|-------|--------------|`);
  roadmap.forEach(c => {
    const icon = c.priority === 'P1' ? '🔴 P1' : c.priority === 'P2' ? '🟡 P2' : '🟢 P3';
    md.push(`| W${c.week} | ${icon} | ${cell(c.title)} | ${cell(c.primary_keyword)} | ${cell(c.also_target.join('; ') || '—')} | ${cell(c.type)} | ${c.word_count} | ${fmtVol(c.expected_traffic)}/mo |`);
  });
  const outlines = roadmap.filter(r => r.outline.length >= 3);
  if (outlines.length) {
    md.push('\nPage outlines (H2 headings):');
    outlines.forEach(r => md.push(`  W${r.week} ${r.title}\n     ${r.outline.map((h: string, i: number) => `${i + 1}) ${h}`).join('  ')}`));
  }

  sec('LINK OPPORTUNITIES', 'serp');
  if (liveTargets.length) {
    md.push('Sites already covering this topic (from live results) — candidates for mentions, resource links or guest contributions:');
    liveTargets.forEach((t: any, i: number) => md.push(`  ${i + 1}. ${t.host} — "${t.title}"\n     ${t.link}`));
  }
  md.push(`\nRegional publishers (database — check topical fit before pitching):`);
  regional.forEach((s, i) => md.push(`  ${i + 1}. ${s.site} (${s.type})\n     Pitch: ${s.pitch}`));
  md.push('\nGuest-post topics:');
  guestPosts.forEach((t, i) => md.push(`  ${i + 1}. ${t}`));

  sec('30 / 60 / 90 DAY PLAN', 'plan');
  md.push('Days 1-30');
  planDays.d30.forEach((t, i) => md.push(`  ${i + 1}. ${t}`));
  md.push('Days 31-60');
  planDays.d60.forEach((t, i) => md.push(`  ${i + 1}. ${t}`));
  md.push('Days 61-90');
  planDays.d90.forEach((t, i) => md.push(`  ${i + 1}. ${t}`));

  sec('RISKS', 'plan');
  md.push(`| # | Risk | Impact | Mitigation |
|---|------|--------|------------|`);
  risks.forEach((r: any, i: number) => md.push(`| ${i + 1} | ${cell(r.risk)} | ${r.impact} | ${cell(r.mitigation)} |`));

  sec('LOCAL MARKET NOTES', 'insights');
  md.push(`Regulatory facts (country database):
  • Data privacy: ${countryData.regulations.dataPrivacy.law} (${countryData.regulations.dataPrivacy.authority})
  • Tax: ${countryData.regulations.tax.framework}
  • Business registration: ${countryData.regulations.businessRegistration.authority}
${countryData.regulations.compliance.map((c: string) => `  • Compliance: ${c}`).join('\n')}`);
  if (localNotes.length) {
    md.push('\nMarket notes (AI-assisted; verify before relying on them):');
    localNotes.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
  }

  sec('TRAFFIC VALUE (MODELED)');
  md.push(`Traffic value = estimated monthly visits x CPC for the 12 roadmap pages: what the same traffic would cost through paid search. It is a modeled indicator, not revenue or a forecast.\n`);
  md.push(`| Scenario | Organic Visits/mo | Paid-Equivalent Value/mo |
|----------|-------------------|--------------------------|`);
  scenarios.forEach(s => md.push(`| ${s.name} | ${fmtVol(s.visits)} | ${money(s.value)} |`));
  md.push('\nScenarios scale the base estimate by 0.5x / 1x / 1.5x.');

  sec('DATA LIMITATIONS & ASSUMPTIONS');
  limitations.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));

  md.push(`\nEVIDENCE & SOURCES (Live SERP Data)\n${LINE}\n`);
  if (serpResults.length) {
    md.push(`| # | Title | URL | Snippet |
|---|-------|-----|---------|`);
    serpResults.forEach((r: any, i: number) => md.push(`| ${i + 1} | ${cell(safeString(r.title))} | ${cell(safeString(r.link))} | ${cell(safeString(r.snippet, 'N/A'))} |`));
  } else {
    md.push('No live SERP data available.');
  }

  md.push(`\nMETHODOLOGY\n${LINE}\n`);
  md.push(`Research conducted on ${today}:
• Live search results via ScraperAPI / SerpAPI / Serper, plus live suggestions and related queries where available
• Keyword metrics: ${real ? 'licensed provider data' : 'modeled estimates (relative demand ranked, scaled to market size, rounded)'}
• Search trend via Google Trends where available
• Exchange rate: 1 USD = ${usdToLocal.toFixed(4)} ${currency.code}
• Country database (${countryName}) for regulations and seasonality
• Analysis by MusePRO Senior Research Division
† = figure written by the analysis layer that is not present in the retrieved data; treat as unverified.`);

  md.push(`
${LINE}
DISCLAIMER
${LINE}
This report is for informational purposes only and does not constitute legal, tax, or financial advice.
Estimated values are indicators, not verified metrics. Please consult qualified professionals before making business decisions.
${LINE}
Generated by MusePRO Senior Research Division.
${LINE}
`);

  const markdown = md.join('\n');

  // ── RESULT ────────────────────────────────────────────────────────────────
  const matrix = actions.map((a: any, i: number) => ({ task: a.action, impact: a.impact, effort: a.effort, priority: i < 2 ? 'P1' : i < 4 ? 'P2' : 'P3' }));
  const analysis: any = {
    keywords,
    keyword_clusters: clusters,
    content_roadmap: roadmap,
    key_insights: findings.map(f => f.finding),
    key_findings: findings,
    immediate_actions: actions.map((a: any) => a.action),
    top_actions: actions,
    trend_summary: trendAvailable ? `${trendDirection} search interest.` : 'Trend data unavailable.',
    trend_assessment: trendAssessment,
    ranking_opportunity_score: rankingScore,
    ranking_opportunity_label: rankingLabel,
    quick_wins: actions.filter((a: any) => a.effort !== 'High'),
    long_term_plays: actions.filter((a: any) => a.effort === 'High'),
    action_priority_matrix: matrix,
    risk_assessment: risks,
    plan_30_60_90: planDays,
    local_market_notes: localNotes,
    link_targets: { live_serp: liveTargets, regional: regional },
    guest_posts: guestPosts,
    financial_scenarios: scenarios,
    data_limitations: limitations,
    // kept for backward compatibility; sections removed from the report
    onpage_checklist: [],
    growth_accelerators: [],
    related_resources: [],
    client_value_proposition: [],
    final_ceo_summary: [],
    swot_analysis: [],
    financial_projection: [],
  };

  const trafficForecast6m = Array.from({ length: 6 }, (_, m) => ({
    month: `M${m + 1}`,
    traffic: Math.round(roadmap.slice(0, (m + 1) * 2).reduce((s, r) => s + (r.expected_traffic || 0), 0) * 0.5),
  }));

  const result = {
    niche,
    nicheEntered,
    country,
    type: 'seo',
    data: analysis,
    keywords,
    keyword_clusters: clusters,
    serp_landscape: serp,
    markdown,
    trend_summary: analysis.trend_summary,
    chart_data: {
      trend_12m: trendAvailable ? trendData.map((v: number, i: number) => ({ month: `M${i + 1}`, value: v })) : [],
      traffic_forecast_6m: trafficForecast6m,
      market_share: [],
    },
    traffic_estimate: trafficEstimate,
    metadata: {
      version: VERSION,
      countryName,
      industry,
      currency: currency.code,
      usdToLocalRate: usdToLocal,
      nicheCorrections: fixes,
      keywordMetricsSource: metricsSource,
      publishersCount: getPublishers(country).length,
      backlinkSourcesCount: getBacklinkSources(country, industry).length,
      rankingScore,
      rankingLabel,
      keywordsCount: keywords.length,
      clustersCount: clusters.length,
      roadmapCount: roadmap.length,
      serpCount: serpResults.length,
      trendAvailable,
      trendTerm: trend.term,
      liveSuggestionMatches: suggestCount,
      flaggedClaims: flagged,
      aiParts: aiOk,
      degraded,
    },
  };

  cacheService.set(cacheKey, result, degraded ? CACHE_TTL_DEGRADED : CACHE_TTL_OK);
  return result;
}
