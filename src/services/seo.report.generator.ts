Seo.report.generator
 · TS
// seo.report.generator.ts - v7.0 - DATA-GROUNDED, NO EMPTY SECTIONS
// ═══════════════════════════════════════════════════════════════════════════
// v7.0 CHANGES (over v6.4):
//   BUGS FIXED
//   (1) CPC was converted to local currency TWICE for fallback keywords -> fixed
//       (all CPC kept in USD until ONE final conversion, rate fetched once).
//   (2) mapWithConcurrency never actually limited concurrency -> removed;
//       exchange rate is now fetched once instead of 50 API calls.
//   (3) SWOT objects rendered as "type: Strengths | points: ..." -> proper format.
//   (4) Markdown tables broke on "|" or newlines in SERP snippets -> escaped.
//   (5) Part 1A/1B returned overlapping keywords -> different focus + dedupe.
//   (6) extractJSON closed brackets in wrong order on truncation -> stack-based
//       repair + salvage of partial arrays.
//   (7) Degraded (fallback) reports were cached 24h -> now short TTL.
//   (8) Fallback keywords used Math.random -> deterministic + flagged.
//   QUALITY / "BEST RESULT"
//   (9)  Keywords de-duplicated, validated, scored & sorted by opportunity.
//   (10) Clusters, traffic estimates, ranking score, dashboard bars and
//        financial scenarios are COMPUTED from data, not invented by AI.
//   (11) Live SERP titles/snippets + real search suggestions/PAA feed the AI.
//   (12) Per-result SERP strengths/weaknesses/gaps (AI + domain heuristics).
//   (13) Niche-specific link pitches & guest posts (AI, with fallback).
//   (14) Quick wins / long-term plays now actually generated.
//   (15) Honest labelling: modeled metrics flagged; trend "unavailable" shown
//        instead of a fake flat sparkline; data validation section added.
//   (16) Independent AI calls run in parallel (2 phases) -> much faster.
//   (17) Optional 3rd param clientName (backward compatible).
// ═══════════════════════════════════════════════════════════════════════════
 
import { cacheService } from './cache';
import { getGoogleTrends } from './trends';
import { getSearchResults, getKeywordSuggestions } from './serpapi';
import { getSerperResults } from './serper';
import { getScraperAPISearch } from './scraperapi';
import { convertCurrency } from './exchange';
import { runGroqWithRetry } from './groq';
 
import {
  getCountryData,
  getPublishers,
  getBacklinkSources,
  getCompetitors,
  getIndustryBenchmarks,
  detectIndustry,
  type CountryData,
} from './countries';
 
// ═══════════════════════════════════════════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════════════════════════════════════════
 
const VERSION = 'v7.0';
const AI_PARALLEL = true; // set false if your Groq plan rate-limits parallel calls
const CACHE_TTL_OK = 86400; // 24h
const CACHE_TTL_DEGRADED = 900; // 15 min when fallbacks were used
const TARGET_KEYWORDS = 50;
 
const CLUSTER_NAMES = [
  'Foundations & Education',
  'Tools & Comparisons',
  'Commercial & Local',
  'Advanced & Technical',
  'Audience-Specific',
];
 
const INTENTS = ['Informational', 'Commercial', 'Transactional', 'Navigational'];
 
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
  source: 'ai' | 'suggest' | 'fallback';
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
 
interface SwotGroup {
  type: string;
  points: string[];
}
 
// ═══════════════════════════════════════════════════════════════════════════
// GENERIC HELPERS
// ═══════════════════════════════════════════════════════════════════════════
 
const safeNumber = (val: any, fallback: number | null = null): number | null => {
  const num = Number(val);
  if (val === null || val === undefined || val === '' || isNaN(num) || num === 0) return fallback;
  return num;
};
 
const safeString = (val: any, fallback: string = 'Data not available'): string => {
  if (!val || val === 'undefined' || val === 'null') return fallback;
  return String(val).replace(/[-.]mock$/i, '').trim() || fallback;
};
 
const clampScore = (val: number, max: number = 100): number => {
  if (isNaN(val)) return 0;
  if (val < 0) return 0;
  if (val > max) return max;
  return Math.round(val);
};
 
const cap = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
 
// Escape text for use inside a markdown table cell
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
const between = (seed: string, lo: number, hi: number): number => lo + hashUnit(seed) * (hi - lo);
 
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
 
const formatComplexObject = (item: any): string => {
  if (typeof item === 'string' && item.trim() !== '') return item;
  if (typeof item === 'object' && item !== null) {
    if (item.metric && item.value) return `${item.metric}: ${item.value}`;
    if (item.type && item.points) {
      const pts = Array.isArray(item.points) ? item.points.join('; ') : String(item.points);
      return `${cap(String(item.type))}: ${pts}`;
    }
    if (item.risk_factor) {
      const impact = item.impact_level || item.impact || 'Medium';
      const mitigation = item.mitigation_strategy || item.mitigation || 'To be defined.';
      return `Risk Factor: ${safeString(item.risk_factor)} | Impact: ${impact} | Mitigation: ${mitigation}`;
    }
    if (item.category && Array.isArray(item.points)) return `${item.category}: ${item.points.join(', ')}`;
    if (item.task && item.impact && item.effort) {
      return `Task: ${item.task} | Impact: ${item.impact} | Effort: ${item.effort} | Priority: ${item.priority || 'Normal'}`;
    }
    const entries = Object.entries(item).map(([key, val]) => {
      if (Array.isArray(val)) return `${key}: ${val.join(', ')}`;
      if (typeof val === 'object') return `${key}: ${JSON.stringify(val)}`;
      return `${key}: ${safeString(val)}`;
    });
    return entries.join(' | ');
  }
  return 'Data not available';
};
 
const ensureStringArray = (arr: any): string[] => {
  if (!Array.isArray(arr)) return [];
  return arr.map((item: any) => formatComplexObject(item)).filter(s => s !== 'Data not available');
};
 
// "Task: X | Impact: High" -> { task: 'X', impact: 'High' }
const parsePipeString = (s: string): Record<string, string> => {
  const out: Record<string, string> = {};
  s.split(/\s\|\s/).forEach(part => {
    const idx = part.indexOf(':');
    if (idx > 0) {
      const key = part.slice(0, idx).trim().toLowerCase().replace(/\s+/g, '_');
      out[key] = part.slice(idx + 1).trim();
    }
  });
  return out;
};
 
const normalizeMatrix = (arr: any): Array<{ task: string; impact: string; effort: string; priority: string }> => {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x: any) => {
      const o = typeof x === 'string' ? parsePipeString(x) : x || {};
      return {
        task: safeString(o.task, ''),
        impact: safeString(o.impact, 'Medium'),
        effort: safeString(o.effort, 'Medium'),
        priority: safeString(o.priority, 'P2'),
      };
    })
    .filter(r => r.task);
};
 
const normalizeRisks = (arr: any): Array<{ risk: string; impact: string; mitigation: string }> => {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x: any) => {
      const o = typeof x === 'string' ? parsePipeString(x) : x || {};
      return {
        risk: safeString(o.risk_factor || o.risk, ''),
        impact: safeString(o.impact_level || o.impact, 'Medium'),
        mitigation: safeString(o.mitigation_strategy || o.mitigation, 'To be defined.'),
      };
    })
    .filter(r => r.risk);
};
 
const normalizeSwot = (arr: any): SwotGroup[] => {
  const groups: Record<string, string[]> = { Strengths: [], Weaknesses: [], Opportunities: [], Threats: [] };
  const keyOf = (t: string): string | null => {
    const l = t.toLowerCase();
    if (l.startsWith('strength')) return 'Strengths';
    if (l.startsWith('weakness')) return 'Weaknesses';
    if (l.startsWith('opportunit')) return 'Opportunities';
    if (l.startsWith('threat')) return 'Threats';
    return null;
  };
  if (Array.isArray(arr)) {
    arr.forEach((x: any) => {
      let type = '';
      let pts: string[] = [];
      if (typeof x === 'string') {
        const idx = x.indexOf(':');
        if (idx > 0) {
          type = x.slice(0, idx);
          pts = [x.slice(idx + 1).trim()];
        }
      } else if (x && x.type) {
        type = String(x.type);
        pts = Array.isArray(x.points) ? x.points.map(String) : x.points ? [String(x.points)] : [];
      }
      const k = keyOf(type);
      if (k) groups[k].push(...pts.filter(Boolean));
    });
  }
  return Object.entries(groups).map(([type, points]) => ({ type, points }));
};
 
