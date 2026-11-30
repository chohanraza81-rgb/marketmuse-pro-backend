// src/services/brand-protection.generator.ts - v3.0 - Evidence-first
// Counterfeit Intelligence Report Generator
// Hybrid: OSINT + deterministic scoring + (limited) AI narrative + DataForSEO
// ═══════════════════════════════════════════════════════════════════════════
// v3.0 CHANGES (over v2.0):
//   FABRICATION REMOVED
//   (1) A fake SINE-WAVE "trend" chart was generated from the brand name when
//       DataForSEO was missing -> removed. No data = empty chart + "unavailable".
//   (2) The AI was told to write per-hotspot "$180K/month (Modeled)" impacts and
//       a "~$4.8M modeled exposure" headline -> numbers are now computed or
//       reported as "not quantified". Headline is built from scan facts.
//   (3) Structured sections (hotspots, products, patterns, indicators, evidence
//       package, countermeasures, legal pointers) are now built from the scan
//       data; the AI only writes short narrative text from FACTS.
//   (4) Fake keyword metrics removed (see osint.service) — real or "n/a".
//   BUGS FIXED
//   (5) One failed AI call threw and killed the whole report -> fallback text
//       + visible "AI unavailable" warning + Report Status: PARTIAL.
//   (6) Dashboard box had hard-coded padding and broke with real values.
//   (7) Cache key ignored the revenue input; degraded reports cached 24h.
//   NEW
//   (8) Evidence package with evidence IDs, ISO timestamps, SHA-256 hashes,
//       signals and strength per URL.
//   (9) Official/authorized domain allow-list and lookalike-domain DNS scan.
//   (10) What-if exposure table, measured price undercut (needs retail price),
//        confidence level and score breakdown.
//   (11) Trademark-registry pointers per country (verify, don't assume).
//   Backward compatible: generateBrandProtectionReport(brand, category, country, revenue)
//   still works; new inputs go in the 5th `options` argument.
// ═══════════════════════════════════════════════════════════════════════════

import { createHash } from 'crypto';
import { cacheService } from './cache';
import { runGroqWithRetry } from './groq';
import { getCountryData } from './countries';
import { isDataForSEOAvailable, fetchRealTrends } from './dataforseo.service';
import {
  collectOSINTFindings,
  scanLookalikeDomains,
  getSuspectedFindings,
  analyzePlatformDistribution,
  analyzeCounterfeitKeywords,
  extractDomain,
  OSINTFinding,
  KeywordAnalysis,
} from './osint.service';
import {
  generateCounterfeitRiskProfile,
  generateNetworkMap,
  generateEnforcementRecommendations,
  CounterfeitRiskProfile,
} from './counterfeit-detector.service';

const VERSION = 'brand-protection-v3.0';
const CACHE_TTL_OK = 86400;
const CACHE_TTL_DEGRADED = 900;

export interface BrandProtectionOptions {
  brandAnnualRevenue?: number | null; // USD (alternative to the 4th argument)
  officialDomains?: string[]; // brand's own domains — excluded and used for lookalike scan
  authorizedDomains?: string[]; // authorized retailers — excluded
  retailPrice?: number; // reference retail price in LOCAL currency of the target country
  assumedLeakagePct?: number; // explicit assumption (turns what-if into a stated estimate)
  scanLookalikes?: boolean; // default: true when officialDomains is provided
  maxKeywords?: number; // default 10
  clientName?: string;
}

export interface BrandProtectionResult {
  brand: string;
  category: string;
  country: string;
  type: 'brand_protection';
  niche: string;
  data: {
    headline: string;
    threat_summary: string;
    top_3_hotspots: any[];
    vulnerability_analysis: any;
    counterfeiter_profile: any;
    consumer_insights: any;
    economic_impact: any;
    legal_landscape: any;
    evidence_package: any[];
    countermeasures: any;
    case_studies: any[];
    ceo_summary: string[];
    data_limitations: string[];
    riskProfile: CounterfeitRiskProfile;
    osintFindings: OSINTFinding[];
    platformDistribution: any[];
    keywordAnalysis: any[];
    networkMap: any[];
    recommendations: any;
    lookalikeDomains: OSINTFinding[];
  };
  markdown: string;
  trend_summary: string;
  trendSource: 'dataforseo' | 'unavailable';
  chart_data: {
    trend_12m: Array<{ month: string; value: number }>;
    platform_distribution: Array<{ platform: string; count: number }>;
    risk_score: number;
  };
  metadata?: Record<string, any>;
}

// ═══════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════

const safeString = (val: any, fallback: string = 'N/A'): string => {
  if (!val || val === 'undefined' || val === 'null') return fallback;
  return String(val).trim() || fallback;
};

const cell = (val: any): string =>
  String(val ?? '')
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();

const toStrings = (x: any): string[] =>
  (Array.isArray(x) ? x : []).map((v: any) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean);

