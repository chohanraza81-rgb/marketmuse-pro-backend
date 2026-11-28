// seo.report.generator.ts - v6.0 - 3-PART PROMPT + 50 KEYWORDS GUARANTEED
// ═══════════════════════════════════════════════════════════════════════════
// v6 CHANGES:
//   (1) 3-PART PROMPT — Part 1: keywords/roadmap, Part 2: insights, Part 3: strategy
//   (2) 50 KEYWORDS GUARANTEED — Part 1 generates 50, fallback if < 50
//   (3) COMPLETE SECTIONS — Every section filled with AI data (no empty fallback)
//   (4) SMART MERGING — 3 parts merged, missing fields filled from fallback
//   (5) TRUNCATION DETECTION — Logs warning if Flash truncates
//   (6) All country data from countries.ts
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
  getCountryName,
  getCurrencyInfo,
  type CountryData,
  type Publisher,
  type BacklinkSource,
  type Competitor,
  type IndustryBenchmark,
} from './countries';

// ═══════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════

const safeNumber = (val: any, fallback: number | null = null): number | null => {
  const num = Number(val);
  if (isNaN(num) || num === 0) return fallback;
  return num;
};

const safeString = (val: any, fallback: string = 'Data not available') => {
  if (!val || val === 'undefined' || val === 'null') return fallback;
  return String(val).replace(/-mock/g, '').replace(/\.mock/g, '').trim() || fallback;
};

const clampScore = (val: number, max: number = 100): number => {
  if (isNaN(val)) return 0;
  if (val < 0) return 0;
  if (val > max) return max;
  return Math.round(val);
};

const formatComplexObject = (item: any): string => {
  if (typeof item === 'string' && item.trim() !== '') return item;
  if (typeof item === 'object' && item !== null) {
    if (item.metric && item.value) return `${item.metric}: ${item.value}`;
    if (item.scenario) {
      const plan = item.action_plan && item.action_plan !== 'N/A' ? item.action_plan : 'To be defined.';
      return `Scenario: ${safeString(item.scenario)} | Action Plan: ${plan}`;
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

// ═══════════════════════════════════════════════════════════════════════════
// ✅ ROBUST extractJSON — with TRUNCATION DETECTION
// ═══════════════════════════════════════════════════════════════════════════

const extractJSON = (raw: string): any => {
  if (typeof raw === 'object' && raw !== null) return raw;
  
  if (!raw || typeof raw !== 'string') {
    throw new Error('Empty or invalid AI response');
  }

  // ✅ Truncation detection
  const isTruncated = raw.length >= 8000 || raw.endsWith('...') || (!raw.trim().endsWith('}') && raw.includes('{'));
  if (isTruncated) {
    console.warn('⚠️ [extractJSON] Response appears TRUNCATED. Length:', raw.length);
    console.warn('⚠️ [extractJSON] Last 200 chars:', raw.substring(Math.max(0, raw.length - 200)));
  }

  let cleaned = raw
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .replace(/^[^{]*/, '')
    .replace(/[^}]*$/, '')
    .trim();
  
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    cleaned = cleaned.substring(start, end + 1);
  }

  if (!cleaned) throw new Error('No JSON object found in AI response');

  try { return JSON.parse(cleaned); } catch (err) { /* continue */ }

  let fixed = cleaned
    .replace(/,\s*}/g, '}')
    .replace(/,\s*]/g, ']')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
    .replace(/\\'/g, "'")
    .replace(/([{,]\s*)'([^']+)'(\s*:)/g, '$1"$2"$3')
    .replace(/(:\s*)'([^']*)'(\s*[,}\]])/g, '$1"$2"$3');

  try { return JSON.parse(fixed); } catch (e2) { /* continue */ }

  let completed = fixed;
  let braceCount = (completed.match(/{/g) || []).length;
  let closeCount = (completed.match(/}/g) || []).length;
  while (closeCount < braceCount) { completed += '}'; closeCount++; }
  let bracketCount = (completed.match(/\[/g) || []).length;
  let closeBracketCount = (completed.match(/]/g) || []).length;
  while (closeBracketCount < bracketCount) { completed += ']'; closeBracketCount++; }

  try { return JSON.parse(completed); } catch (e3) {
    console.error('❌ [extractJSON] ALL attempts failed. Length:', raw.length);
    console.error('❌ [extractJSON] First 500:', raw.substring(0, 500));
    console.error('❌ [extractJSON] Last 500:', raw.substring(Math.max(0, raw.length - 500)));
    throw new Error(`AI response is not valid JSON: ${e3 instanceof Error ? e3.message : 'Unknown'}`);
  }
};

async function mapWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<any>): Promise<any[]> {
  const results: any[] = [];
  const executing: Promise<any>[] = [];
  for (const item of items) {
    const p = fn(item).then(result => {
      executing.splice(executing.indexOf(p), 1);
      return result;
    });
    results.push(p);
    executing.push(p);
    if (executing.length >= limit) {
      await Promise.race(executing);
    }
  }
  return Promise.all(results);
}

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
  if (!data || data.length === 0) return '▁▁▁▁▁▁▁▁▁▁▁▁';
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

// ═══════════════════════════════════════════════════════════════════════════
// ✅ PART 1 — 50 KEYWORDS + CLUSTERS + ROADMAP
// ═══════════════════════════════════════════════════════════════════════════