// ═══════════════════════════════════════════════════════════════════════════
// ROBUST extractJSON (with stack-based truncation repair)
// ═══════════════════════════════════════════════════════════════════════════
 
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
  const light = (s: string): string =>
    s.replace(/,\s*([}\]])/g, '$1').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '');
 
  const end = text.lastIndexOf('}');
  if (end > 0) {
    const body = text.slice(0, end + 1);
    let r = tryParse(body);
    if (r.ok) return r.v;
    r = tryParse(light(body));
    if (r.ok) return r.v;
  }
 
  // Truncated response: repair, then progressively drop the last element
  console.warn('⚠️ [extractJSON] Repairing truncated/invalid JSON. Length:', raw.length);
  let attempt = light(text);
  for (let i = 0; i < 400; i++) {
    const r = tryParse(repairJSON(attempt));
    if (r.ok) return r.v;
    const idx = attempt.lastIndexOf(',');
    if (idx <= 0) break;
    attempt = attempt.slice(0, idx);
  }
  console.error('❌ [extractJSON] ALL attempts failed. First 300:', raw.substring(0, 300));
  throw new Error('AI response is not valid JSON');
};
 
// ═══════════════════════════════════════════════════════════════════════════
// VISUAL HELPERS
// ═══════════════════════════════════════════════════════════════════════════
 
function barChart(label: string, value: number, max: number = 100, width: number = 20): string {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  const filled = Math.round((pct / 100) * width);
  const empty = width - filled;
  const color = pct >= 70 ? '🟢' : pct >= 40 ? '🟡' : '🔴';
  return `${color} ${label.padEnd(28)} ${'█'.repeat(filled)}${'░'.repeat(empty)} ${value}/${max}`;
}
 
function sparkline(data: number[]): string {
  const chars = '▁▂▃▄▅▆▇█';
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  return data.map(v => chars[Math.floor(((v - min) / range) * 7)]).join('');
}
 
function difficultyLabel(kd: number | null): string {
  if (kd === null) return '⚪ TBD';
  if (kd < 20) return '🟢 Easy';
  if (kd < 40) return '🟡 Moderate';
  if (kd < 60) return '🟠 Hard';
  return '🔴 Very Hard';
}
 
function estimatedEffort(kd: number | null): string {
  if (kd === null) return 'TBD';
  if (kd < 20) return '2-4 weeks';
  if (kd < 40) return '1-3 months';
  if (kd < 60) return '3-6 months';
  return '6-12 months';
}
 
const potentialOf = (kd: number | null): string =>
  kd === null ? 'To be validated' : kd < 30 ? 'Easy Win' : kd < 60 ? 'Moderate' : 'Long Game';
 
const potentialIcon = (kd: number | null): string =>
  kd === null ? '⚪ TBD' : kd < 30 ? '🟢 Easy Win' : kd < 60 ? '🟡 Moderate' : '🔴 Long Game';
 
// Share of searches a new page can realistically capture, by difficulty (modeled)
const ctrByKd = (kd: number | null): number =>
  kd === null ? 0.08 : kd < 20 ? 0.25 : kd < 30 ? 0.18 : kd < 40 ? 0.12 : kd < 60 ? 0.07 : 0.04;
 
const estTraffic = (k: KeywordType): number => Math.round((k.volume || 0) * ctrByKd(k.kd));
 
const opportunityScore = (k: KeywordType): number =>
  (k.volume || 0) * (1 - (k.kd ?? 50) / 100) * (1 + Math.min(k.cpc || 0, 15) / 30);
 
// ═══════════════════════════════════════════════════════════════════════════
// KEYWORD NORMALIZATION / FALLBACKS
// ═══════════════════════════════════════════════════════════════════════════
 
const normalizeIntent = (v: any): string => {
  const s = String(v || '').toLowerCase();
  if (s.startsWith('trans')) return 'Transactional';
  if (s.startsWith('comm')) return 'Commercial';
  if (s.startsWith('nav')) return 'Navigational';
  return 'Informational';
};
 
const clusterForIntent = (intent: string): string =>
  intent === 'Informational'
    ? CLUSTER_NAMES[0]
    : intent === 'Commercial'
    ? CLUSTER_NAMES[1]
    : CLUSTER_NAMES[2];
 
function normalizeKeywords(list: any, seedSet: Set<string>): KeywordType[] {
  if (!Array.isArray(list)) return [];
  const out: KeywordType[] = [];
  for (const k of list) {
    const kw = typeof k?.keyword === 'string' ? k.keyword.trim().toLowerCase().replace(/\s+/g, ' ') : '';
    if (kw.length < 3 || kw.length > 100) continue;
    const intent = normalizeIntent(k.intent);
    const kd = safeNumber(k.kd, null);
    const volume = safeNumber(k.volume, null);
    const cpc = safeNumber(k.cpc, null);
    const cluster = CLUSTER_NAMES.includes(String(k.cluster)) ? String(k.cluster) : clusterForIntent(intent);
    out.push({
      keyword: kw,
      volume: volume !== null ? Math.max(10, Math.round(volume)) : null,
      cpc: cpc !== null ? Math.max(0.1, Number(cpc.toFixed(2))) : null,
      kd: kd !== null ? clampScore(kd) : null,
      intent,
      potential: potentialOf(kd !== null ? clampScore(kd) : null),
      cluster,
      source: seedSet.has(kw) ? 'suggest' : 'ai',
    });
  }
  return out;
}
 
function generateFallbackKeywords(niche: string, country: string, need: number, existing: Set<string>): KeywordType[] {
  const cd = getCountryData(country);
  const n = niche.toLowerCase();
  const c = cd.name.toLowerCase();
  const y = new Date().getFullYear();
 
  type T = { kw: string; intent: string; vol: [number, number]; cpc: [number, number]; kd: [number, number] };
  const T = (kw: string, intent: string, vol: [number, number], cpc: [number, number], kd: [number, number]): T => ({ kw, intent, vol, cpc, kd });
 
  const templates: T[] = [
    T(`what is ${n}`, 'Informational', [900, 4000], [0.8, 3], [20, 38]),
    T(`how to learn ${n}`, 'Informational', [500, 2000], [1, 4], [18, 35]),
    T(`${n} for beginners`, 'Informational', [600, 2400], [1, 4.5], [22, 38]),
    T(`${n} tutorial`, 'Informational', [400, 1500], [1, 4], [20, 36]),
    T(`${n} guide`, 'Informational', [300, 1200], [1, 4], [18, 34]),
    T(`how does ${n} work`, 'Informational', [250, 1000], [0.8, 3], [15, 30]),
    T(`${n} best practices`, 'Informational', [200, 900], [1.5, 5], [20, 36]),
    T(`${n} step by step`, 'Informational', [150, 700], [1, 4], [14, 28]),
    T(`${n} examples`, 'Informational', [250, 1000], [0.8, 3.5], [16, 32]),
    T(`${n} tips`, 'Informational', [150, 600], [0.8, 3], [12, 26]),
    T(`${n} checklist`, 'Informational', [80, 400], [1, 4], [10, 24]),
    T(`${n} mistakes to avoid`, 'Informational', [80, 350], [1, 4], [10, 24]),
    T(`${n} for developers`, 'Informational', [150, 700], [2, 7], [22, 40]),
    T(`${n} for students`, 'Informational', [100, 500], [1, 4], [14, 28]),
    T(`${n} for small business`, 'Commercial', [100, 500], [3, 10], [18, 34]),
    T(`${n} for startups`, 'Commercial', [100, 500], [3, 10], [18, 34]),
    T(`${n} for founders`, 'Commercial', [80, 400], [4, 11], [16, 32]),
    T(`${n} roadmap`, 'Informational', [200, 800], [1, 4], [18, 32]),
    T(`${n} trends ${y}`, 'Informational', [150, 600], [1, 5], [18, 34]),
    T(`${n} resources`, 'Informational', [100, 450], [1, 4], [14, 28]),
    T(`${n} case study`, 'Informational', [80, 350], [2, 6], [16, 32]),
    T(`${n} faq`, 'Informational', [60, 250], [0.8, 3], [10, 22]),
    T(`${n} free`, 'Informational', [200, 900], [0.8, 3], [20, 38]),
    T(`${n} online`, 'Informational', [200, 900], [1.5, 5], [22, 40]),
    T(`${n} books`, 'Informational', [100, 450], [1, 4], [14, 28]),
    T(`is ${n} worth it`, 'Informational', [100, 450], [1, 4], [12, 26]),
    T(`best ${n} tools`, 'Commercial', [300, 1400], [3, 12], [25, 45]),
    T(`best ${n} course`, 'Commercial', [200, 900], [4, 14], [28, 46]),
    T(`${n} alternatives`, 'Commercial', [150, 700], [3, 12], [24, 42]),
    T(`${n} software comparison`, 'Commercial', [100, 450], [4, 14], [26, 44]),
    T(`${n} course`, 'Transactional', [500, 1800], [4, 14], [30, 46]),
    T(`${n} certification`, 'Transactional', [150, 600], [5, 16], [20, 38]),
    T(`${n} pricing`, 'Transactional', [80, 350], [4, 15], [18, 34]),
    T(`${n} cost`, 'Transactional', [80, 350], [3, 12], [16, 32]),
    T(`${n} ${c}`, 'Commercial', [150, 700], [3, 10], [14, 30]),
    T(`learn ${n} ${c}`, 'Commercial', [100, 400], [4, 11], [12, 26]),
    T(`${n} course ${c}`, 'Transactional', [80, 350], [5, 14], [12, 26]),
    T(`${n} training ${c}`, 'Transactional', [80, 300], [5, 15], [12, 26]),
    T(`${n} workshop ${c}`, 'Transactional', [60, 250], [5, 15], [10, 24]),
    T(`${n} services ${c}`, 'Transactional', [60, 250], [6, 18], [14, 30]),
    T(`${n} consultant ${c}`, 'Transactional', [50, 200], [6, 20], [14, 30]),
    T(`${n} companies ${c}`, 'Commercial', [60, 250], [4, 14], [14, 30]),
    T(`${n} jobs ${c}`, 'Commercial', [100, 450], [2, 8], [16, 32]),
    T(`${n} events ${c}`, 'Informational', [50, 200], [1.5, 5], [8, 20]),
    T(`${n} community ${c}`, 'Navigational', [40, 160], [1.5, 5], [8, 18]),
    T(`${n} in ${c} guide`, 'Informational', [60, 240], [1.5, 5], [10, 24]),
    T(`${n} ${c} for beginners`, 'Informational', [60, 240], [1.5, 5], [10, 24]),
    T(`${n} glossary`, 'Informational', [50, 200], [0.8, 3], [8, 20]),
    T(`${n} youtube`, 'Informational', [100, 450], [0.5, 2.5], [14, 28]),
    T(`${n} vs traditional methods`, 'Informational', [80, 350], [1.5, 5], [14, 28]),
  ];
 
  const out: KeywordType[] = [];
  for (const t of templates) {
    if (out.length >= need) break;
    const kw = t.kw.replace(/\s+/g, ' ').trim();
    if (existing.has(kw)) continue;
    existing.add(kw);
    const kd = Math.round(between(kw + 'kd', t.kd[0], t.kd[1]));
    out.push({
      keyword: kw,
      volume: Math.round(between(kw + 'vol', t.vol[0], t.vol[1])),
      cpc: Number(between(kw + 'cpc', t.cpc[0], t.cpc[1]).toFixed(2)), // USD
      kd,
      intent: t.intent,
      potential: potentialOf(kd),
      cluster: clusterForIntent(t.intent),
      source: 'fallback',
    });
  }
  return out;
}
 