const bar = (score: number, width = 20): string => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const filled = Math.round((clamped / 100) * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
};

const LEVELS = ['Low', 'Medium', 'High', 'Critical'];
const maxLevel = (levels: string[]): string => levels.reduce((m, l) => (LEVELS.indexOf(l) > LEVELS.indexOf(m) ? l : m), 'Low');

// ── JSON extraction with stack-based repair ────────────────────────────────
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

// Counterfeit terms (for observed-pattern counts)
const TERM_RE =
  /\b(replicas?|fake|counterfeits?|knock[\s-]?offs?|clones?|1\s?:\s?1|aaa\+*|mirror[\s-]?quality|super[\s-]?copy|first[\s-]?copy|master[\s-]?copy|dupes?|imitation|ua\s?quality|high[\s-]?quality\s+copy|unauthori[sz]ed)\b/gi;

const TM_OFFICE: Record<string, string> = {
  us: 'USPTO trademark search',
  gb: 'UK IPO trade mark search',
  ca: 'CIPO Canadian Trademarks Database',
  au: 'IP Australia trade mark search',
  de: 'DPMA register (and EUIPO eSearch plus for EU trade marks)',
  sg: 'IPOS Digital Hub trade mark search',
  sa: 'Saudi Authority for Intellectual Property (SAIP) trademark search',
  ae: 'UAE Ministry of Economy trademark search',
  pk: 'Intellectual Property Organisation of Pakistan (IPO-Pakistan)',
  in: 'Indian Trade Marks Registry (IP India) public search',
  tr: 'TÜRKPATENT trademark search',
  my: 'MyIPO trademark search',
};

const hashOf = (f: OSINTFinding): string =>
  createHash('sha256').update(`${f.url}|${f.title}|${f.snippet}|${f.timestamp}`).digest('hex').slice(0, 16);

