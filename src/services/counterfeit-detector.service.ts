// src/services/counterfeit-detector.service.ts - v3.0 - Evidence-based risk profile
// Counterfeit risk scoring and analysis (deterministic — no AI, no random numbers)
// ═══════════════════════════════════════════════════════════════════════════
// v3.0 CHANGES (over v2.0):
//   (1) Risk score = category PRIOR + OBSERVED evidence (weights depend on how
//       much was actually scanned) instead of "prior + 0.5 per result".
//       Includes a confidence level and a score breakdown.
//   (2) "Counterfeit rate" is no longer category riskScore / 10 (that was not a
//       rate). It is now the share of sampled COMMERCIAL results that show
//       counterfeit signals — labelled as a sample rate, null if sample < 8.
//   (3) Annual loss is no longer "revenue x fake rate". Without a stated
//       assumption it is NOT calculable; we give a what-if sensitivity table.
//   (4) Price undercut is MEASURED from priced suspected listings against a
//       retail reference price you supply — no hard-coded "40-70%".
//   (5) Targeted products come from suspected listings (own score each),
//       not one identical score for every product.
//   (6) Network map links platforms/sites that surfaced for the same searches
//       (co-occurrence only — not proof of a shared operator).
//   (7) Recommendations no longer say "verified"; they name the platform's
//       real IP-reporting channel and cover lookalike domains.
// ═══════════════════════════════════════════════════════════════════════════

import { OSINTFinding, KeywordAnalysis, FindingClass, extractDomain } from './osint.service';
import { getRiskScore, HIGH_RISK_CATEGORIES } from '../data/counterfeit-keywords';

export interface ExposureScenario {
  leakagePct: number; // what-if share of revenue diverted
  annualRevenueAtRisk: number; // USD
  display: string;
}

export interface CounterfeitRiskProfile {
  threatLevel: 'Critical' | 'High' | 'Medium' | 'Low';
  riskScore: number; // 0-100, clamped
  counterfeitRate: number | null; // % of sampled commercial results with counterfeit signals; null if sample too small
  estimatedAnnualLoss: number | null; // only when an explicit assumption is supplied
  estimatedAnnualLossDisplay: string;
  topTargetedProducts: Array<{ product: string; riskScore: number }>;
  priceUndercutRange: string;
  isModeled: boolean; // risk score is a heuristic model — report must say so
  // v3.0
  confidence: 'High' | 'Medium' | 'Low';
  scoreBreakdown: { categoryPrior: number; evidenceScore: number; weights: { prior: number; evidence: number } };
  counterfeitRateBasis: string;
  exposureScenarios: ExposureScenario[];
  undercut: { count: number; minPct: number | null; medianPct: number | null; maxPct: number | null };
  stats: { scanned: number; commercial: number; suspected: number; strong: number; moderate: number; weak: number; platforms: number; lookalikes: number };
}

export interface CounterfeitNetworkNode {
  type: 'Account' | 'Platform' | 'Payment' | 'Shipping';
  name: string;
  platform: string;
  riskLevel: string;
  connections: string[]; // names of nodes that surfaced for the same search keyword (co-occurrence)
}

export interface RiskOptions {
  retailPrice?: number; // reference retail price, LOCAL currency (same currency as listing prices)
  assumedLeakagePct?: number; // explicit assumption: % of revenue diverted (turns what-if into a stated estimate)
}

const SELLABLE: FindingClass[] = ['listing', 'seller_site', 'social'];

function clampScore(score: number, max: number = 100): number {
  if (isNaN(score)) return 0;
  if (score < 0) return 0;
  if (score > max) return max;
  return Math.round(score);
}

// Round to 2 significant figures — avoids fake precision like $4,809,255
function roundSig(n: number, sig = 2): number {
  if (!isFinite(n) || n === 0) return 0;
  const p = Math.pow(10, Math.floor(Math.log10(Math.abs(n))) - (sig - 1));
  return Math.round(n / p) * p;
}