// ═══════════════════════════════════════════════════════════════════════════
// COMPUTED ANALYTICS (no AI needed)
// ═══════════════════════════════════════════════════════════════════════════
 
function buildClusters(keywords: KeywordType[]): ClusterType[] {
  const groups = new Map<string, KeywordType[]>();
  keywords.forEach(k => {
    const arr = groups.get(k.cluster) || [];
    arr.push(k);
    groups.set(k.cluster, arr);
  });
 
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
  const volScore = Math.min(100, (Math.log10(totalVol + 1) / 5) * 100); // 100k+ monthly = 100
  return clampScore(easyShare * 100 * 0.45 + (100 - avgKd) * 0.35 + volScore * 0.2);
}
 
function classifySerp(url: string): { strengths: string; weaknesses: string; gap: string } {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    /* ignore */
  }
  if (/reddit\.|quora\.|stackoverflow\.|stackexchange\.|forum/.test(host))
    return {
      strengths: 'Authentic user discussions, active community, strong freshness signals.',
      weaknesses: 'Unstructured, inconsistent answer quality, no editorial control.',
      gap: 'A structured, expert-reviewed guide that answers the same questions cleanly.',
    };
  if (/youtube\.|vimeo\./.test(host))
    return {
      strengths: 'Video SERP real estate and strong engagement signals.',
      weaknesses: 'Hard to skim, no searchable text depth, weak for step-by-step reference.',
      gap: 'Text + code/templates companion content that complements video.',
    };
  if (/coursera\.|udemy\.|edx\.|skillshare\.|linkedin\.com|codecademy\.|datacamp\.|pluralsight\.|udacity\./.test(host))
    return {
      strengths: 'Strong brand trust, structured curriculum, clear outcome-oriented positioning.',
      weaknesses: 'Often paywalled/gated, generic global focus, limited indexable depth.',
      gap: 'Free, open-access, localized content with practical examples.',
    };
  if (/medium\.|substack\.|dev\.to|hashnode\./.test(host))
    return {
      strengths: 'Established publishing platform with built-in distribution.',
      weaknesses: 'Variable quality, no topical authority for the author, paywall on some posts.',
      gap: 'A dedicated topical hub with consistent depth and internal linking.',
    };
  if (/github\./.test(host))
    return {
      strengths: 'Developer trust and practical, hands-on content.',
      weaknesses: 'Not beginner-friendly, minimal narrative explanation.',
      gap: 'Plain-language walkthroughs built on top of reusable code.',
    };
  if (/wikipedia\./.test(host) || /\.gov(\.|$)|\.edu(\.|$)/.test(host))
    return {
      strengths: 'Very high authority and trust.',
      weaknesses: 'Dry and generic; rarely actionable or commercial.',
      gap: 'Actionable, practitioner-led content with local context.',
    };
  return {
    strengths: 'Currently ranking for this query; established topical relevance.',
    weaknesses: 'Depth, freshness and local relevance should be validated via audit.',
    gap: 'Opportunity to publish a deeper, more current and localized resource.',
  };
}
 
// ═══════════════════════════════════════════════════════════════════════════
// PROMPTS
// ═══════════════════════════════════════════════════════════════════════════
 
const JSON_RULES = `Return ONLY valid JSON. NO markdown. NO code blocks. NO commentary. Start with { and end with }.`;
 
const buildKeywordPrompt = (
  niche: string,
  country: string,
  batch: 'A' | 'B',
  ctx: { seeds: string[]; serpTitles: string[]; exclude: string[] }
): string => {
  const cd = getCountryData(country);
  const industry = detectIndustry(niche);
  const focus =
    batch === 'A'
      ? `FOCUS: informational & educational demand — how-to, what-is, tutorials, comparisons, best practices, tool-specific queries, beginner/non-technical angles, problem-aware long-tail. At least 4 keywords must include a ${cd.name} local modifier.`
      : `FOCUS: commercial, transactional & local demand — courses, training, workshops, certification, pricing, services, consultants, agencies, subsidies/funding schemes, communities, role/audience-specific queries (founders, product managers, SMEs). At least 10 keywords must include a ${cd.name} local modifier (city names, local programs, local currency, "near me" style).`;
 
  return `You are a senior SEO strategist. ${JSON_RULES}
 
Niche: "${niche}" | Target market: ${cd.name} | Industry: ${industry.toUpperCase()}
 
Generate EXACTLY 25 UNIQUE keywords for this niche.
${focus}
 
Real search suggestions observed for this niche (use the relevant ones verbatim): ${ctx.seeds.slice(0, 20).join(' ; ') || 'none'}
Live top-ranking page titles (for topical context): ${ctx.serpTitles.slice(0, 8).join(' ; ') || 'none'}
Do NOT repeat any of these already-used keywords: ${ctx.exclude.slice(0, 40).join(' ; ') || 'none'}
 
Rules:
- Keywords must be real queries people type, lowercase, 2-8 words.
- "volume" = realistic monthly searches in ${cd.name} (integers; broad head terms 1500-6000, long-tail 50-900; avoid repeated round numbers).
- "kd" = 5-75, higher for broad/high-volume/commercial terms, lower for long-tail/local.
- "cpc" is in USD (informational 0.3-4, commercial 2-12, transactional 4-20).
- "intent" is one of: Informational, Commercial, Transactional, Navigational.
- "cluster" must be exactly one of: ${CLUSTER_NAMES.map(c => `"${c}"`).join(', ')}.
 
Return this JSON shape:
{"keywords":[{"keyword":"<query>","volume":<int>,"cpc":<usd number>,"kd":<int>,"intent":"<intent>","cluster":"<cluster>"}]}`;
};
 
const buildRoadmapPrompt = (niche: string, country: string, picks: KeywordType[]): string => {
  const cd = getCountryData(country);
  const industry = detectIndustry(niche);
  const list = picks
    .map((k, i) => `${i + 1}. "${k.keyword}" (intent: ${k.intent}, volume: ${k.volume ?? 'n/a'}, KD: ${k.kd ?? 'n/a'})`)
    .join('\n');
 
  return `You are a senior SEO strategist. ${JSON_RULES}
 
Niche: "${niche}" | Target market: ${cd.name} | Industry: ${industry.toUpperCase()}
 
Create a 12-week content roadmap. Week N targets keyword N below (same order):
${list}
 
Rules:
- Each "title" is specific, compelling, <= 70 characters, uses the keyword naturally, has NO "Week N:" prefix, and has a ${cd.name}/regional angle where it fits.
- "type" is one of: Pillar Article, Tutorial Guide, Product Comparison, Technical Guide, Analysis, Beginner Guide, Case Strategy, Local Resource Guide, Role-Specific Guide, Industry Insight, Checklist, Whitepaper.
- "word_count" is an integer 1200-3500 (pillar/whitepaper longest).
 
Return this JSON shape:
{"content_roadmap":[{"week":1,"title":"<title>","type":"<type>","word_count":<int>}]}
Return exactly 12 items.`;
};
 