async function loadTrend(brand: string, country: string): Promise<{ data: number[]; source: 'dataforseo' | 'unavailable' }> {
  const none = { data: [] as number[], source: 'unavailable' as const };
  if (!isDataForSEOAvailable()) return none;
  try {
    const rows: any[] = (await fetchRealTrends([`${brand} replica`, `${brand} fake`], country)) || [];
    const lines: number[][] = rows
      .map(r => (Array.isArray(r?.timeline) ? r.timeline.map((t: any) => Number(t.value)).filter((v: number) => isFinite(v)) : []))
      .filter((a: number[]) => a.length > 0);
    if (!lines.length) return none;
    const len = Math.min(...lines.map(a => a.length));
    const data = Array.from({ length: len }, (_, i) => Math.round(lines.reduce((s, a) => s + a[i], 0) / lines.length));
    return { data, source: 'dataforseo' };
  } catch {
    return none;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN GENERATOR
// ═══════════════════════════════════════════════════════════════════════════

export async function generateBrandProtectionReport(
  brand: string,
  category: string,
  country: string,
  brandAnnualRevenue?: number | null,
  options: BrandProtectionOptions = {}
): Promise<BrandProtectionResult> {
  brand = (brand || '').trim();
  const revenue = brandAnnualRevenue ?? options.brandAnnualRevenue ?? null;
  const clientName = options.clientName || brand;
  const cacheKey = `bpi_v3_${brand.toLowerCase()}_${category.toLowerCase()}_${country.toLowerCase()}_${JSON.stringify({ revenue, ...options })}`;
  const cached = cacheService.get<BrandProtectionResult>(cacheKey);
  if (cached) {
    console.log('📦 [Cache] Returning cached Brand Protection report.');
    return cached;
  }

  console.log(`🔍 [${VERSION}] Generating for ${brand} (${category}) in ${country}...`);

  const countryData = getCountryData(country);
  const countryName = countryData.name;
  const scanLookalikes = options.scanLookalikes ?? !!(options.officialDomains && options.officialDomains.length);

  // ── 1. DATA (parallel) ────────────────────────────────────────────────────
  const [osint, keywordAnalysis, trend, lookalikes] = await Promise.all([
    collectOSINTFindings(brand, country, options.maxKeywords ?? 10, {
      officialDomains: options.officialDomains,
      authorizedDomains: options.authorizedDomains,
      retailPrice: options.retailPrice,
    }),
    analyzeCounterfeitKeywords(brand, country),
    loadTrend(brand, country),
    scanLookalikes ? scanLookalikeDomains(brand, options.officialDomains || []) : Promise.resolve([] as OSINTFinding[]),
  ]);

  const findings: OSINTFinding[] = [...osint, ...lookalikes];
  const suspected = getSuspectedFindings(findings);
  const platformDist = analyzePlatformDistribution(findings);
  const context = osint.filter(f => !f.suspected && (f.classification === 'article' || f.classification === 'forum'));

  const riskProfile = await generateCounterfeitRiskProfile(brand, category, country, findings, keywordAnalysis, revenue, {
    retailPrice: options.retailPrice,
    assumedLeakagePct: options.assumedLeakagePct,
  });
  const networkMap = await generateNetworkMap(findings);
  const recommendations = await generateEnforcementRecommendations(brand, riskProfile, findings);
  const st = riskProfile.stats;

  // ── 2. DETERMINISTIC SECTIONS ─────────────────────────────────────────────
  // Hotspots
  const groups = new Map<string, OSINTFinding[]>();
  suspected.forEach(f => {
    const key = f.platform === 'Web' ? extractDomain(f.url) : f.platform;
    groups.set(key, [...(groups.get(key) || []), f]);
  });
  const hotspots = Array.from(groups.entries())
    .map(([name, arr]) => {
      const strong = arr.filter(f => f.evidenceStrength === 'Strong').length;
      return {
        weight: strong * 3 + arr.length,
        platform: name,
        risk: maxLevel(arr.map(f => f.riskLevel)),
        finding: `${arr.length} suspected listing${arr.length === 1 ? '' : 's'}; ${strong} with explicit counterfeit language. Example: "${arr[0].title.slice(0, 90)}"`,
        impact: 'Not quantified (no verified sales data)',
      };
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map(({ weight, ...h }) => h);

  // Products
  const products = riskProfile.topTargetedProducts.map(p => {
    const f = suspected.find(x => x.title.slice(0, 80) === p.product);
    return { product: p.product, risk_score: p.riskScore, reason: f ? f.signals.slice(0, 2).join('; ') || 'Matched counterfeit signals' : 'Matched counterfeit signals' };
  });

  // Channel mix
  const channelCount = (cls: string[]): number => suspected.filter(f => cls.includes(f.classification)).length;
  const share = (n: number): number => (suspected.length ? Math.round((n / suspected.length) * 100) : 0);
  const channelText = suspected.length
    ? `Suspected activity by channel: marketplaces ${share(channelCount(['listing']))}%, independent sites ${share(channelCount(['seller_site']))}%, social/messaging ${share(channelCount(['social']))}% (n=${suspected.length}).`
    : 'No suspected activity found in this scan, so channel exposure could not be assessed.';

  // Observed patterns
  const termCounts = new Map<string, number>();
  suspected.forEach(f => {
    const found = new Set<string>();
    `${f.title} ${f.snippet}`.replace(TERM_RE, m => {
      found.add(m.toLowerCase().replace(/\s+/g, ' '));
      return m;
    });
    found.forEach(t => termCounts.set(t, (termCounts.get(t) || 0) + 1));
  });
  const keywordPatterns = Array.from(termCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([t, n]) => `"${t}" (${n} listing${n === 1 ? '' : 's'})`);
  if (!keywordPatterns.length) keywordPatterns.push('No explicit counterfeit terms observed in suspected listings');

  const sigCount = (re: RegExp): number => suspected.filter(f => f.signals.some(s => re.test(s))).length;
  const indicators: string[] = [];
  const nLang = sigCount(/^counterfeit language/);
  const nDomain = sigCount(/^brand name used/);
  const nSocial = sigCount(/^sold via social/);
  const nPrice = sigCount(/below the retail reference/);
  const nAuth = sigCount(/claims authenticity/);
  if (nLang) indicators.push(`${nLang} listing${nLang === 1 ? '' : 's'} openly use counterfeit/replica language`);
  if (nDomain) indicators.push(`${nDomain} result${nDomain === 1 ? '' : 's'} use the brand name in a non-official domain`);
  if (nSocial) indicators.push(`${nSocial} listing${nSocial === 1 ? '' : 's'} appear to be sold via social/messaging channels`);
  if (nPrice) indicators.push(`${nPrice} listing${nPrice === 1 ? '' : 's'} priced at 60% or less of the retail reference`);
  if (nAuth) indicators.push(`${nAuth} listing${nAuth === 1 ? '' : 's'} claim authenticity (unverified)`);
  if (st.lookalikes) indicators.push(`${st.lookalikes} lookalike domain${st.lookalikes === 1 ? '' : 's'} resolve (owner and content not yet reviewed)`);
  if (!indicators.length) indicators.push('No behavioral indicators observed in this scan');

  const topPlatform = hotspots[0]?.platform;
  const typicalOperation = suspected.length
    ? `Suspected pattern (not confirmed): activity concentrates on ${topPlatform}${hotspots[1] ? ` and ${hotspots[1].platform}` : ''}. Operator identity, payment methods and fulfilment cannot be determined from search data; a test purchase and forensic review are needed.`
    : 'No suspected operation pattern could be derived from this scan.';

  // Evidence package
  const evidencePackage = suspected.slice(0, 25).map((f, i) => ({
    id: `EV-${String(i + 1).padStart(3, '0')}`,
    platform: f.platform,
    classification: f.classification,
    url: f.url,
    title: f.title,
    snippet: f.snippet,
    keyword: f.keyword,
    matchedKeywords: f.matchedKeywords,
    retrievedAt: f.timestamp,
    signals: f.signals,
    evidenceStrength: f.evidenceStrength,
    suspicionScore: f.suspicionScore,
    price: f.price,
    sha256_16: hashOf(f),
  }));

  // Countermeasures as structured objects
  const asActions = (items: string[], timeline: string) =>
    items.map(a => ({ action: a, owner: /legal|counsel|trademark|customs|udrp|notice/i.test(a) ? 'Legal' : 'Brand Protection', timeline, expected_impact: 'To be validated' }));
  const countermeasures = {
    immediate: asActions(recommendations.immediate, 'Week 1-2'),
    short_term: asActions(recommendations.shortTerm, 'Month 1-3'),
    long_term: asActions(recommendations.longTerm, 'Month 4-12'),
  };

  // Legal pointers (verify, don't assume)
  const legal = {
    trademark_status: `Not verified in this scan. Verify registration in ${countryName} via ${TM_OFFICE[country.toLowerCase()] || 'the national trademark registry'}, and use the WIPO Global Brand Database for international coverage.`,
    customs_protection: country.toLowerCase() === 'us' ? 'Not verified in this scan. Check CBP IPR e-Recordation status with counsel.' : `Not verified in this scan. Ask counsel about IP recordation with the customs authority in ${countryName}.`,
    jurisdictional_actions: [
      `Consult local IP counsel on notice-and-takedown, customs recordation and domain disputes (e.g. UDRP) in ${countryName}`,
      'Confirm authorized-seller list before any takedown to avoid disputes with legitimate resellers',
      'Decide on test purchases to document counterfeit status before legal escalation',
    ],
  };

  // ── 3. FACTS + AI NARRATIVE (limited) ─────────────────────────────────────
  const factsLines = [
    'FACTS (computed from a live scan; safe to quote):',
    `- Brand: ${brand} | Category: ${category} | Market: ${countryName}`,
    `- Results analysed: ${st.scanned}; commercial results: ${st.commercial}; suspected: ${st.suspected} (strong evidence ${st.strong}, moderate ${st.moderate}); platforms/sites with suspected listings: ${st.platforms}`,
    `- ${riskProfile.counterfeitRateBasis}`,
    `- Lookalike domains that resolve (unreviewed): ${st.lookalikes}`,
    `- Risk score: ${riskProfile.riskScore}/100 (${riskProfile.threatLevel}), confidence ${riskProfile.confidence}`,
    `- Price undercut: ${riskProfile.priceUndercutRange}`,
    `- Loss: ${riskProfile.estimatedAnnualLossDisplay}`,
    `- Top suspected platforms: ${hotspots.map(h => h.platform).join(', ') || 'none'}`,
    '- No test purchases were made; no listing is confirmed counterfeit.',
  ];
  const facts = factsLines.join('\n');
  const sample = suspected.slice(0, 8).map((f, i) => `${i + 1}. [${f.evidenceStrength}] ${f.platform}: ${f.title}`).join('\n');

  const prompt = `You are a senior Brand Protection Intelligence Analyst. Write in a confident, forensic, executive tone. Return ONLY valid JSON. NO markdown.

${facts}

SAMPLE OF SUSPECTED RESULTS:
${sample || 'none'}

RULES (mandatory):
- Use ONLY the FACTS. Never invent case studies, seizure counts, loss or ROI numbers, legal status, products, or brand-equity figures.
- Call listings "suspected", never "verified counterfeit". State what could not be determined.
- Do not write any percentage or currency amount that is not in FACTS.
- Anything about consumer behaviour is a HYPOTHESIS and must be worded as one.

Return this JSON shape:
{
  "threat_summary": "<3-4 sentences summarising the scan, clearly separating measured facts from unknowns>",
  "intentional_vs_unintentional": "<2-3 sentences, worded as a hypothesis>",
  "purchase_drivers": ["<3 hypotheses about why buyers choose suspected listings>"],
  "ceo_summary": ["<3 executive-level sentences grounded in FACTS>"]
}`;

  let ai: any = null;
  try {
    ai = extractJSON(await runGroqWithRetry(prompt, JSON.stringify({ brand, category, country }), 3));
    console.log('✅ [BPI-AI] OK');
  } catch (err: any) {
    console.error('❌ [BPI-AI] Failed:', err?.message);
  }
  const aiOk = !!ai;

  // Claim guard: flag AI figures not present in the facts
  const corpus = `${facts}\n${sample}`;
  const corpusNums = new Set((corpus.match(/\d[\d,]*\.?\d*/g) || []).map(n => n.replace(/,/g, '').replace(/\.$/, '')));
  let flagged = 0;
  const guard = (s: string): string => {
    if (!s || s.endsWith('†')) return s;
    const claims = s.match(/\d[\d,]*\.?\d*\s?%|(?:US\$|\$|£|€|₹|₺|₨|RM|S\$|A\$|C\$|AED|SAR|PKR)\s?\d[\d,]*\.?\d*/gi) || [];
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

  const threatSummary = guard(
    safeString(
      ai?.threat_summary,
      `This scan analysed ${st.scanned} search results for ${brand} in ${countryName}. ${st.suspected} show counterfeit signals (${st.strong} with explicit counterfeit language) across ${st.platforms} platform${st.platforms === 1 ? '' : 's'}. All findings are suspected, not confirmed; test purchases and forensic review are required before enforcement.`
    )
  );
  const intentional = guard(safeString(ai?.intentional_vs_unintentional, 'Not measured in this scan. Whether buyers knowingly purchase counterfeits cannot be determined from search data.'));
  const drivers = toStrings(ai?.purchase_drivers).map(guard);
  if (!drivers.length) drivers.push('Hypothesis: price (suspected listings may undercut the retail price)', 'Hypothesis: availability of hard-to-find or sold-out items', 'Hypothesis: convenience of social/marketplace discovery');
  const ceoSummary = toStrings(ai?.ceo_summary).map(guard);
  if (!ceoSummary.length)
    ceoSummary.push(
      `Threat level is ${riskProfile.threatLevel} (score ${riskProfile.riskScore}/100, confidence ${riskProfile.confidence}); ${st.suspected} suspected listings were found across ${st.platforms} platform${st.platforms === 1 ? '' : 's'}.`,
      'No listing is confirmed counterfeit; test purchases are required before takedowns or legal action.',
      'Verify trademark registration in key markets and maintain an authorized-seller allow-list before enforcement.'
    );

  const headline =
    st.scanned === 0
      ? 'No search results were retrieved in this scan — risk shown is a category estimate only.'
      : `${st.suspected} suspected listing${st.suspected === 1 ? '' : 's'} across ${st.platforms} platform${st.platforms === 1 ? '' : 's'}${st.strong ? `, ${st.strong} with explicit counterfeit language` : ''} — verification via test purchase required.`;

  // ── 4. STATUS & LIMITATIONS ───────────────────────────────────────────────
  const statusReasons: string[] = [];
  if (!aiOk) statusReasons.push('AI narrative unavailable');
  if (st.scanned === 0) statusReasons.push('no search results retrieved');
  const degraded = statusReasons.length > 0;

  const kwSource: 'dataforseo' | 'unavailable' = keywordAnalysis.some(k => k.source === 'dataforseo') ? 'dataforseo' : 'unavailable';
  const limitations: string[] = [
    'Listings are SUSPECTED based on search-result signals; no test purchases or forensic checks were made.',
    'Search results are a sample, not a complete census of listings; private channels (Telegram, WhatsApp, closed groups) are not covered.',
    'Classification (listing vs article vs official) is heuristic. Add official/authorized domains to reduce false positives.',
    'Evidence entries record URL, text and retrieval time with a hash; screenshots/archives are not captured automatically.',
  ];
  if (kwSource === 'unavailable') limitations.push('Keyword demand metrics were unavailable (DataForSEO not connected or failed) and are not estimated.');
  if (trend.source === 'unavailable') limitations.push('Search-trend data was unavailable and no trend is shown.');
  if (!revenue) limitations.push('Brand revenue was not supplied, so no financial exposure is calculated.');
  if (!options.retailPrice) limitations.push('No retail reference price supplied, so price undercut was not measured.');
  if (!(options.officialDomains && options.officialDomains.length)) limitations.push('No official domains supplied: the brand site is inferred heuristically and lookalike-domain scanning was skipped.');
  if (flagged > 0) limitations.push(`${flagged} AI-written statement${flagged === 1 ? '' : 's'} contain figures not found in the scan facts and are marked †.`);

  // ── 5. MARKDOWN ───────────────────────────────────────────────────────────
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const reference = `BPI-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const LINE = '━'.repeat(68);
  const md: string[] = [];
  let n = 0;
  const sec = (title: string, needsAi = false) => {
    md.push(`\n${++n}. ${title}\n${LINE}\n`);
    if (needsAi && !aiOk) md.push('⚠️ AI narrative unavailable for this section — factual fallback text shown.\n');
  };

  md.push(`${LINE}
MusePRO
Brand Protection Intelligence Division
${LINE}

                COUNTERFEIT INTELLIGENCE REPORT

Prepared For:      ${clientName}
Brand:             ${brand}
Category:          ${category}
Target Market:     ${countryName}
Date:              ${today}
Reference:         ${reference}
Classification:    CONFIDENTIAL
Report Status:     ${degraded ? `PARTIAL — ${statusReasons.join('; ')}` : 'COMPLETE'}
${LINE}

HEADLINE:
"${headline}"
`);

  sec('THREAT DASHBOARD');
  md.push(`THREAT LEVEL        ${riskProfile.threatLevel.toUpperCase()}   ${bar(riskProfile.riskScore)}  ${riskProfile.riskScore}/100   (confidence: ${riskProfile.confidence})`);
  md.push(`Score breakdown     category prior ${riskProfile.scoreBreakdown.categoryPrior}/100 (weight ${riskProfile.scoreBreakdown.weights.prior}) + observed evidence ${riskProfile.scoreBreakdown.evidenceScore}/100 (weight ${riskProfile.scoreBreakdown.weights.evidence})`);
  md.push(`Results analysed    ${st.scanned} (commercial: ${st.commercial})`);
  md.push(`Suspected listings  ${st.suspected} (strong ${st.strong}, moderate ${st.moderate}, weak ${st.weak}) — not confirmed counterfeit`);
  md.push(`Sample rate         ${riskProfile.counterfeitRate !== null ? `${riskProfile.counterfeitRate}%` : 'not calculated'} — ${riskProfile.counterfeitRateBasis}`);
  md.push(`Price undercut      ${riskProfile.priceUndercutRange}`);
  md.push(`Est. annual loss    ${riskProfile.estimatedAnnualLossDisplay}`);
  md.push(`Platforms affected  ${st.platforms}`);
  md.push(`Lookalike domains   ${scanLookalikes ? `${st.lookalikes} resolve (unreviewed)` : 'not scanned (no official domains supplied)'}`);

  sec('EXECUTIVE THREAT BRIEF', true);
  md.push(threatSummary);
  md.push('\n🎯 TOP HOTSPOTS\n');
  if (hotspots.length) {
    hotspots.forEach((h, i) => {
      md.push(`#${i + 1} ${h.platform} [${h.risk}]`);
      md.push(`   Finding: ${h.finding}`);
      md.push(`   Impact:  ${h.impact}\n`);
    });
  } else {
    md.push('No suspected hotspots in this scan.');
  }

  sec('BRAND VULNERABILITY ANALYSIS');
  md.push('📊 MOST TARGETED PRODUCTS (from suspected listing titles)\n');
  if (products.length) products.forEach(p => md.push(`  • ${p.product} — suspicion ${p.risk_score}/100 — ${p.reason}`));
  else md.push('  • No specific products identified; titles of suspected listings did not match the brand name.');
  md.push(`\n💰 PRICE UNDERCUT\n${riskProfile.priceUndercutRange}\n`);
  md.push(`📡 CHANNEL VULNERABILITY\n${channelText}`);

  sec('COUNTERFEITER OSINT PROFILE (OBSERVED)');
  md.push('🔑 TERMS OBSERVED IN SUSPECTED LISTINGS');
  keywordPatterns.forEach(k => md.push(`  • ${k}`));
  md.push('\n🚩 BEHAVIORAL INDICATORS');
  indicators.forEach(b => md.push(`  • ${b}`));
  md.push(`\n📖 TYPICAL OPERATION (suspected pattern)\n${typicalOperation}`);

  sec('PLATFORM DISTRIBUTION MAP (SUSPECTED LISTINGS)');
  if (platformDist.length) {
    md.push(`| Platform | Domain | Suspected | Highest Risk |
|---|---|---|---|`);
    platformDist.forEach(p => md.push(`| ${cell(p.platform)} | ${cell(p.domain)} | ${p.findingsCount} | ${p.riskLevel} |`));
  } else {
    md.push('No suspected listings to map.');
  }

  sec('KEYWORD DEMAND (COUNTERFEIT-RELATED SEARCHES)');
  if (kwSource === 'dataforseo') {
    md.push(`| Keyword | Monthly Volume | CPC (USD) | KD | Intent | Source |
|---------|----------------|-----------|----|--------|--------|`);
    keywordAnalysis.slice(0, 15).forEach((k: KeywordAnalysis) =>
      md.push(`| ${cell(k.keyword)} | ${k.volume ?? 'n/a'} | ${k.cpc !== null ? `$${k.cpc}` : 'n/a'} | ${k.kd ?? 'n/a'} | ${k.intent} | DataForSEO |`)
    );
  } else {
    md.push('Keyword demand metrics unavailable (DataForSEO not connected or no data). Numbers are not estimated. Keywords scanned:');
    keywordAnalysis.slice(0, 15).forEach(k => md.push(`  • ${k.keyword}`));
  }

  sec('CONSUMER INSIGHTS (HYPOTHESES — NOT MEASURED)', true);
  md.push('🛒 POSSIBLE PURCHASE DRIVERS');
  drivers.forEach(d => md.push(`  • ${d}`));
  md.push(`\n🧠 INTENTIONAL VS UNINTENTIONAL\n${intentional}`);

  sec('ECONOMIC IMPACT');
  md.push(`  💰 Estimated annual loss:   ${riskProfile.estimatedAnnualLossDisplay}`);
  md.push('  💔 Brand equity damage:     To be validated (not measured)');
  md.push('  ⚖️  Enforcement cost:        To be validated (not supplied)');
  md.push('  ✅ ROI of action:           Not calculable - enforcement cost and recovery data not supplied');
  if (riskProfile.exposureScenarios.length) {
    md.push('\nWhat-if sensitivity (arithmetic on the revenue you supplied; NOT an estimate of actual loss):\n');
    md.push(`| Share of revenue diverted | Annual revenue at risk (USD) |
|---------------------------|------------------------------|`);
    riskProfile.exposureScenarios.forEach(s => md.push(`| ${s.leakagePct}% | ${s.display} |`));
  }

  sec('LEGAL & ENFORCEMENT LANDSCAPE');
  md.push(`📜 TRADEMARK STATUS\n${legal.trademark_status}\n`);
  md.push(`🛃 CUSTOMS PROTECTION\n${legal.customs_protection}\n`);
  md.push('⚖️ RECOMMENDED ACTIONS (subject to legal review)');
  legal.jurisdictional_actions.forEach((a, i) => md.push(`  ${i + 1}. ${a}`));

  sec('OSINT EVIDENCE PACKAGE');
  if (evidencePackage.length) {
    md.push(`| ID | Platform | Title | URL | Strength | Retrieved (UTC) | Hash |
|----|----------|-------|-----|----------|-----------------|------|`);
    evidencePackage.forEach(e =>
      md.push(`| ${e.id} | ${cell(e.platform)} | ${cell(e.title.slice(0, 50))}${e.title.length > 50 ? '…' : ''} | ${cell(e.url)} | ${e.evidenceStrength} | ${e.retrievedAt} | ${e.sha256_16} |`)
    );
    md.push('\nSignals per entry:');
    evidencePackage.slice(0, 10).forEach(e => md.push(`  ${e.id}: ${e.signals.join('; ') || 'none'}`));
    md.push('\nNote: entries are SUSPECTED listings. Confirmation requires test purchase and forensic analysis. The hash is a SHA-256 of URL, title, snippet and timestamp (first 16 hex characters).');
  } else {
    md.push('No suspected listings met the evidence threshold in this scan.');
  }
  if (context.length) {
    md.push('\nOther results (context only — NOT evidence of counterfeiting):');
    context.slice(0, 8).forEach(c => md.push(`  • [${c.classification}] ${c.title.slice(0, 70)} — ${c.url}`));
  }

  if (scanLookalikes) {
    sec('LOOKALIKE DOMAINS TO REVIEW');
    if (lookalikes.length) {
      md.push(`| Domain | Resolves to | Note |
|--------|-------------|------|`);
      lookalikes.slice(0, 25).forEach(l => {
        const ip = (l.snippet.match(/resolves to ([0-9.]+)/) || [])[1] || 'n/a';
        md.push(`| ${cell(extractDomain(l.url))} | ${ip} | Owner and content not reviewed |`);
      });
      md.push('\nResolving does not prove abuse (brands often own defensive domains). Check WHOIS owner and page content before any action.');
    } else {
      md.push('No candidate lookalike domains resolved in this scan.');
    }
  }

  sec('COUNTERMEASURE RECOMMENDATIONS');
  md.push('🚨 IMMEDIATE (Week 1-2)');
  countermeasures.immediate.forEach((a, i) => md.push(`${i + 1}. ${a.action}\n   Owner: ${a.owner} | Timeline: ${a.timeline} | Impact: ${a.expected_impact}\n`));
  md.push('🟡 SHORT-TERM (Month 1-3)');
  countermeasures.short_term.forEach((a, i) => md.push(`${i + 1}. ${a.action}\n   Owner: ${a.owner} | Timeline: ${a.timeline} | Impact: ${a.expected_impact}\n`));
  md.push('🟢 LONG-TERM (Month 4-12)');
  countermeasures.long_term.forEach((a, i) => md.push(`${i + 1}. ${a.action}\n   Owner: ${a.owner} | Timeline: ${a.timeline} | Impact: ${a.expected_impact}\n`));

  sec('NETWORK MAP (CO-OCCURRENCE ONLY)');
  if (networkMap.length) {
    md.push('Nodes that surfaced for the same searches. This is NOT proof of a shared operator.\n');
    networkMap.slice(0, 12).forEach(nd => md.push(`  • ${nd.name} [${nd.type}, ${nd.riskLevel}]${nd.connections.length ? ` — also appears with: ${nd.connections.slice(0, 5).join(', ')}` : ''}`));
  } else {
    md.push('No network nodes to map.');
  }

  sec('SEARCH TREND');
  if (trend.source === 'dataforseo' && trend.data.length) {
    md.push(`Combined search interest for "${brand} replica" / "${brand} fake" (DataForSEO / Google Trends, normalized index):`);
    md.push(trend.data.map(v => String(v)).join(', '));
  } else {
    md.push('Search-trend data unavailable. No trend is shown or estimated.');
  }

  sec('CASE STUDIES');
  md.push('No verified enforcement case studies available. Case studies will be added only with permissioned client data, dated enforcement records, and legal approval.');

  sec('CEO SUMMARY', true);
  ceoSummary.forEach((p, i) => md.push(`  ${i + 1}. ${p}`));

  sec('APPENDIX: METHODOLOGY & DATA LIMITATIONS');
  md.push(`📖 METHODOLOGY
Counterfeit-related searches were run for the brand in ${countryName}. Each result was classified (marketplace listing, independent site, social, forum, article, official) and scored from observable signals (counterfeit language, purchase intent, brand name in non-official domains, price vs retail reference, platform risk). Results above the evidence threshold are reported as SUSPECTED listings. The risk score blends a static category prior with observed evidence; weights depend on sample size.

📡 DATA SOURCES
• Search results: SerpAPI / ScraperAPI / Serper (Google redirect links filtered, duplicates merged)
• Keyword metrics: ${kwSource === 'dataforseo' ? 'DataForSEO (live)' : 'unavailable'}
• Trend data: ${trend.source === 'dataforseo' ? 'DataForSEO Google Trends (live)' : 'unavailable'}
• Lookalike domains: DNS resolution of brand-name permutations${scanLookalikes ? '' : ' (not run)'}
• Scan retrieved at: ${osint[0]?.timestamp || new Date().toISOString()}

⚠️ DATA LIMITATIONS`);
  limitations.forEach((d, i) => md.push(`  ${i + 1}. ${d}`));
  md.push('\n† = AI-written figure not found in the scan facts; treat as unverified.');

  md.push(`
${LINE}
⚠️ DISCLAIMER
${LINE}
This report is for informational and brand protection purposes only.
Listings are SUSPECTED based on search-result signals and are not confirmed
counterfeit unless verified by test purchase. The risk score is a heuristic.
What-if figures are arithmetic on supplied inputs, not verified losses.
This report does not constitute legal advice. Consult qualified IP attorneys
before initiating enforcement actions.
${LINE}
Generated by MusePRO Brand Protection Intelligence Division.
${LINE}
`);

  const markdown = md.join('\n');

  // ── 6. RESULT ─────────────────────────────────────────────────────────────
  const result: BrandProtectionResult = {
    brand,
    category,
    country,
    type: 'brand_protection',
    niche: `${brand} — ${category}`,
    data: {
      headline,
      threat_summary: threatSummary,
      top_3_hotspots: hotspots,
      vulnerability_analysis: {
        most_targeted_products: products,
        price_undercut_analysis: riskProfile.priceUndercutRange,
        channel_vulnerability: channelText,
      },
      counterfeiter_profile: { keyword_patterns: keywordPatterns, behavioral_indicators: indicators, typical_operation: typicalOperation },
      consumer_insights: { purchase_drivers: drivers, intentional_vs_unintentional: intentional, ai_shopping_trend: 'Not measured in this scan.' },
      economic_impact: {
        lost_sales: riskProfile.estimatedAnnualLossDisplay,
        brand_equity_damage: 'To be validated',
        enforcement_cost: 'To be validated',
        total_annual_impact: 'Not calculable - no verified loss data',
        roi_of_action: 'Not calculable - enforcement cost and recovery data not supplied',
        what_if_scenarios: riskProfile.exposureScenarios,
      },
      legal_landscape: legal,
      evidence_package: evidencePackage,
      countermeasures,
      case_studies: [],
      ceo_summary: ceoSummary,
      data_limitations: limitations,
      riskProfile,
      osintFindings: findings.slice(0, 60),
      platformDistribution: platformDist,
      keywordAnalysis: keywordAnalysis.slice(0, 15),
      networkMap,
      recommendations,
      lookalikeDomains: lookalikes,
    },
    markdown,
    trend_summary: threatSummary,
    trendSource: trend.source,
    chart_data: {
      trend_12m: trend.data.slice(0, 12).map((v, i) => ({ month: `M${i + 1}`, value: v })),
      platform_distribution: platformDist.map(p => ({ platform: p.platform, count: p.findingsCount })),
      risk_score: riskProfile.riskScore,
    },
    metadata: {
      version: VERSION,
      scanned: st.scanned,
      suspected: st.suspected,
      strong: st.strong,
      lookalikes: st.lookalikes,
      confidence: riskProfile.confidence,
      keywordMetricsSource: kwSource,
      trendSource: trend.source,
      aiOk,
      flaggedClaims: flagged,
      degraded,
      revenueProvided: !!revenue,
    },
  };

  cacheService.set(cacheKey, result, degraded ? CACHE_TTL_DEGRADED : CACHE_TTL_OK);
  return result;
}