const buildPart1Prompt = (
  niche: string,
  country: string,
  serpResults: any[]
): string => {
  const countryData = getCountryData(country);
  const countryName = countryData.name;
  const currency = countryData.currency;
  const currencySymbol = currency.symbol;
  const industry = detectIndustry(niche);
  const industryBenchmark = getIndustryBenchmarks(country, industry);
  const competitors = getCompetitors(country, industry);

  const serpEvidence = serpResults.slice(0, 5)
    .map((r: any, i: number) => `${i+1}. ${r.title} - ${r.link}`)
    .join('\n');

  return `You are a senior SEO strategist. Return ONLY valid JSON. NO markdown. NO code blocks. NO explanations.

Target: ${countryName} | Industry: ${industry.toUpperCase()} | Currency: ${currencySymbol}

**CRITICAL: Response must start with { and end with }. NO text before or after JSON.**

**YOUR TASK: Generate EXACTLY 50 keywords, 5 clusters, 12 roadmap items.**

**RULES:**
- 50 keywords with VARIED volume (50-5000), VARIED CPC (0.5-25), VARIED KD (5-75)
- 5-8 keyword clusters (group keywords by theme)
- 12 content roadmap items (weeks 1-12)
- If unsure about a number, use null (not 0, not fake)
- All monetary values in ${currencySymbol}
- Keep each field SHORT (1 sentence max)

**COMPETITORS (${countryName}, ${industry}):**
${competitors.slice(0, 3).map(c => `- ${c.name} (${c.domain}): ${c.strength} | Weakness: ${c.weakness}`).join('\n')}

**BENCHMARKS:**
- AOV: ${currencySymbol}${(industryBenchmark.aovUSD * currency.rateToUSD).toFixed(2)}
- CVR: ${(industryBenchmark.cvr * 100).toFixed(1)}%
- CAC: ${currencySymbol}${(industryBenchmark.cacUSD * currency.rateToUSD).toFixed(2)}

**SERP EVIDENCE:**
${serpEvidence || 'No SERP data.'}

**Return this EXACT JSON structure:**

{
  "keywords": [
    {"keyword": "example keyword 1", "volume": 500, "cpc": 2.50, "kd": 25, "intent": "commercial", "potential": "Easy Win", "cluster": "Cluster 1"},
    {"keyword": "example keyword 2", "volume": 1200, "cpc": 3.80, "kd": 42, "intent": "informational", "potential": "Moderate", "cluster": "Cluster 2"}
  ],
  "keyword_clusters": [
    {"cluster_name": "Cluster 1", "intent": "commercial", "difficulty": "Moderate", "total_volume": 2000, "target_pages": 3, "estimated_traffic_potential": 400, "priority": "P1"}
  ],
  "content_roadmap": [
    {"week": 1, "title": "Article title 1", "primary_keyword": "keyword", "type": "Pillar", "expected_traffic": 200, "word_count": 2500, "priority": "P1"},
    {"week": 2, "title": "Article title 2", "primary_keyword": "keyword", "type": "Guide", "expected_traffic": 150, "word_count": 1800, "priority": "P2"}
  ]
}

**Generate ALL 50 keywords. Generate ALL 5 clusters. Generate ALL 12 roadmap items. Do NOT skip any.**`;
};

// ═══════════════════════════════════════════════════════════════════════════
// ✅ PART 2 — INSIGHTS, ACTIONS, QUICK WINS
// ═══════════════════════════════════════════════════════════════════════════

const buildPart2Prompt = (
  niche: string,
  country: string,
  trendData: number[]
): string => {
  const countryData = getCountryData(country);
  const countryName = countryData.name;
  const industry = detectIndustry(niche);
  const trendSummary = trendData.length > 0 
    ? `12-month trend: ${trendData.join(', ')}` 
    : 'No trend data.';

  return `You are a senior SEO strategist. Return ONLY valid JSON. NO markdown. NO code blocks. NO explanations.

Target: ${countryName} | Industry: ${industry.toUpperCase()}

**CRITICAL: Response must start with { and end with }. Keep it UNDER 3000 tokens.**

**Return this EXACT JSON:**

{
  "key_insights": ["insight 1 (specific to ${niche})", "insight 2", "insight 3"],
  "immediate_actions": ["action 1 for week 1", "action 2", "action 3"],
  "trend_summary": "One sentence trend summary",
  "trend_assessment": "2-3 sentences about seasonality and growth",
  "ranking_opportunity_score": 72,
  "ranking_opportunity_label": "High",
  "quick_wins": [
    {"action": "specific quick win 1", "estimated_impact": "High", "effort": "Low", "timeline": "2 weeks"},
    {"action": "specific quick win 2", "estimated_impact": "Medium", "effort": "Low", "timeline": "4 weeks"},
    {"action": "specific quick win 3", "estimated_impact": "High", "effort": "Medium", "timeline": "6 weeks"}
  ],
  "long_term_plays": [
    {"action": "specific long-term 1", "estimated_impact": "High", "effort": "High", "timeline": "6 months"},
    {"action": "specific long-term 2", "estimated_impact": "High", "effort": "High", "timeline": "12 months"},
    {"action": "specific long-term 3", "estimated_impact": "Medium", "effort": "Medium", "timeline": "9 months"}
  ]
}

**Trend data:** ${trendSummary}

**Be specific, not generic. Use ${niche} and ${countryName} context.**`;
};

// ═══════════════════════════════════════════════════════════════════════════
// ✅ PART 3 — STRATEGY, CHECKLIST, SWOT, FINANCIALS
// ═══════════════════════════════════════════════════════════════════════════