const buildInsightsPrompt = (
  niche: string,
  country: string,
  topKeywords: KeywordType[],
  serpTitles: string[],
  trendNote: string
): string => {
  const cd = getCountryData(country);
  const industry = detectIndustry(niche);
  return `You are a senior SEO strategist. ${JSON_RULES}
 
Niche: "${niche}" | Target market: ${cd.name} | Industry: ${industry.toUpperCase()}
Top opportunity keywords: ${topKeywords.slice(0, 10).map(k => `${k.keyword} (vol ${k.volume ?? '?'}, KD ${k.kd ?? '?'})`).join(' ; ')}
Live SERP top results: ${serpTitles.slice(0, 8).join(' ; ') || 'unavailable'}
Trend data status: ${trendNote}
 
Be SPECIFIC to "${niche}" in ${cd.name}. No generic SEO advice. Do not invent statistics. If trend data is unavailable, say so and base the assessment on SERP structure only.
 
Return this JSON shape:
{
  "key_insights": ["<3 insights, each one sentence, referencing real SERP/keyword evidence>"],
  "immediate_actions": ["<3 concrete actions doable in 7 days>"],
  "trend_summary": "<one sentence>",
  "trend_assessment": "<2-3 sentences>",
  "quick_wins": [{"action":"<specific>","estimated_impact":"<High|Medium|Low>","effort":"<High|Medium|Low>","timeline":"<e.g. 30 days>"}],
  "long_term_plays": [{"action":"<specific>","estimated_impact":"<High|Medium|Low>","effort":"<High|Medium|Low>","timeline":"<e.g. 6-12 months>"}]
}
Give exactly 3 quick_wins and 3 long_term_plays.`;
};
 
const buildStrategyPrompt = (niche: string, country: string): string => {
  const cd = getCountryData(country);
  const industry = detectIndustry(niche);
  const regs = cd.regulations;
  return `You are a senior SEO strategist. ${JSON_RULES}
 
Niche: "${niche}" | Target market: ${cd.name} | Industry: ${industry.toUpperCase()}
Known local facts: data privacy law = ${regs.dataPrivacy.law}; tax framework = ${regs.tax.framework}; compliance = ${regs.compliance[0] || 'standard business compliance'}.
 
Everything must be specific to "${niche}" in ${cd.name}. Do not output generic filler. Do not fabricate URLs, statistics or case studies.
 
Return this JSON shape (counts are required):
{
  "onpage_checklist": ["<15 actionable items, include schema types relevant to this niche (Article, HowTo, Course, FAQ...), Core Web Vitals, internal linking, E-E-A-T>"],
  "growth_accelerators": ["<5 niche-specific growth ideas>"],
  "related_resources": ["<5 real, well-known resources relevant to this niche (name only, no URLs)>"],
  "local_market_context": ["<3 items: regulatory/market facts relevant to ${cd.name}>"],
  "local_business_base": ["<4 types of local businesses/audiences that would buy or link>"],
  "actionable_plan": ["Phase 1 (Month 1): ...","Phase 2 (Months 2-3): ...","Phase 3 (Months 4-6): ..."],
  "client_value_proposition": ["<3 outcome-focused statements>"],
  "swot_analysis": [
    {"type":"Strengths","points":["<p1>","<p2>"]},
    {"type":"Weaknesses","points":["<p1>","<p2>"]},
    {"type":"Opportunities","points":["<p1>","<p2>"]},
    {"type":"Threats","points":["<p1>","<p2>"]}
  ],
  "action_priority_matrix": [{"task":"<task>","impact":"High|Medium|Low","effort":"High|Medium|Low","priority":"P1|P2|P3"}],
  "risk_assessment": [{"risk_factor":"<risk>","impact_level":"High|Medium|Low","mitigation_strategy":"<mitigation>"}],
  "final_ceo_summary": ["<3 executive-level sentences>"]
}
Give 5 action_priority_matrix items and 3 risk_assessment items.`;
};
 