function usd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n)}`;
}

const median = (arr: number[]): number => {
  const s = arr.slice().sort((a, b) => a - b);
  const i = (s.length - 1) / 2;
  return (s[Math.floor(i)] + s[Math.ceil(i)]) / 2;
};

// ✅ Generate Counterfeit Risk Profile
export async function generateCounterfeitRiskProfile(
  brand: string,
  category: string,
  country: string,
  findings: OSINTFinding[],
  keywords: KeywordAnalysis[],
  brandAnnualRevenue?: number | null, // USD
  options: RiskOptions = {}
): Promise<CounterfeitRiskProfile> {
  // ── Category prior (static knowledge) ────────────────────────────────────
  const prior = clampScore(getRiskScore(brand, category));

  // ── Observed evidence ────────────────────────────────────────────────────
  const scannedFindings = findings.filter(f => f.classification !== 'lookalike_domain');
  const commercial = findings.filter(f => SELLABLE.includes(f.classification));
  const suspected = commercial.filter(f => f.suspected);
  const strong = suspected.filter(f => f.evidenceStrength === 'Strong').length;
  const moderate = suspected.filter(f => f.evidenceStrength === 'Moderate').length;
  const weak = suspected.length - strong - moderate;
  const lookalikes = findings.filter(f => f.classification === 'lookalike_domain').length;
  const platformCount = new Set(suspected.map(f => f.platform)).size;
  const hostCount = new Set(scannedFindings.map(f => extractDomain(f.url))).size;
  const scanned = scannedFindings.length;

  const evidenceScore = clampScore(strong * 10 + moderate * 4 + weak * 2 + platformCount * 4 + Math.min(lookalikes, 5) * 2);

  const weights = scanned >= 10 ? { prior: 0.3, evidence: 0.7 } : scanned > 0 ? { prior: 0.6, evidence: 0.4 } : { prior: 1, evidence: 0 };
  const riskScore = clampScore(prior * weights.prior + evidenceScore * weights.evidence, 100);

  const threatLevel: CounterfeitRiskProfile['threatLevel'] =
    riskScore >= 85 ? 'Critical' : riskScore >= 70 ? 'High' : riskScore >= 50 ? 'Medium' : 'Low';

  const confidence: CounterfeitRiskProfile['confidence'] = scanned >= 30 && hostCount >= 10 ? 'High' : scanned >= 10 ? 'Medium' : 'Low';

  // ── Sample rate (NOT a market-wide counterfeit rate) ─────────────────────
  const counterfeitRate = commercial.length >= 8 ? Number(((suspected.length / commercial.length) * 100).toFixed(1)) : null;
  const counterfeitRateBasis =
    counterfeitRate !== null
      ? `${suspected.length} of ${commercial.length} sampled commercial results show counterfeit signals (sample rate, not a market-wide rate)`
      : `Sample too small (${commercial.length} commercial results; minimum 8) — rate not calculated`;

  // ── Price undercut (measured against your retail reference) ──────────────
  const undercutPcts: number[] = [];
  if (options.retailPrice && options.retailPrice > 0) {
    suspected.forEach(f => {
      if (f.price !== null && f.price < options.retailPrice!) undercutPcts.push(Math.round((1 - f.price / options.retailPrice!) * 100));
    });
  }
  const undercut = {
    count: undercutPcts.length,
    minPct: undercutPcts.length ? Math.min(...undercutPcts) : null,
    medianPct: undercutPcts.length ? Math.round(median(undercutPcts)) : null,
    maxPct: undercutPcts.length ? Math.max(...undercutPcts) : null,
  };
  const priceUndercutRange =
    undercutPcts.length >= 3
      ? `${undercut.minPct}%–${undercut.maxPct}% below the retail reference (median ${undercut.medianPct}%, n=${undercut.count} priced suspected listings)`
      : options.retailPrice
      ? `Not measured — only ${undercutPcts.length} priced suspected listing(s) found (minimum 3)`
      : 'Not measured — provide the brand retail reference price to compare against listing prices';

  // ── Loss: what-if table; stated estimate only with an explicit assumption ─
  const exposureScenarios: ExposureScenario[] = [];
  let estimatedAnnualLoss: number | null = null;
  let estimatedAnnualLossDisplay = 'Not calculable - Brand revenue not supplied';
  if (brandAnnualRevenue && brandAnnualRevenue > 0) {
    [1, 3, 5].forEach(pct => {
      const v = roundSig((brandAnnualRevenue * pct) / 100);
      exposureScenarios.push({ leakagePct: pct, annualRevenueAtRisk: v, display: `${usd(v)} if ${pct}% of revenue were diverted (what-if)` });
    });
    if (options.assumedLeakagePct && options.assumedLeakagePct > 0) {
      estimatedAnnualLoss = roundSig((brandAnnualRevenue * options.assumedLeakagePct) / 100);
      estimatedAnnualLossDisplay = `${usd(estimatedAnnualLoss)} (stated assumption: ${options.assumedLeakagePct}% of revenue diverted — not a verified loss)`;
    } else {
      estimatedAnnualLossDisplay = 'Not calculable - no verified loss data (see what-if table)';
    }
  }

  // ── Targeted products: suspected listings that mention the brand ─────────
  const topTargetedProducts: Array<{ product: string; riskScore: number }> = [];
  const seenProducts = new Set<string>();
  for (const f of suspected) {
    if (topTargetedProducts.length >= 5) break;
    if (!f.title || !f.title.toLowerCase().includes(brand.toLowerCase())) continue;
    const cleanTitle = f.title.slice(0, 80);
    const key = cleanTitle.toLowerCase();
    if (seenProducts.has(key)) continue;
    seenProducts.add(key);
    topTargetedProducts.push({ product: cleanTitle, riskScore: f.suspicionScore });
  }

  // keywords param kept for API compatibility (metrics are reported separately)
  void keywords;
  void country;
  void category;
  // Category label match is only informational
  void HIGH_RISK_CATEGORIES;

  return {
    threatLevel,
    riskScore,
    counterfeitRate,
    estimatedAnnualLoss,
    estimatedAnnualLossDisplay,
    topTargetedProducts,
    priceUndercutRange,
    isModeled: true,
    confidence,
    scoreBreakdown: { categoryPrior: prior, evidenceScore, weights },
    counterfeitRateBasis,
    exposureScenarios,
    undercut,
    stats: { scanned, commercial: commercial.length, suspected: suspected.length, strong, moderate, weak, platforms: platformCount, lookalikes },
  };
}

// ✅ Network map: platforms and sites that surfaced for the SAME searches (co-occurrence only)
export async function generateNetworkMap(findings: OSINTFinding[]): Promise<CounterfeitNetworkNode[]> {
  const suspected = findings.filter(f => f.suspected);
  const nodes = new Map<string, CounterfeitNetworkNode>();

  for (const f of suspected.slice(0, 40)) {
    if (!f.platform || f.url.includes('google.com/goto')) continue;
    const domain = extractDomain(f.url);
    const isPlatform = f.platform !== 'Web' && f.classification !== 'seller_site';
    const name = isPlatform ? f.platform : domain;
    if (!name || name === 'unknown') continue;
    if (!nodes.has(name)) {
      nodes.set(name, { type: isPlatform ? 'Platform' : 'Account', name, platform: f.platform, riskLevel: f.riskLevel, connections: [] });
    }
  }

  // connect nodes that appear for the same keyword
  const byKeyword = new Map<string, Set<string>>();
  for (const f of suspected) {
    const domain = extractDomain(f.url);
    const name = f.platform !== 'Web' && f.classification !== 'seller_site' ? f.platform : domain;
    if (!nodes.has(name)) continue;
    f.matchedKeywords.forEach(k => {
      const set = byKeyword.get(k) || new Set<string>();
      set.add(name);
      byKeyword.set(k, set);
    });
  }
  byKeyword.forEach(set => {
    const arr = Array.from(set);
    arr.forEach(a => {
      const node = nodes.get(a)!;
      arr.forEach(b => {
        if (a !== b && !node.connections.includes(b)) node.connections.push(b);
      });
    });
  });

  return Array.from(nodes.values());
}

// Real, well-known IP reporting channels (process names can change — verify before filing)
const CHANNEL_HINTS: Array<[RegExp, string]> = [
  [/ebay/i, 'eBay VeRO (rights-owner reporting)'],
  [/amazon/i, 'Amazon Brand Registry (report a violation)'],
  [/ali(express|baba)/i, 'Alibaba / AliExpress IP Protection Platform (IPP)'],
  [/instagram|facebook|meta/i, 'Meta brand-rights / IP reporting forms'],
  [/tiktok/i, 'TikTok IP infringement report form'],
  [/etsy/i, 'Etsy IP infringement reporting'],
  [/telegram/i, 'Telegram abuse reporting (limited effectiveness)'],
];

const channelFor = (platform: string): string => CHANNEL_HINTS.find(([re]) => re.test(platform))?.[1] || "the platform's own IP / counterfeit reporting form";

// ✅ Enforcement recommendations (suspected, never "verified")
export async function generateEnforcementRecommendations(
  brand: string,
  riskProfile: CounterfeitRiskProfile,
  findings: OSINTFinding[]
): Promise<{ immediate: string[]; shortTerm: string[]; longTerm: string[] }> {
  const suspected = findings.filter(f => f.suspected);
  const strongCount = suspected.filter(f => f.evidenceStrength === 'Strong').length;
  const lookalikes = findings.filter(f => f.classification === 'lookalike_domain');

  const byPlatform = new Map<string, number>();
  suspected.forEach(f => byPlatform.set(f.platform, (byPlatform.get(f.platform) || 0) + 1));
  const topPlatforms = Array.from(byPlatform.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3);

  const immediate: string[] = [];
  topPlatforms.forEach(([platform, n]) => {
    immediate.push(`Review ${n} suspected listing${n === 1 ? '' : 's'} on ${platform} and report confirmed infringements via ${channelFor(platform)} (your legal/brand team should confirm each is not authorized first)`);
  });
  if (strongCount > 0) immediate.push(`Prioritise ${strongCount} listing${strongCount === 1 ? '' : 's'} that use explicit counterfeit language (strongest evidence in this scan)`);
  if (lookalikes.length > 0) immediate.push(`Review ${lookalikes.length} lookalike domain${lookalikes.length === 1 ? '' : 's'} that resolve (check WHOIS owner and page content; registrar abuse report or UDRP only after legal review)`);
  if (suspected.length > 0) immediate.push(`Preserve evidence for ${suspected.length} suspected URL${suspected.length === 1 ? '' : 's'} (screenshots/archive copies in addition to the timestamps and hashes in this report)`);
  if (suspected.length === 0) immediate.push('No suspected listings found in this scan - expand keyword coverage (product names, model numbers) and re-scan before enforcement');

  const shortTerm = [
    `Verify ${brand} trademark registration in each key market via the official registry (do not assume it is active)`,
    'Make test purchases from the highest-risk sellers to confirm counterfeit status before any notice or legal step',
    'Consider customs recordation of your IP after legal review',
    `Deploy weekly keyword monitoring for ${brand} counterfeit terms`,
  ];

  const longTerm = [
    'Build a continuous OSINT monitoring workflow with an authorized-seller allow-list',
    'Run a customer education campaign on how to verify authenticity (with approved messaging)',
    'Review platform accountability options with IP counsel in key markets',
  ];

  void riskProfile;
  return { immediate, shortTerm, longTerm };
}