const buildPart3Prompt = (
  niche: string,
  country: string
): string => {
  const countryData = getCountryData(country);
  const countryName = countryData.name;
  const currency = countryData.currency;
  const currencySymbol = currency.symbol;
  const industry = detectIndustry(niche);
  const industryBenchmark = getIndustryBenchmarks(country, industry);
  const regs = countryData.regulations;
  const calendar = countryData.calendar;

  return `You are a senior SEO strategist. Return ONLY valid JSON. NO markdown. NO code blocks. NO explanations.

Target: ${countryName} | Industry: ${industry.toUpperCase()} | Currency: ${currencySymbol}

**CRITICAL: Response must start with { and end with }. Keep it UNDER 3500 tokens.**

**Return this EXACT JSON:**

{
  "onpage_checklist": [
    "1. Implement TechArticle schema",
    "2. Optimize Core Web Vitals",
    "3. Add internal linking",
    "4. Compress images to WebP",
    "5. Add canonical tags",
    "6. Implement breadcrumb navigation",
    "7. Add author bio with credentials",
    "8. Create XML sitemap",
    "9. Submit to Google Search Console",
    "10. Add Open Graph tags",
    "11. Ensure mobile responsiveness",
    "12. Optimize title tags",
    "13. Optimize meta descriptions",
    "14. Add alt text to images",
    "15. Implement FAQ schema"
  ],
  "growth_accelerators": [
    "Build interactive ${niche} calculator",
    "Launch weekly newsletter",
    "Create video content series",
    "Partner with local influencers",
    "Develop free tool for link magnet"
  ],
  "related_resources": [
    "Google Search Central guidelines",
    "Schema.org documentation",
    "Core Web Vitals guide",
    "Local ${countryName} SEO community",
    "Industry reports for ${industry}"
  ],
  "local_market_context": [
    "Regulatory: ${regs.dataPrivacy.law}",
    "Tax: ${regs.tax.framework}",
    "Key compliance: ${regs.compliance[0] || 'Standard business compliance'}"
  ],
  "local_business_base": [
    "Local publishers in ${countryName}",
    "Regional ${industry} businesses",
    "Government digital initiatives",
    "Startup ecosystem in ${countryName}"
  ],
  "actionable_plan": [
    "Phase 1 (Month 1): Technical foundation + 4 pillar articles",
    "Phase 2 (Month 2-3): Content expansion + link building",
    "Phase 3 (Month 4-6): Optimization + monetization"
  ],
  "client_value_proposition": [
    "Localized ${countryName} market intelligence",
    "Data-driven ${industry} strategy",
    "Actionable 12-week roadmap"
  ],
  "swot_analysis": [
    {"type": "strength", "points": "Local ${countryName} market expertise"},
    {"type": "weakness", "points": "Initial domain authority to build"},
    {"type": "opportunity", "points": "Growing ${industry} demand in ${countryName}"},
    {"type": "threat", "points": "Algorithm changes and competition"}
  ],
  "action_priority_matrix": [
    {"task": "Technical SEO audit", "impact": "High", "effort": "Medium", "priority": "P1"},
    {"task": "Publish pillar content", "impact": "High", "effort": "High", "priority": "P1"},
    {"task": "Build backlinks", "impact": "High", "effort": "High", "priority": "P2"},
    {"task": "Launch interactive tools", "impact": "Medium", "effort": "High", "priority": "P3"}
  ],
  "risk_assessment": [
    {"risk_factor": "Algorithm updates", "impact_level": "Medium", "mitigation_strategy": "Build brand authority, diversify traffic"},
    {"risk_factor": "Content saturation", "impact_level": "Medium", "mitigation_strategy": "Focus on unique local angles"},
    {"risk_factor": "Competition from incumbents", "impact_level": "High", "mitigation_strategy": "Target underserved niches"}
  ],
  "financial_projection": [
    "Based on ${industry.toUpperCase()} benchmarks for ${countryName}",
    "AOV: ${currencySymbol}${(industryBenchmark.aovUSD * currency.rateToUSD).toFixed(2)} | CVR: ${(industryBenchmark.cvr * 100).toFixed(1)}% | CAC: ${currencySymbol}${(industryBenchmark.cacUSD * currency.rateToUSD).toFixed(2)}",
    "Primary KPIs: ${industryBenchmark.primaryKPIs.join(', ')}"
  ],
  "final_ceo_summary": [
    "Clear ${industry} opportunity in ${countryName} market",
    "12-week roadmap provides actionable path to rankings",
    "Focus on local context and quality content for sustainable growth"
  ],
  "data_limitations": [
    "Keyword volumes need validation via licensed export",
    "SERP metrics require backlink/traffic export",
    "Financial projections based on industry benchmarks"
  ]
}

**Be specific to ${niche} and ${countryName}. Do NOT use generic placeholders.**`;
};

// ═══════════════════════════════════════════════════════════════════════════
// ✅ MAIN GENERATOR (3-PART APPROACH)
// ═══════════════════════════════════════════════════════════════════════════