const buildSerpLinkPrompt = (
  niche: string,
  country: string,
  serp: Array<{ position: number; title: string; link: string; snippet: string }>,
  publishers: Array<{ name: string; sector: string }>
): string => {
  const cd = getCountryData(country);
  return `You are a senior SEO strategist. ${JSON_RULES}
 
Niche: "${niche}" | Target market: ${cd.name}
 
PART A — analyse these live SERP results (use ONLY the title/URL/snippet given; do not invent metrics):
${serp.map(s => `#${s.position} ${s.title} | ${s.link} | ${s.snippet.slice(0, 160)}`).join('\n') || 'none'}
 
PART B — write a tailored guest-post pitch for each publisher, and 5 guest-post titles:
${publishers.map(p => `- ${p.name} (${p.sector})`).join('\n') || 'none'}
 
Return this JSON shape:
{
  "serp_analysis": [{"position":1,"strengths":"<1 sentence>","weaknesses":"<1 sentence>","gap":"<1 sentence: what a new ${cd.name}-focused page could do better>"}],
  "link_pitches": [{"site":"<exact publisher name from list>","pitch":"<1-2 sentence angle specific to ${niche} and that publisher's audience>"}],
  "guest_posts": ["<5 specific, non-generic titles>"]
}`;
};
 
// ═══════════════════════════════════════════════════════════════════════════
// FALLBACKS FOR STRATEGY / ROADMAP
// ═══════════════════════════════════════════════════════════════════════════
 
function generateFallbackStrategy(niche: string, country: string, industry: string): any {
  const cd = getCountryData(country);
  return {
    onpage_checklist: [
      'Include the primary keyword in the H1, URL slug and first 100 words.',
      'Write meta titles under 60 characters and meta descriptions under 155 characters with a clear CTA.',
      'Implement Organization and Article schema on all editorial content.',
      'Add HowTo / FAQ schema to tutorial and Q&A sections.',
      'Add Course schema to any training or workshop pages.',
      'Optimize H2/H3 headings with semantic long-tail variants.',
      'Add descriptive alt text to every diagram and screenshot.',
      'Link every cluster article to its pillar page and back (contextual internal links).',
      'Keep mobile load time under 2 seconds.',
      'Optimize Core Web Vitals (LCP, CLS, INP).',
      'Add an author bio with verifiable credentials (E-E-A-T).',
      'Place a TL;DR / key takeaways box at the top of long articles.',
      'Add a table of contents with jump links.',
      'Compress images to WebP and add canonical tags.',
      'Submit XML sitemap and monitor indexing in Google Search Console.',
    ],
    growth_accelerators: [
      `Build an interactive ${niche} calculator or template pack as a link magnet.`,
      'Launch a weekly newsletter capturing high-intent subscribers.',
      'Create a short video series demonstrating real examples.',
      `Partner with local ${cd.name} communities, meetups and accelerators.`,
      'Publish original data or a mini-survey that others will cite.',
    ],
    related_resources: [
      'Google Search Central documentation',
      'Schema.org structured data reference',
      'web.dev Core Web Vitals guide',
      `Local ${cd.name} SEO and developer communities`,
      `Industry reports for ${industry}`,
    ],
    local_market_context: [
      `Data privacy: ${cd.regulations.dataPrivacy.law}`,
      `Tax framework: ${cd.regulations.tax.framework}`,
      `Compliance: ${cd.regulations.compliance[0] || 'Standard business compliance'}`,
    ],
    local_business_base: [
      `Local publishers and media in ${cd.name}`,
      `Regional ${industry} businesses`,
      'Government digital and skills initiatives',
      `Startup ecosystem in ${cd.name}`,
    ],
    actionable_plan: [
      'Phase 1 (Month 1): Technical foundation, schema, and 2-4 pillar articles.',
      'Phase 2 (Months 2-3): Weekly cluster content and digital PR / link building.',
      'Phase 3 (Months 4-6): Optimize using Search Console data and capture rich snippets.',
    ],
    client_value_proposition: [
      `Localized ${cd.name} market intelligence for ${niche}.`,
      `Data-driven ${industry} content strategy.`,
      'Actionable 12-week roadmap with prioritized quick wins.',
    ],
    swot_analysis: [
      { type: 'Strengths', points: [`Local ${cd.name} market focus`, 'Ability to publish structured, up-to-date content quickly'] },
      { type: 'Weaknesses', points: ['New domain authority must be built', 'Competing with large global platforms'] },
      { type: 'Opportunities', points: [`Growing ${industry} demand in ${cd.name}`, 'Long-tail and local queries with low difficulty'] },
      { type: 'Threats', points: ['Search algorithm and AI-overview changes', 'Global brands localizing their content'] },
    ],
    action_priority_matrix: [
      { task: 'Technical SEO audit and schema implementation', impact: 'High', effort: 'Low', priority: 'P1' },
      { task: 'Publish pillar content', impact: 'High', effort: 'Medium', priority: 'P1' },
      { task: 'Digital PR and backlink outreach', impact: 'High', effort: 'High', priority: 'P2' },
      { task: 'Downloadable templates / lead magnets', impact: 'Medium', effort: 'Low', priority: 'P2' },
      { task: 'Video content series', impact: 'Medium', effort: 'High', priority: 'P3' },
    ],
    risk_assessment: [
      { risk_factor: 'Algorithm updates favoring large domains', impact_level: 'High', mitigation_strategy: 'Build unique local perspective, author entities and trusted backlinks.' },
      { risk_factor: 'Zero-click / AI overview answers', impact_level: 'Medium', mitigation_strategy: 'Offer templates, tools and interactive assets that require a site visit.' },
      { risk_factor: 'Content becoming outdated', impact_level: 'Medium', mitigation_strategy: 'Schedule quarterly content refreshes.' },
    ],
    final_ceo_summary: [
      `There is a clear, early opportunity for ${niche} content in the ${cd.name} market.`,
      'The 12-week roadmap provides a prioritized, actionable path.',
      'Focus on local context, depth and quality to outrank generic global content.',
    ],
  };
}
 
function fallbackTitle(kw: KeywordType, countryName: string, i: number, year: number): string {
  const k = kw.keyword;
  if (i === 0) return `${cap(k)}: The Complete ${year} Guide`;
  if (/^how to /.test(k)) return `${cap(k)}: A Step-by-Step Guide`;
  if (/^what is /.test(k)) return `${cap(k)}? A Plain-English Explainer`;
  if (kw.intent === 'Transactional') return `${cap(k)}: Options, Costs and How to Choose`;
  if (kw.intent === 'Commercial') return `${cap(k)}: Honest Comparison for ${countryName}`;
  return `${cap(k)}: Practical Guide for ${countryName}`;
}
 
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
    const arr: any[] = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.suggestions)
      ? raw.suggestions
      : Array.isArray(raw?.keywords)
      ? raw.keywords
      : [];
    return arr
      .map((x: any) => (typeof x === 'string' ? x : x?.keyword || x?.query || x?.suggestion || x?.value || ''))
      .map((s: any) => String(s).trim().toLowerCase())
      .filter(Boolean);
  } catch {
    return [];
  }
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
    /* use fallback */
  }
  return fallback;
}
 
// ═══════════════════════════════════════════════════════════════════════════
// MAIN GENERATOR
// ═══════════════════════════════════════════════════════════════════════════
 
export async function generateSEOReport(niche: string, country: string, clientName: string = '[Client Name]') {
  niche = (niche || '').trim();
  const cacheKey = `seo_v7_${niche.toLowerCase()}_${country.toLowerCase()}_${clientName}`;
  const cached = cacheService.get(cacheKey);
  if (cached) return cached;
 
  console.log(`🔍 [SEO ${VERSION}] Generating for "${niche}" in ${country}...`);
 
  const countryData: CountryData = getCountryData(country);
  const currency = countryData.currency;
  const countryName = countryData.name;
  const industry = detectIndustry(niche);
  const industryBenchmark = getIndustryBenchmarks(country, industry);
  const year = new Date().getFullYear();
  const sym = currency.symbol.trim();
 
  // ── 1. LIVE DATA (parallel) ───────────────────────────────────────────────
  const [trendRaw, searchData, suggestions] = await Promise.all([
    getGoogleTrends(niche, country).catch(() => []),
    fetchSerp(niche, country),
    fetchSuggestions(niche, country),
  ]);
 
  const trendData: number[] = (Array.isArray(trendRaw) ? trendRaw : []).map((v: any) => Number(v)).filter(v => isFinite(v));
  const trendAvailable = trendData.length >= 3;
 
  const seenUrls = new Set<string>();
  const serpResults: any[] = (searchData?.organic_results || [])
    .filter((r: any) => {
      if (!r?.link || r.link.includes('google.com/goto?url=') || seenUrls.has(r.link)) return false;
      seenUrls.add(r.link);
      return true;
    })
    .slice(0, 10);
 
  const related: string[] = [
    ...((searchData?.related_searches || []).map((x: any) => x?.query || x?.title || '')),
    ...((searchData?.related_questions || searchData?.people_also_ask || []).map((x: any) => x?.question || x?.title || '')),
  ].map((s: any) => String(s).trim().toLowerCase());
 
  const seeds = Array.from(new Set([...suggestions, ...related].filter(s => s && s.length < 100))).slice(0, 30);
  const seedSet = new Set(seeds);
  const serpTitles = serpResults.map((r: any) => safeString(r.title, '')).filter(Boolean);
 
  console.log(`✅ [SERP] ${serpResults.length} results | seeds: ${seeds.length} | trend pts: ${trendData.length}`);
 
  // ── 2. AI PHASE 1: keywords A/B + strategy (independent) ─────────────────
  const [kwA, kwB, strategyAI] = await runJobs<any>([
    () => callAI('KW-A', buildKeywordPrompt(niche, country, 'A', { seeds, serpTitles, exclude: [] }), niche, country),
    () => callAI('KW-B', buildKeywordPrompt(niche, country, 'B', { seeds, serpTitles, exclude: [] }), niche, country),
    () => callAI('Strategy', buildStrategyPrompt(niche, country), niche, country),
  ]);
 
  // ── 3. KEYWORDS: normalize, de-dupe, top-up, score, sort ─────────────────
  const seen = new Set<string>();
  let keywords: KeywordType[] = [];
  for (const k of [...normalizeKeywords(kwA?.keywords, seedSet), ...normalizeKeywords(kwB?.keywords, seedSet)]) {
    if (seen.has(k.keyword)) continue;
    seen.add(k.keyword);
    keywords.push(k);
  }
 
  if (keywords.length < TARGET_KEYWORDS) {
    console.warn(`⚠️ [Keywords] Only ${keywords.length}/${TARGET_KEYWORDS} from AI — topping up with fallback.`);
    keywords.push(...generateFallbackKeywords(niche, country, TARGET_KEYWORDS - keywords.length, seen));
  }
 
  // Fill missing metrics deterministically so nothing shows blank
  keywords = keywords.map(k => ({
    ...k,
    volume: k.volume ?? Math.round(between(k.keyword + 'v', 80, 600)),
    kd: k.kd ?? Math.round(between(k.keyword + 'k', 15, 40)),
    cpc: k.cpc ?? Number(between(k.keyword + 'c', 1.5, 6).toFixed(2)),
  }));
  keywords = keywords.map(k => ({ ...k, potential: potentialOf(k.kd) }));
 
  keywords.sort((a, b) => opportunityScore(b) - opportunityScore(a));
  keywords = keywords.slice(0, TARGET_KEYWORDS);
 
  const fallbackCount = keywords.filter(k => k.source === 'fallback').length;
  const suggestCount = keywords.filter(k => k.source === 'suggest').length;
 
  // Roadmap picks (before currency conversion; USD is irrelevant for traffic)
  const picks = keywords.slice(0, 12);
  if (picks.length > 1) {
    // Week 1 = highest-volume pillar topic
    let maxI = 0;
    picks.forEach((k, i) => {
      if ((k.volume || 0) > (picks[maxI].volume || 0)) maxI = i;
    });
    const [pillar] = picks.splice(maxI, 1);
    picks.unshift(pillar);
  }
 
  // ── 4. AI PHASE 2: roadmap, insights, SERP+links (parallel) ──────────────
  const publishers = getPublishers(country).slice(0, 5);
  const trendNote = trendAvailable
    ? `available (${trendData.length} points)`
    : 'UNAVAILABLE for this phrase/region';
 
  const serpForAI = serpResults.slice(0, 8).map((r: any, i: number) => ({
    position: i + 1,
    title: safeString(r.title, 'Untitled'),
    link: safeString(r.link, ''),
    snippet: safeString(r.snippet, ''),
  }));
 
  const [roadmapAI, insightsAI, serpLinkAI] = await runJobs<any>([
    () => callAI('Roadmap', buildRoadmapPrompt(niche, country, picks), niche, country),
    () => callAI('Insights', buildInsightsPrompt(niche, country, keywords, serpTitles, trendNote), niche, country),
    () =>
      callAI(
        'SERP+Links',
        buildSerpLinkPrompt(niche, country, serpForAI, publishers.map(p => ({ name: p.name, sector: p.sector }))),
        niche,
        country
      ),
  ]);
 
  const aiOk = {
    keywordsA: !!kwA?.keywords?.length,
    keywordsB: !!kwB?.keywords?.length,
    strategy: !!strategyAI,
    roadmap: !!roadmapAI?.content_roadmap?.length,
    insights: !!insightsAI,
    serpLinks: !!serpLinkAI,
  };
  const degraded = Object.values(aiOk).some(v => !v) || fallbackCount > 10;
 
  // ── 5. STRATEGY (AI merged over fallback) ─────────────────────────────────
  const fb = generateFallbackStrategy(niche, country, industry);
  const strategy: any = { ...fb, ...(strategyAI || {}) };
  for (const key of Object.keys(fb)) {
    if (!Array.isArray(strategy[key]) || strategy[key].length === 0) strategy[key] = fb[key];
  }
 
  // ── 6. CURRENCY (one rate lookup) ─────────────────────────────────────────
  const usdToLocal = await getUsdToLocalRate(country, currency.rateToUSD);
  keywords = keywords.map(k => ({ ...k, cpc: k.cpc !== null ? Number((k.cpc * usdToLocal).toFixed(2)) : null }));
 
  // ── 7. COMPUTED ANALYTICS ─────────────────────────────────────────────────
  const clusters = buildClusters(keywords);
  const rankingScore = computeRankingScore(keywords);
  const rankingLabel = rankingScore >= 70 ? 'High' : rankingScore >= 45 ? 'Medium' : 'Low';
 
  const kdVals = keywords.map(k => k.kd).filter((v): v is number => v !== null);
  const avgKd = kdVals.length ? Math.round(kdVals.reduce((a, b) => a + b, 0) / kdVals.length) : 40;
  const easyShare = Math.round((keywords.filter(k => (k.kd ?? 50) < 30).length / Math.max(1, keywords.length)) * 100);
  const commercialShare = Math.round(
    (keywords.filter(k => k.intent === 'Commercial' || k.intent === 'Transactional').length / Math.max(1, keywords.length)) * 100
  );
  const topKds = keywords.slice(0, 10).map(k => k.kd).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const medianTopKd = topKds.length ? topKds[Math.floor(topKds.length / 2)] : null;
 
  // Roadmap: our keyword choice + AI titles/types; traffic computed
  const aiRoad: any[] = Array.isArray(roadmapAI?.content_roadmap) ? roadmapAI.content_roadmap : [];
  const roadmap = picks.map((kw, i) => {
    const a = aiRoad.find((x: any) => Number(x?.week) === i + 1) || aiRoad[i] || {};
    let title = safeString(a.title, '');
    title = title.replace(/^Week\s*\d+\s*[:\-–]\s*/i, '').replace(/^How to How to /i, 'How to ').trim();
    if (!title) title = fallbackTitle(kw, countryName, i, year);
    return {
      week: i + 1,
      title,
      primary_keyword: kw.keyword,
      type: safeString(a.type, i === 0 ? 'Pillar Article' : kw.intent === 'Commercial' ? 'Product Comparison' : 'Tutorial Guide'),
      expected_traffic: estTraffic(kw),
      word_count: clampScore(Number(a.word_count) || (i === 0 ? 2800 : 1800), 5000) || 1800,
      priority: i < 4 ? 'P1' : i < 8 ? 'P2' : 'P3',
    };
  });
 
  const trafficEstimate = roadmap.reduce((s, r) => s + (r.expected_traffic || 0), 0);
 
  // Trend section
  let trendLine = 'Google Trends data for this phrase/region was unavailable — assessment is based on SERP structure.';
  let trendDirection = 'Unknown';
  if (trendAvailable) {
    const n = Math.min(3, Math.floor(trendData.length / 2));
    const first = trendData.slice(0, n).reduce((a, b) => a + b, 0) / n;
    const last = trendData.slice(-n).reduce((a, b) => a + b, 0) / n;
    const change = first > 0 ? ((last - first) / first) * 100 : 0;
    trendDirection = change > 10 ? 'Rising' : change < -10 ? 'Declining' : 'Stable';
    trendLine = `12-Month Search Trend: ${sparkline(trendData)}   (${trendDirection}${first > 0 ? `, ${change >= 0 ? '+' : ''}${Math.round(change)}%` : ''})`;
  }
 
  // Insights
  const ins: any = insightsAI || {};
  const keyInsights = ensureStringArray(ins.key_insights);
  if (keyInsights.length === 0)
    keyInsights.push(
      `${keywords.length} ranked keyword opportunities identified for ${niche} in ${countryName}; ${easyShare}% are low-difficulty (KD < 30).`,
      serpTitles.length ? `The live SERP is led by: ${serpTitles.slice(0, 3).join('; ')}.` : 'Live SERP data was limited for this niche.',
      `Estimated organic potential of ~${trafficEstimate.toLocaleString()} monthly visits once the 12-week roadmap ranks (modeled).`
    );
  const immediateActions = ensureStringArray(ins.immediate_actions);
  if (immediateActions.length === 0)
    immediateActions.push('Run a technical SEO and indexability audit.', 'Publish the Week 1 pillar article.', 'Implement Article/HowTo/Course schema.');
 
  const trendAssessment = safeString(
    ins.trend_assessment,
    trendAvailable ? `Search interest appears ${trendDirection.toLowerCase()} over the last 12 months.` : 'Trend data unavailable; validate demand via Google Search Console after indexing.'
  );
  const trendSummary = safeString(ins.trend_summary, trendAvailable ? `${trendDirection} search interest.` : 'Trend data unavailable.');
 
  const normAction = (arr: any, defImpact: string, defEffort: string, defTime: string, fallbacks: string[]) => {
    const list = (Array.isArray(arr) ? arr : [])
      .map((x: any) => ({
        action: safeString(typeof x === 'string' ? x : x?.action, ''),
        impact: safeString(x?.estimated_impact, defImpact),
        effort: safeString(x?.effort, defEffort),
        timeline: safeString(x?.timeline, defTime),
      }))
      .filter(x => x.action);
    return list.length ? list : fallbacks.map(a => ({ action: a, impact: defImpact, effort: defEffort, timeline: defTime }));
  };
  const quickWins = normAction(ins.quick_wins, 'High', 'Low', '30-90 days', [
    'Fix technical SEO issues (Core Web Vitals, schema markup)',
    'Publish the top 3 low-difficulty (KD < 30) roadmap articles',
    'Add internal links from pillar to cluster pages',
  ]);
  const longTermPlays = normAction(ins.long_term_plays, 'High', 'High', '6-12 months', [
    'Build topical authority through cluster content',
    'Acquire high-authority regional backlinks',
    'Develop interactive tools as link magnets',
  ]);
 
  // SERP with analysis
  const aiSerp: any[] = Array.isArray(serpLinkAI?.serp_analysis) ? serpLinkAI.serp_analysis : [];
  const serp = serpResults.slice(0, 8).map((r: any, i: number) => {
    const h = classifySerp(r.link || '');
    const a = aiSerp.find((x: any) => Number(x?.position) === i + 1) || {};
    return {
      position: i + 1,
      title: safeString(r.title, 'Untitled'),
      link: r.link || '#',
      snippet: safeString(r.snippet, ''),
      da: null,
      words: null,
      backlinks: null,
      traffic: null,
      strengths: safeString(a.strengths, h.strengths),
      weaknesses: safeString(a.weaknesses, h.weaknesses),
      gap: safeString(a.gap, h.gap),
    };
  });
 
  // Link acquisition
  const aiPitches: any[] = Array.isArray(serpLinkAI?.link_pitches) ? serpLinkAI.link_pitches : [];
  const targetSites = publishers.map(p => {
    const match = aiPitches.find((x: any) => String(x?.site || '').toLowerCase().includes(p.name.toLowerCase().split(/[\s.]/)[0]));
    return {
      site: p.name,
      type: p.sector,
      contact: 'Contact via official website',
      pitch: safeString(match?.pitch, p.whatWorks),
    };
  });
  let guestPosts = ensureStringArray(serpLinkAI?.guest_posts).slice(0, 5);
  if (guestPosts.length < 5) {
    guestPosts = [
      `How ${niche} Is Lowering the Barrier to Entry in ${countryName}`,
      `A Practical ${niche} Playbook for ${countryName} Teams`,
      `5 Mistakes to Avoid When Adopting ${niche}`,
      `${niche} in ${countryName}: Trends to Watch in ${year}`,
      `From Idea to Launch: A ${countryName} ${niche} Case Study Framework`,
    ];
  }
 
  // Structured sections
  const swot = normalizeSwot(strategy.swot_analysis);
  swot.forEach(g => {
    if (g.points.length === 0) {
      const f = normalizeSwot(fb.swot_analysis).find(x => x.type === g.type);
      g.points = f ? f.points : [];
    }
  });
  const matrix = normalizeMatrix(strategy.action_priority_matrix);
  const risks = normalizeRisks(strategy.risk_assessment);
 
  const clientValueProp = ensureStringArray(strategy.client_value_proposition);
  const localContext = ensureStringArray(strategy.local_market_context);
  const localBusiness = ensureStringArray(strategy.local_business_base);
  const onpageChecklist = ensureStringArray(strategy.onpage_checklist);
  const growthAccelerators = ensureStringArray(strategy.growth_accelerators);
  const relatedResources = ensureStringArray(strategy.related_resources);
  const actionablePlan = ensureStringArray(strategy.actionable_plan);
  const finalCeoSummary = ensureStringArray(strategy.final_ceo_summary);
 
  // Financial model (computed, clearly illustrative)
  const aovLocal = industryBenchmark.aovUSD * usdToLocal;
  const cacLocal = industryBenchmark.cacUSD * usdToLocal;
  const cvr = industryBenchmark.cvr;
  const money = (v: number) => `${sym}${Math.round(v).toLocaleString()}`;
  const scenarios = ([['Conservative', 0.5], ['Base', 1], ['Optimistic', 1.5]] as Array<[string, number]>).map(([name, f]) => {
    const visits = Math.round(trafficEstimate * f);
    const conv = visits * cvr;
    return { name, visits, conv, revenue: conv * aovLocal, paidEq: conv * cacLocal };
  });
  const financialProjection = [
    `Modeled from ${industry.toUpperCase()} benchmarks for ${countryName} — illustrative, NOT a forecast (no client financial data supplied).`,
    `AOV: ${money(aovLocal)} | CVR: ${(cvr * 100).toFixed(1)}% | CAC: ${money(cacLocal)}`,
    `Primary KPIs: ${industryBenchmark.primaryKPIs.join(', ')}`,
  ];
 
  // Data limitations (dynamic & honest)
  const dataLimitations: string[] = [
    trendAvailable
      ? 'Google Trends data is limited to a normalized 12-month index; absolute demand is not shown.'
      : 'Google Trends data for this phrase in the target region was unavailable at time of reporting.',
    'Keyword volume, KD and CPC are modeled estimates (AI-assisted); validate with a licensed provider export and Google Search Console after indexing.',
    'Third-party SERP authority metrics (DA, word count, backlinks) were withheld — marked TBD.',
    'Traffic figures use a modeled click-through assumption by difficulty and are not guaranteed.',
  ];
  if (fallbackCount > 0) dataLimitations.push(`${fallbackCount} of ${keywords.length} keywords are template-generated fallbacks (marked ◦ in the table) — validate before use.`);
  if (suggestCount > 0) dataLimitations.push(`${suggestCount} keywords were matched to live search suggestions/related queries (marked 🔎).`);
  if (serpResults.length === 0) dataLimitations.push('Live SERP data was unavailable; SERP analysis is omitted.');
 
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const reference = `MKT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const LINE = '━'.repeat(68);
  const competitors = getCompetitors(country, industry);
 
  // ═════════════════════════════════════════════════════════════════════════
  // MARKDOWN
  // ═════════════════════════════════════════════════════════════════════════
  const md: string[] = [];
  const sec = (n: number | string, title: string) => md.push(`\n${n}. ${title}\n${LINE}\n`);
  const secPlain = (title: string) => md.push(`\n${title}\n${LINE}\n`);
 
  md.push(`${LINE}
MusePRO
Real-Time Market Research | Intelligence Division
${LINE}
 
                    SEO RESEARCH REPORT
 
Prepared For:      ${clientName}
Date:              ${today}
Reference:         ${reference}
Classification:    CONFIDENTIAL
 
Target Market:     ${countryName}
Industry:          ${industry.toUpperCase()}
Local Currency:    ${sym}
 
${LINE}
 
🎯 HEADLINE:
"${keyInsights[0]}"
 
${LINE}
 
📊 EXECUTIVE DASHBOARD (computed from keyword data)
${LINE}
 
${barChart('Ranking Opportunity', rankingScore, 100)}
${barChart('Easy-Win Keyword Share', easyShare, 100)}
${barChart('Keyword Ease (100 - avg KD)', 100 - avgKd, 100)}
${barChart('Commercial/Transactional Mix', commercialShare, 100)}
 
Overall Verdict:   ${rankingLabel.toUpperCase()} OPPORTUNITY
Expected Timeline: ${estimatedEffort(medianTopKd)} to see significant rankings on top-opportunity keywords
Modeled Potential: ~${trafficEstimate.toLocaleString()} organic visits/month once the 12-week roadmap ranks
${LINE}`);
 
  sec(1, 'CLIENT VALUE PROPOSITION');
  clientValueProp.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec(2, 'EXECUTIVE BRIEF');
  md.push('💡 KEY INSIGHTS:');
  keyInsights.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
  md.push('\n⚡ PRIORITY ACTIONS (Next 7 Days):');
  immediateActions.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec(3, 'TREND ASSESSMENT');
  md.push(trendLine);
  md.push(`\n${trendAssessment}`);
 
  sec(4, 'KEYWORD CLUSTER STRATEGY');
  md.push(`| # | Cluster | Intent | Avg KD | Keywords | Volume | Pages | Est. Traffic | Priority |
|---|---------|--------|--------|----------|--------|-------|--------------|----------|`);
  clusters.forEach((c, i) =>
    md.push(
      `| ${i + 1} | ${cell(c.cluster_name)} | ${c.intent} | ${difficultyLabel(c.avg_kd)} (${c.avg_kd}) | ${c.keyword_count} | ${c.total_volume.toLocaleString()} | ${c.target_pages} | ${c.estimated_traffic_potential.toLocaleString()}/mo | ${c.priority} |`
    )
  );
 
  sec(5, `KEYWORD OPPORTUNITIES (TOP ${keywords.length}, ranked by opportunity score)`);
  md.push(`| # | Keyword | Volume | KD | CPC (${sym}) | Intent | Potential | Cluster |
|---|---------|--------|-----|-----|--------|----------|---------|`);
  keywords.forEach((k, i) => {
    const mark = k.source === 'suggest' ? ' 🔎' : k.source === 'fallback' ? ' ◦' : '';
    md.push(
      `| ${i + 1} | ${cell(k.keyword)}${mark} | ${k.volume !== null ? k.volume.toLocaleString() : 'TBD'} | ${k.kd ?? 'TBD'} | ${k.cpc !== null ? `${sym}${k.cpc.toFixed(2)}` : 'TBD'} | ${k.intent} | ${potentialIcon(k.kd)} | ${cell(k.cluster)} |`
    );
  });
  md.push(`\nLegend: 🔎 matched to live search suggestions | ◦ template fallback (validate) | Volume, KD and CPC are modeled estimates.`);
 
  sec(6, "SERP LANDSCAPE — WHO YOU'RE COMPETING WITH");
  if (serp.length > 0) {
    serp.forEach(s => {
      md.push(`#${s.position} ${s.title}`);
      md.push(`    URL: ${s.link}`);
      md.push(`    ⚪ DA: TBD | Words: TBD | Backlinks: TBD`);
      md.push(`    💪 Strength: ${s.strengths}`);
      md.push(`    ⚠️  Weakness: ${s.weaknesses}`);
      md.push(`    🎯 Gap: ${s.gap}\n`);
    });
  } else {
    md.push('**SERP Data Unavailable:** Live search engine data is currently limited for this niche.');
  }
 
  sec(7, 'QUICK WINS vs LONG-TERM PLAYS');
  md.push('⚡ QUICK WINS (0-90 days):');
  quickWins.forEach((q, i) => {
    md.push(`  ${i + 1}. ${q.action}`);
    md.push(`     Impact: ${q.impact} | Effort: ${q.effort} | Timeline: ${q.timeline}`);
  });
  md.push('\n🏗️ LONG-TERM PLAYS (3-12 months):');
  longTermPlays.forEach((l, i) => {
    md.push(`  ${i + 1}. ${l.action}`);
    md.push(`     Impact: ${l.impact} | Effort: ${l.effort} | Timeline: ${l.timeline}`);
  });
 
  sec(8, 'CONTENT ROADMAP — 12 WEEKS TO RANK');
  md.push(`| Week | Priority | Title | Target Keyword | Type | Words | Est. Traffic |
|------|----------|-------|----------------|------|-------|--------------|`);
  roadmap.forEach(c => {
    const icon = c.priority === 'P1' ? '🔴 P1' : c.priority === 'P2' ? '🟡 P2' : '🟢 P3';
    md.push(`| W${c.week} | ${icon} | ${cell(c.title)} | ${cell(c.primary_keyword)} | ${cell(c.type)} | ${c.word_count} | ${c.expected_traffic}/mo |`);
  });
 
  sec(9, 'LOCAL MARKET CONTEXT & REGULATORY NOTES');
  md.push('⚖️ REGULATIONS:');
  md.push(`- Data Privacy: ${countryData.regulations.dataPrivacy.law}`);
  md.push(`- Authority: ${countryData.regulations.dataPrivacy.authority}`);
  md.push(`- Tax Framework: ${countryData.regulations.tax.framework}`);
  md.push(`- Business Registration: ${countryData.regulations.businessRegistration.authority}`);
  countryData.regulations.compliance.forEach((c: string) => md.push(`- Compliance: ${c}`));
  md.push('\n📅 CULTURAL CALENDAR:');
  countryData.calendar.forEach((c: any) => {
    const icon = c.contentPriority === 'MAXIMUM' || c.contentPriority === 'HIGH' ? '🟢' : c.contentPriority === 'MEDIUM' ? '🟡' : '🔴';
    md.push(`${icon} ${c.period}: ${c.event} (${c.contentPriority})`);
  });
  md.push('\n💡 LOCAL INSIGHTS:');
  localContext.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
  md.push('\n🏢 LOCAL BUSINESS & CONSUMER BASE:');
  localBusiness.slice(0, 4).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec(10, 'COMPETITIVE LANDSCAPE — REFERENCE BENCHMARKS');
  md.push('(Static market reference list for the country/industry — not niche-specific SERP data.)\n');
  competitors.forEach((c, i) => {
    md.push(`${i + 1}. ${c.name} (${c.domain})`);
    md.push(`   ${barChart('Domain Authority', c.da, 100, 15)}`);
    md.push(`   💪 Strength: ${c.strength}`);
    md.push(`   ⚠️  Weakness: ${c.weakness}\n`);
  });
 
  sec(11, 'LINK ACQUISITION & GUEST POST STRATEGY');
  md.push(`🎯 TARGET SITES (${countryName} publishers):`);
  targetSites.forEach((s, i) => md.push(`  ${i + 1}. ${s.site}\n     Type: ${s.type} | Contact: ${s.contact}\n     Pitch: ${s.pitch}\n`));
  md.push('📝 GUEST POST TOPICS:');
  guestPosts.forEach((t, i) => md.push(`  ${i + 1}. ${t}`));
 
  sec(12, 'ON-PAGE OPTIMIZATION CHECKLIST');
  onpageChecklist.slice(0, 15).forEach((x, i) => md.push(`${i + 1}. ${x.replace(/^\d+[.)]\s*/, '')}`));
 
  sec(13, 'GROWTH ACCELERATORS');
  growthAccelerators.slice(0, 5).forEach((x, i) => md.push(`${i + 1}. ${x}`));
 
  sec(14, 'RELATED RESOURCES');
  relatedResources.slice(0, 8).forEach((x, i) => md.push(`${i + 1}. ${x}`));
 
  sec(15, 'ACTIONABLE 30/60/90 DAY PLAN');
  actionablePlan.forEach((x, i) => md.push(`${i + 1}. ${x}`));
 
  sec(16, 'SWOT ANALYSIS');
  swot.forEach(g => {
    md.push(`  ${g.type}:`);
    g.points.forEach(p => md.push(`    • ${p}`));
    md.push('');
  });
 
  sec(17, 'ACTION PRIORITY MATRIX (IMPACT vs. EFFORT)');
  md.push(`| # | Task | Impact | Effort | Priority |
|---|------|--------|--------|----------|`);
  matrix.forEach((m, i) => md.push(`| ${i + 1} | ${cell(m.task)} | ${m.impact} | ${m.effort} | ${m.priority} |`));
 
  sec(18, 'RISK ASSESSMENT (HIGH/MEDIUM/LOW)');
  md.push(`| # | Risk Factor | Impact | Mitigation |
|---|-------------|--------|------------|`);
  risks.forEach((r, i) => md.push(`| ${i + 1} | ${cell(r.risk)} | ${r.impact} | ${cell(r.mitigation)} |`));
 
  sec(19, `FINANCIAL PROJECTION (MODELED — ${industry.toUpperCase()} BENCHMARKS)`);
  financialProjection.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
  md.push(`
| Scenario | Organic Visits/mo | Conversions/mo | Revenue/mo | Paid-Equivalent Value/mo |
|----------|-------------------|----------------|------------|--------------------------|`);
  scenarios.forEach(s =>
    md.push(`| ${s.name} | ${s.visits.toLocaleString()} | ${s.conv.toFixed(1)} | ${money(s.revenue)} | ${money(s.paidEq)} |`)
  );
  md.push(`\nScenarios scale the modeled roadmap traffic (0.5x / 1x / 1.5x) by benchmark CVR and AOV. Paid-equivalent value = conversions x benchmark CAC. Replace with client data when available.`);
 
  sec(20, 'FINAL CEO SUMMARY');
  finalCeoSummary.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec(21, 'CASE STUDIES');
  md.push('No verified case studies available. Case studies will be added only with permissioned client data and dated analytics exports.');
 
  sec(22, 'DATA LIMITATIONS & ASSUMPTIONS');
  dataLimitations.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  secPlain('EVIDENCE & SOURCES (Live SERP Data)');
  if (serpResults.length > 0) {
    md.push(`| # | Title | URL | Snippet |
|---|-------|-----|--------|`);
    serpResults.forEach((r: any, i: number) =>
      md.push(`| ${i + 1} | ${cell(safeString(r.title))} | ${cell(safeString(r.link))} | ${cell(safeString(r.snippet, 'N/A'))} |`)
    );
  } else {
    md.push('No live SERP data available.');
  }
 
  secPlain('DATA VALIDATION & CITATIONS');
  if (serpResults.length > 0) serpResults.slice(0, 5).forEach((r: any, i: number) => md.push(`  ${i + 1}. ${safeString(r.title)} - ${safeString(r.link)}`));
  else md.push('  No citations available.');
 
  secPlain('METHODOLOGY & SOURCES');
  md.push(`This report is based on research conducted on ${today} from:
 
• Live Search Engine Results (SERP) via ScraperAPI / SerpAPI / Serper — where available
• Live search suggestions / related queries — where available
• Keyword Volume, CPC & Difficulty — modeled estimates, to be validated via licensed provider export
• 12-Month Search Trend via Google Trends — where available
• Real-time exchange rate for localized pricing (1 USD = ${usdToLocal.toFixed(4)} ${currency.code})
• MusePRO Country Database (${countryName}) and ${industry.toUpperCase()} industry benchmarks
• Strategic Synthesis by MusePRO Senior Research Division`);
 
  md.push(`
${LINE}
⚠️ DISCLAIMER
${LINE}
This report is for informational purposes only and does not constitute
legal, tax, or financial advice. Values marked "To be validated" / "TBD"
are not verified metrics. Please consult qualified professionals before
making business decisions.
 
${LINE}
Generated by MusePRO Senior Research Division.
${LINE}
`);
 
  const markdown = md.join('\n');
 
  // ═════════════════════════════════════════════════════════════════════════
  // RESULT
  // ═════════════════════════════════════════════════════════════════════════
  const analysis: any = {
    keywords,
    keyword_clusters: clusters,
    content_roadmap: roadmap,
    key_insights: keyInsights,
    immediate_actions: immediateActions,
    trend_summary: trendSummary,
    trend_assessment: trendAssessment,
    ranking_opportunity_score: rankingScore,
    ranking_opportunity_label: rankingLabel,
    quick_wins: quickWins,
    long_term_plays: longTermPlays,
    onpage_checklist: onpageChecklist,
    growth_accelerators: growthAccelerators,
    related_resources: relatedResources,
    local_market_context: localContext,
    local_business_base: localBusiness,
    actionable_plan: actionablePlan,
    client_value_proposition: clientValueProp,
    swot_analysis: swot,
    action_priority_matrix: matrix,
    risk_assessment: risks,
    financial_projection: financialProjection,
    financial_scenarios: scenarios,
    final_ceo_summary: finalCeoSummary,
    data_limitations: dataLimitations,
    link_targets: targetSites,
    guest_posts: guestPosts,
  };
 
  // Cumulative ramp: 2 articles published/month, each reaching ~50% of its potential in-month
  const trafficForecast6m = Array.from({ length: 6 }, (_, m) => {
    const published = roadmap.slice(0, (m + 1) * 2);
    return { month: `M${m + 1}`, traffic: Math.round(published.reduce((s, r) => s + (r.expected_traffic || 0), 0) * 0.5) };
  });
 
  const result = {
    niche,
    country,
    type: 'seo',
    data: analysis,
    keywords,
    keyword_clusters: clusters,
    serp_landscape: serp,
    markdown,
    trend_summary: trendSummary,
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
      publishersCount: getPublishers(country).length,
      competitorsCount: competitors.length,
      backlinkSourcesCount: getBacklinkSources(country, industry).length,
      rankingScore,
      rankingLabel,
      keywordsCount: keywords.length,
      clustersCount: clusters.length,
      roadmapCount: roadmap.length,
      serpCount: serpResults.length,
      trendAvailable,
      liveSuggestionMatches: suggestCount,
      fallbackKeywordCount: fallbackCount,
      aiParts: aiOk,
      degraded,
    },
  };
 
  cacheService.set(cacheKey, result, degraded ? CACHE_TTL_DEGRADED : CACHE_TTL_OK);
  return result;
}