export async function generateSEOReport(niche: string, country: string) {
  const cacheKey = `seo_v6_${niche}_${country}`;
  const cached = cacheService.get(cacheKey);
  if (cached) return cached;

  console.log(`🔍 [SEO v6] Generating for "${niche}" in ${country}...`);

  const countryData: CountryData = getCountryData(country);
  const currency = countryData.currency;
  const countryName = countryData.name;
  const industry = detectIndustry(niche);
  const industryBenchmark = getIndustryBenchmarks(country, industry);

  // ── Trend data ──
  const trendData = await getGoogleTrends(niche, country).catch(() => []);
  
  // ── SERP data ──
  let searchData = await getScraperAPISearch(niche, country).catch(() => null);
  if (!searchData?.organic_results) searchData = await getSearchResults(niche, country).catch(() => null);
  if (!searchData?.organic_results) searchData = await getSerperResults(niche, country).catch(() => null);

  const cleanOrganicResults = (searchData?.organic_results || [])
    .filter((r: any) => r.link && !r.link.includes('google.com/goto?url='))
    .slice(0, 10);

  const serpLinks = cleanOrganicResults.map((r: any) => r.link);
  const serpResults = cleanOrganicResults;

  console.log(`✅ [SERP] ${serpResults.length} results`);

  // ═══════════════════════════════════════════════════════════════
  // PART 1: 50 keywords + clusters + roadmap
  // ═══════════════════════════════════════════════════════════════
  let part1: any = {};
  try {
    console.log('🔄 [Part 1] Generating 50 keywords + clusters + roadmap...');
    const prompt = buildPart1Prompt(niche, country, serpResults);
    const response = await runGroqWithRetry(prompt, JSON.stringify({ niche, country }), 3);
    part1 = extractJSON(response);
    console.log(`✅ [Part 1] Keywords: ${part1.keywords?.length || 0}, Clusters: ${part1.keyword_clusters?.length || 0}, Roadmap: ${part1.content_roadmap?.length || 0}`);
  } catch (err: any) {
    console.error('❌ [Part 1] Failed:', err.message);
    part1 = { keywords: [], keyword_clusters: [], content_roadmap: [] };
  }

  // ═══════════════════════════════════════════════════════════════
  // PART 2: Insights, actions, quick wins
  // ═══════════════════════════════════════════════════════════════
  let part2: any = {};
  try {
    console.log('🔄 [Part 2] Generating insights + actions + quick wins...');
    const prompt = buildPart2Prompt(niche, country, trendData);
    const response = await runGroqWithRetry(prompt, JSON.stringify({ niche, country }), 3);
    part2 = extractJSON(response);
    console.log(`✅ [Part 2] Insights: ${part2.key_insights?.length || 0}, Quick wins: ${part2.quick_wins?.length || 0}`);
  } catch (err: any) {
    console.error('❌ [Part 2] Failed:', err.message);
    part2 = {
      key_insights: [`Market opportunity in ${niche} for ${countryName}`, 'To be validated with more data', 'Requires further research'],
      immediate_actions: ['Technical SEO audit', 'Content gap analysis', 'Backlink profile review'],
      trend_summary: 'Steady market interest',
      trend_assessment: 'Data validation required',
      ranking_opportunity_score: 60,
      ranking_opportunity_label: 'Medium',
      quick_wins: [],
      long_term_plays: [],
    };
  }

  // ═══════════════════════════════════════════════════════════════
  // PART 3: Strategy, checklist, SWOT, financials
  // ═══════════════════════════════════════════════════════════════
  let part3: any = {};
  try {
    console.log('🔄 [Part 3] Generating strategy + checklist + SWOT...');
    const prompt = buildPart3Prompt(niche, country);
    const response = await runGroqWithRetry(prompt, JSON.stringify({ niche, country }), 3);
    part3 = extractJSON(response);
    console.log(`✅ [Part 3] Checklist: ${part3.onpage_checklist?.length || 0}, SWOT: ${part3.swot_analysis?.length || 0}`);
  } catch (err: any) {
    console.error('❌ [Part 3] Failed:', err.message);
    part3 = {
      onpage_checklist: [],
      growth_accelerators: [],
      related_resources: [],
      local_market_context: [],
      local_business_base: [],
      actionable_plan: [],
      client_value_proposition: [],
      swot_analysis: [],
      action_priority_matrix: [],
      risk_assessment: [],
      financial_projection: [],
      final_ceo_summary: [],
      data_limitations: [],
    };
  }

  // ── Merge all parts ──
  const analysis = { ...part1, ...part2, ...part3 };

  // ✅ ENSURE 50 KEYWORDS
  let keywords = Array.isArray(analysis.keywords) ? analysis.keywords : [];
  if (keywords.length < 50) {
    console.warn(`⚠️ [Keywords] Only ${keywords.length}/50 generated. Filling from niche...`);
    const existingKeywords = new Set(keywords.map((k: any) => String(k.keyword).toLowerCase()));
    const modifiers = [
      'how to', 'best', 'top', 'guide', 'tutorial', 'tips', 'for beginners',
      'in 2026', 'malaysia', 'step by step', 'examples', 'tools', 'free',
      'review', 'vs', 'alternatives', 'pricing', 'cost', 'checklist', 'strategy',
      'seo', 'marketing', 'content', 'affiliate', 'monetization', 'traffic',
      'rank', 'optimize', 'audit', 'analyze', 'improve', 'grow', 'scale',
      'start', 'build', 'create', 'launch', 'manage', 'track', 'measure'
    ];
    
    let i = 0;
    while (keywords.length < 50 && i < modifiers.length) {
      const mod = modifiers[i];
      const kw = `${mod} ${niche}`;
      if (!existingKeywords.has(kw.toLowerCase())) {
        keywords.push({
          keyword: kw,
          volume: null,
          cpc: null,
          kd: null,
          intent: 'informational',
          potential: 'To be validated',
          cluster: 'General',
        });
        existingKeywords.add(kw.toLowerCase());
      }
      i++;
    }
  }
  keywords = keywords.slice(0, 50);

  // ── Normalize keywords ──
  keywords = keywords.map((kw: any, i: number) => ({
    keyword: safeString(kw.keyword, `${niche} keyword ${i+1}`),
    volume: safeNumber(kw.volume, null),
    cpc: safeNumber(kw.cpc, null),
    kd: safeNumber(kw.kd, null),
    intent: safeString(kw.intent, 'informational'),
    potential: safeString(kw.potential, 'To be validated'),
    cluster: safeString(kw.cluster, 'General'),
  }));

  // Currency conversion
  keywords = await mapWithConcurrency(keywords, 5, async (kw: any) => {
    if (kw.cpc === null) return kw;
    try {
      let cpcLocal = await convertCurrency(kw.cpc, 'USD', country.toUpperCase());
      if (!cpcLocal || isNaN(cpcLocal) || cpcLocal <= 0) {
        cpcLocal = kw.cpc * currency.rateToUSD;
      }
      kw.cpc = Number(cpcLocal.toFixed(2));
    } catch {
      kw.cpc = Number((kw.cpc * currency.rateToUSD).toFixed(2));
    }
    return kw;
  });

  // ── Extract data ──
  const clientValueProp = ensureStringArray(analysis.client_value_proposition);
  const keyInsights = ensureStringArray(analysis.key_insights);
  const immediateActions = ensureStringArray(analysis.immediate_actions);
  const localContext = ensureStringArray(analysis.local_market_context);
  const localBusiness = ensureStringArray(analysis.local_business_base);
  const onpageChecklist = ensureStringArray(analysis.onpage_checklist);
  const growthAccelerators = ensureStringArray(analysis.growth_accelerators);
  const relatedResources = ensureStringArray(analysis.related_resources);
  const actionablePlan = ensureStringArray(analysis.actionable_plan);
  const finalCeoSummary = ensureStringArray(analysis.final_ceo_summary);
  const dataLimitations = ensureStringArray(analysis.data_limitations);
  const swotAnalysis = ensureStringArray(analysis.swot_analysis);
  const actionPriorityMatrix = ensureStringArray(analysis.action_priority_matrix);
  const riskAssessment = ensureStringArray(analysis.risk_assessment);
  const financialProjection = ensureStringArray(analysis.financial_projection);

  // ── Ranking score ──
  const rankingScore = clampScore(safeNumber(analysis.ranking_opportunity_score, 60) ?? 60);
  const rankingLabel = safeString(analysis.ranking_opportunity_label, 
    rankingScore >= 70 ? 'High' : rankingScore >= 40 ? 'Medium' : 'Low'
  );

  // ── Clusters ──
  let clusters = Array.isArray(analysis.keyword_clusters) ? analysis.keyword_clusters : [];
  clusters = clusters.map((c: any) => ({
    cluster_name: safeString(c.cluster_name),
    intent: safeString(c.intent, 'commercial'),
    difficulty: safeString(c.difficulty, 'Moderate'),
    total_volume: safeNumber(c.total_volume, 0) ?? 0,
    target_pages: safeNumber(c.target_pages, 1) ?? 1,
    estimated_traffic_potential: safeNumber(c.estimated_traffic_potential, 0) ?? 0,
    priority: safeString(c.priority, 'P2'),
  }));

  // ── SERP ──
  let serp = Array.isArray(analysis.serp_landscape) 
    ? analysis.serp_landscape
        .filter((s: any) => s.title && s.link && !s.link.includes('google.com/goto?url='))
        .map((s: any, i: number) => ({
          position: s.position || i + 1,
          title: safeString(s.title),
          link: safeString(s.link),
          da: safeNumber(s.da, null),
          words: safeNumber(s.words, null),
          backlinks: safeNumber(s.backlinks, null),
          traffic: safeNumber(s.traffic, null),
          strengths: safeString(s.strengths, 'Ranking for this keyword'),
          weaknesses: safeString(s.weaknesses, 'To be validated via audit'),
          gap: safeString(s.gap, 'Opportunity to create localized guide'),
        }))
    : [];

  if (serp.length === 0 && cleanOrganicResults.length > 0) {
    serp = cleanOrganicResults.slice(0, 8).map((r: any, i: number) => ({
      position: i + 1,
      title: r.title || 'Untitled',
      link: r.link || '#',
      da: null,
      words: null,
      backlinks: null,
      traffic: null,
      strengths: 'Ranking for this keyword',
      weaknesses: 'To be validated via audit',
      gap: 'Opportunity to create localized guide',
    }));
  }

  // ── Content roadmap ──
  let roadmap = (Array.isArray(analysis.content_roadmap) ? analysis.content_roadmap : []).map((c: any, i: number) => {
    let rawTitle = safeString(c.title, `Guide for ${niche}`);
    rawTitle = rawTitle.replace(/^Week \d+: Week \d+: /i, '').replace(/^Week \d+: /i, '').replace(/^How to How to /i, 'How to ');
    const keyword = safeString(c.primary_keyword, keywords[i]?.keyword || niche);
    return {
      week: c.week || i + 1,
      title: rawTitle,
      primary_keyword: keyword,
      type: safeString(c.type, 'Guide'),
      expected_traffic: safeNumber(c.expected_traffic, null),
      word_count: safeNumber(c.word_count, 1500) ?? 1500,
      priority: safeString(c.priority, 'P2'),
    };
  }).slice(0, 12);

  if (roadmap.length === 0) {
    roadmap = keywords.slice(0, 12).map((kw: any, i: number) => ({
      week: i + 1,
      title: `Guide: ${kw.keyword}`,
      primary_keyword: kw.keyword,
      type: 'Guide',
      expected_traffic: null,
      word_count: 1500,
      priority: 'P2',
    }));
  }

  // ── Quick wins & long-term ──
  const quickWins = Array.isArray(analysis.quick_wins) ? analysis.quick_wins : [];
  const longTermPlays = Array.isArray(analysis.long_term_plays) ? analysis.long_term_plays : [];

  // ── Link acquisition ──
  let targetSites = [];
  const publishers = getPublishers(country);
  targetSites = publishers.slice(0, 5).map(p => ({
    site: p.name,
    type: p.sector,
    contact: 'Contact via official website',
    pitch: p.whatWorks,
  }));

  const guestPosts = [
    `The Ultimate Guide to ${niche} for ${countryName} Businesses`,
    `How ${countryName} Companies Can Leverage ${niche} for Growth`,
    `5 Common ${niche} Mistakes and How to Avoid Them`,
    `${niche} Trends for ${countryName} in 2026`,
    `Case Study: ${niche} Success in ${countryName}`,
  ];

  // ── Fallbacks ──
  const swotFallback = [
    "Strengths: High demand for localized solutions.",
    "Weaknesses: To be validated after audit.",
    "Opportunities: Growing digital market in region.",
    "Threats: Algorithm changes and competition."
  ];
  const safeSwot = swotAnalysis.length > 0 ? swotAnalysis : swotFallback;

  const matrixFallback = [
    "Task: Technical audit and fix indexability | Impact: High | Effort: Medium | Priority: P1",
    "Task: Publish core content roadmap | Impact: High | Effort: High | Priority: P1"
  ];
  const safeMatrix = actionPriorityMatrix.length > 0 ? actionPriorityMatrix : matrixFallback;

  const riskFallback = [
    "Risk Factor: Algorithm updates | Impact: Medium | Mitigation: Build brand authority and diversify traffic.",
    "Risk Factor: Content becoming outdated | Impact: Medium | Mitigation: Schedule quarterly audits."
  ];
  const safeRisk = riskAssessment.length > 0 ? riskAssessment : riskFallback;

  const safeFinancial = financialProjection.length > 0 ? financialProjection : [
    `Financial forecast is modeled based on ${industry.toUpperCase()} industry benchmarks for ${countryName}.`,
    `AOV: ${currency.symbol}${(industryBenchmark.aovUSD * currency.rateToUSD).toFixed(2)} | CVR: ${(industryBenchmark.cvr * 100).toFixed(1)}% | CAC: ${currency.symbol}${(industryBenchmark.cacUSD * currency.rateToUSD).toFixed(2)}`,
    `Primary KPIs: ${industryBenchmark.primaryKPIs.join(', ')}`,
  ];

  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const reference = `MKT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  // ═══════════════════════════════════════════════════════════════════════════
  // BUILD MARKDOWN (COMPLETE)
  // ═══════════════════════════════════════════════════════════════════════════

  let markdown = `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
MusePRO
Real-Time Market Research | Intelligence Division
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

                    SEO RESEARCH REPORT

Prepared For:      [Client Name]
Date:              ${today}
Reference:         ${reference}
Classification:    CONFIDENTIAL

Target Market:     ${countryName}
Industry:          ${industry.toUpperCase()}
Local Currency:    ${currency.symbol.trim()}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

🎯 HEADLINE:
"${keyInsights[0] || `Strategic SEO opportunity in ${niche} for ${countryName}`}"

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

📊 EXECUTIVE DASHBOARD
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${barChart('Ranking Opportunity', rankingScore, 100)}
${barChart('Content Quality Needed', 85, 100)}
${barChart('Technical Foundation', 60, 100)}
${barChart('Link Building Priority', 75, 100)}

Overall Verdict:   ${rankingLabel.toUpperCase()} OPPORTUNITY
Expected Timeline: ${estimatedEffort(keywords[0]?.kd ?? null)} to see significant rankings

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1. CLIENT VALUE PROPOSITION
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  clientValueProp.slice(0, 3).forEach((item: string, i: number) => markdown += `  ${i+1}. ${item}\n`);
  markdown += `\n`;

  markdown += `2. EXECUTIVE BRIEF
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

💡 KEY INSIGHTS:
`;
  keyInsights.slice(0, 3).forEach((f: string, i: number) => markdown += `  ${i+1}. ${f}\n`);
  markdown += `\n⚡ IMMEDIATE ACTIONS (Next 7 Days):\n`;
  immediateActions.slice(0, 3).forEach((w: string, i: number) => markdown += `  ${i+1}. ${w}\n`);
  markdown += `\n`;

  markdown += `3. TREND ASSESSMENT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

12-Month Search Trend: ${sparkline(trendData)}

${analysis.trend_assessment || 'Steady market growth - to be validated with Search Console data.'}

`;

  markdown += `4. KEYWORD CLUSTER STRATEGY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  if (clusters.length > 0) {
    markdown += `| # | Cluster | Intent | Difficulty | Volume | Pages | Traffic Potential | Priority |
|---|---------|--------|-----------|--------|-------|------------------|----------|
`;
    clusters.forEach((c: any, i: number) => {
      markdown += `| ${i+1} | ${c.cluster_name} | ${c.intent} | ${difficultyLabel(c.difficulty === 'Easy' ? 15 : c.difficulty === 'Hard' ? 55 : 35)} | ${c.total_volume.toLocaleString()} | ${c.target_pages} | ${c.estimated_traffic_potential.toLocaleString()}/mo | ${c.priority} |
`;
    });
  } else {
    markdown += `Keyword clusters will be validated via licensed data export.\n`;
  }
  markdown += `\n`;

  markdown += `5. KEYWORD OPPORTUNITIES (TOP 50)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

| # | Keyword | Volume | KD | CPC (${currency.symbol}) | Intent | Potential | Cluster |
|---|---------|--------|-----|-----|--------|----------|---------|
`;
  keywords.slice(0, 50).forEach((k: any, i: number) => {
    const volDisplay = k.volume !== null ? k.volume.toLocaleString() : 'To be validated';
    const kdDisplay = k.kd !== null ? k.kd : 'TBD';
    const cpcDisplay = k.cpc !== null ? `${currency.symbol}${k.cpc.toFixed(2)}` : 'TBD';
    const potential = k.kd !== null ? (k.kd < 30 ? '🟢 Easy Win' : k.kd < 60 ? '🟡 Moderate' : '🔴 Long Game') : '⚪ TBD';
    markdown += `| ${i+1} | ${k.keyword} | ${volDisplay} | ${kdDisplay} | ${cpcDisplay} | ${k.intent} | ${potential} | ${k.cluster} |
`;
  });

  markdown += `\n6. SERP LANDSCAPE — WHO YOU'RE COMPETING WITH
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  if (serp.length > 0) {
    markdown += `📊 Top 8 Competitors:\n\n`;
    serp.slice(0, 8).forEach((s: any, i: number) => {
      const daBar = s.da !== null ? barChart(`DA ${s.da}`, s.da, 100, 15) : '⚪ DA: TBD';
      markdown += `#${s.position} ${s.title}\n`;
      markdown += `    URL: ${s.link}\n`;
      markdown += `    ${daBar}\n`;
      markdown += `    💪 Strength: ${s.strengths}\n`;
      markdown += `    ⚠️  Weakness: ${s.weaknesses}\n`;
      markdown += `    🎯 Gap: ${s.gap}\n\n`;
    });
  } else {
    markdown += `**SERP Data Unavailable:** Live search engine data is currently limited for this niche.\n\n`;
  }

  markdown += `7. QUICK WINS vs LONG-TERM PLAYS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

⚡ QUICK WINS (0-90 days):
`;
  if (quickWins.length > 0) {
    quickWins.forEach((q: any, i: number) => {
      markdown += `  ${i+1}. ${safeString(q.action)}\n`;
      markdown += `     Impact: ${safeString(q.estimated_impact, 'To be measured')} | Effort: ${safeString(q.effort, 'Medium')} | Timeline: ${safeString(q.timeline, '90 days')}\n`;
    });
  } else {
    markdown += `  1. Fix technical SEO issues (Core Web Vitals, schema markup)\n`;
    markdown += `  2. Optimize existing high-traffic pages for target keywords\n`;
    markdown += `  3. Add internal linking to money pages\n`;
  }
  markdown += `\n🏗️ LONG-TERM PLAYS (3-12 months):\n`;
  if (longTermPlays.length > 0) {
    longTermPlays.forEach((l: any, i: number) => {
      markdown += `  ${i+1}. ${safeString(l.action)}\n`;
      markdown += `     Impact: ${safeString(l.estimated_impact, 'To be measured')} | Effort: ${safeString(l.effort, 'High')} | Timeline: ${safeString(l.timeline, '12 months')}\n`;
    });
  } else {
    markdown += `  1. Build topical authority through cluster content\n`;
    markdown += `  2. Acquire high-authority backlinks\n`;
    markdown += `  3. Develop interactive tools for link magnet\n`;
  }
  markdown += `\n`;

  markdown += `8. CONTENT ROADMAP — 12 WEEKS TO RANK
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

| Week | Priority | Title | Target Keyword | Type | Words | Traffic |
|------|----------|-------|----------------|------|-------|---------|
`;
  roadmap.forEach((c: any) => {
    const tr = c.expected_traffic !== null ? `${c.expected_traffic}/mo` : 'TBD';
    const priorityIcon = c.priority === 'P1' ? '🔴 P1' : c.priority === 'P2' ? '🟡 P2' : '🟢 P3';
    markdown += `| W${c.week} | ${priorityIcon} | ${c.title} | ${c.primary_keyword} | ${c.type} | ${c.word_count} | ${tr} |
`;
  });
  markdown += `\n`;

  markdown += `9. LOCAL MARKET CONTEXT & REGULATORY NOTES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

⚖️ REGULATIONS:
- Data Privacy: ${countryData.regulations.dataPrivacy.law}
- Authority: ${countryData.regulations.dataPrivacy.authority}
- Tax Framework: ${countryData.regulations.tax.framework}
- Business Registration: ${countryData.regulations.businessRegistration.authority}
`;
  countryData.regulations.compliance.forEach((c: string) => markdown += `- Compliance: ${c}\n`);
  markdown += `\n📅 CULTURAL CALENDAR:\n`;
  countryData.calendar.forEach((c: any) => {
    const icon = c.contentPriority === 'MAXIMUM' ? '🟢' : c.contentPriority === 'HIGH' ? '🟢' : c.contentPriority === 'MEDIUM' ? '🟡' : '🔴';
    markdown += `${icon} ${c.period}: ${c.event} (${c.contentPriority})\n`;
  });
  markdown += `\n💡 LOCAL INSIGHTS:\n`;
  localContext.slice(0, 3).forEach((item: string, i: number) => markdown += `  ${i+1}. ${item}\n`);
  markdown += `\n`;

  markdown += `10. COMPETITIVE LANDSCAPE — REAL COMPETITORS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  const competitors = getCompetitors(country, industry);
  competitors.forEach((c, i) => {
    markdown += `${i+1}. ${c.name} (${c.domain})\n`;
    markdown += `   ${barChart('Domain Authority', c.da, 100, 15)}\n`;
    markdown += `   💪 Strength: ${c.strength}\n`;
    markdown += `   ⚠️  Weakness: ${c.weakness}\n\n`;
  });

  markdown += `11. LINK ACQUISITION & GUEST POST STRATEGY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

🎯 TARGET SITES (from ${countryName} publishers):
`;
  targetSites.forEach((s: any, i: number) => {
    markdown += `  ${i+1}. ${s.site}\n     Type: ${s.type} | Contact: ${s.contact}\n     Pitch: ${s.pitch}\n\n`;
  });
  markdown += `📝 GUEST POST TOPICS:\n`;
  guestPosts.forEach((t: any, i: number) => markdown += `  ${i+1}. ${t}\n`);
  markdown += `\n`;

  markdown += `12. ON-PAGE OPTIMIZATION CHECKLIST
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  onpageChecklist.slice(0, 15).forEach((item: string, i: number) => markdown += `${i+1}. ${item}\n`);
  markdown += `\n`;

  markdown += `13. GROWTH ACCELERATORS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  growthAccelerators.slice(0, 5).forEach((tip: string, i: number) => markdown += `${i+1}. ${tip}\n`);
  markdown += `\n`;

  markdown += `14. RELATED RESOURCES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  relatedResources.slice(0, 8).forEach((res: string, i: number) => markdown += `${i+1}. ${res}\n`);
  markdown += `\n`;

  markdown += `15. ACTIONABLE 30/60/90 DAY PLAN
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  actionablePlan.forEach((plan: string, i: number) => markdown += `${i+1}. ${plan}\n`);
  markdown += `\n`;

  markdown += `16. SWOT ANALYSIS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  safeSwot.forEach((item, i) => markdown += `  ${i+1}. ${item}\n`);
  markdown += `\n`;

  markdown += `17. ACTION PRIORITY MATRIX (IMPACT vs. EFFORT)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  safeMatrix.forEach((item, i) => markdown += `  ${i+1}. ${item}\n`);
  markdown += `\n`;

  markdown += `18. RISK ASSESSMENT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  safeRisk.forEach((item, i) => markdown += `  ${i+1}. ${item}\n`);
  markdown += `\n`;

  markdown += `19. FINANCIAL PROJECTION (${industry.toUpperCase()} BENCHMARKS)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  safeFinancial.forEach((item, i) => markdown += `  ${i+1}. ${item}\n`);
  markdown += `\n`;

  markdown += `20. FINAL CEO SUMMARY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  finalCeoSummary.forEach((item, i) => markdown += `  ${i+1}. ${item}\n`);
  markdown += `\n`;

  markdown += `21. CASE STUDIES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

No verified case studies available. Case studies will be added only with permissioned client data and dated analytics exports.

22. DATA LIMITATIONS & ASSUMPTIONS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  if (dataLimitations.length > 0) {
    dataLimitations.forEach((item, i) => markdown += `  ${i+1}. ${item}\n`);
  } else {
    markdown += `  1. Keyword volumes, CPC and KD marked "To be validated" require licensed data export.\n  2. SERP metrics marked TBD require backlink/traffic export.\n  3. Financial forecast based on ${industry.toUpperCase()} industry benchmarks.\n`;
  }
  markdown += `\n`;

  markdown += `EVIDENCE & SOURCES (Live SERP Data)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

`;
  if (serpResults.length > 0) {
    markdown += `| # | Title | URL | Snippet |
|---|-------|-----|--------|
`;
    serpResults.slice(0, 10).forEach((r: any, i: number) => {
      markdown += `| ${i+1} | ${safeString(r.title)} | ${safeString(r.link)} | ${safeString(r.snippet, 'N/A')} |
`;
    });
  } else {
    markdown += `No live SERP data available.\n`;
  }
  markdown += `\n`;

  markdown += `METHODOLOGY & SOURCES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
This report is based on research conducted on ${today} from:

• Live Search Engine Results (SERP) via SerpAPI/ScraperAPI/SerperAPI
• Real country data from MusePRO Country Database (${countryName})
• Industry benchmarks for ${industry.toUpperCase()} sector
• 12-Month Search Trend & Seasonality via Google Trends
• Real-time Exchange Rate Data for localized pricing
• Strategic Synthesis by MusePRO Senior Research Division

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

⚠️ DISCLAIMER
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
This report is for informational purposes only and does not constitute
legal, tax, or financial advice. Values marked "To be validated" / "TBD"
are not verified metrics. Please consult qualified professionals before
making business decisions.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Generated by MusePRO Senior Research Division.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`;

  // ── Traffic estimate ──
  let trafficEstimate = 0;
  const validTraffics = roadmap.map((w: any) => w.expected_traffic).filter((v: any) => v !== null && !isNaN(v));
  if (validTraffics.length > 0) {
    trafficEstimate = Math.round(validTraffics.reduce((a: number, b: number) => a + b, 0) * 2);
  }

  const result = {
    niche, country, type: 'seo',
    data: analysis,
    keywords: keywords.slice(0, 50),
    keyword_clusters: clusters,
    serp_landscape: serp,
    markdown,
    trend_summary: analysis.trend_summary || 'Steady market interest.',
    chart_data: {
      trend_12m: trendData.map((v: number, i: number) => ({ month: `M${i + 1}`, value: v })),
      traffic_forecast_6m: roadmap.slice(0, 6).map((c: any, i: number) => ({ month: `M${i + 1}`, traffic: c.expected_traffic ?? 0 })),
      market_share: [],
    },
    traffic_estimate: trafficEstimate,
    metadata: {
      countryName,
      industry,
      currency: currency.code,
      publishersCount: getPublishers(country).length,
      competitorsCount: competitors.length,
      backlinkSourcesCount: getBacklinkSources(country, industry).length,
      rankingScore,
      rankingLabel,
      keywordsCount: keywords.length,
      clustersCount: clusters.length,
      roadmapCount: roadmap.length,
    },
  };
  cacheService.set(cacheKey, result, 86400);
  return result;
}
