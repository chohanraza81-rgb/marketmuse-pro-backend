// seo.report.generator.ts - v5.0 - FLASH-SAFE + 2-PART PROMPT + ROBUST JSON
// ═══════════════════════════════════════════════════════════════════════════
// CHANGES FROM v4.0:
//   (1) SPLIT PROMPT into 2 parts — core data + strategy data
//   (2) ROBUST extractJSON with 6-level fallback
//   (3) 3 RETRIES with exponential backoff
//   (4) REDUCED prompt fields to avoid Flash output truncation
//   (5) Added DEBUG logging for failed JSON responses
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
// ✅ ROBUST extractJSON — 6-LEVEL FALLBACK
// ═══════════════════════════════════════════════════════════════════════════

const extractJSON = (raw: string): any => {
  if (typeof raw === 'object' && raw !== null) return raw;
  
  if (!raw || typeof raw !== 'string') {
    throw new Error('Empty or invalid AI response');
  }

  // Log for debugging (first + last 300 chars)
  console.log('🔍 [extractJSON] Response length:', raw.length);
  
  // Step 1: Remove markdown code blocks
  let cleaned = raw
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .replace(/^[^{]*/, '')  // Remove text before first {
    .replace(/[^}]*$/, '')  // Remove text after last }
    .trim();
  
  // Step 2: Extract from first { to last }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    cleaned = cleaned.substring(start, end + 1);
  }

  if (!cleaned) {
    throw new Error('No JSON object found in AI response');
  }

  // Step 3: Direct parse
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    console.warn('⚠️ [extractJSON] Direct parse failed, trying fixes...');
  }

  // Step 4: Fix common issues
  let fixed = cleaned
    .replace(/,\s*}/g, '}')          // Remove trailing commas in objects
    .replace(/,\s*]/g, ']')          // Remove trailing commas in arrays
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '') // Remove control chars
    .replace(/\\'/g, "'")            // Fix escaped single quotes
    .replace(/([{,]\s*)'([^']+)'(\s*:)/g, '$1"$2"$3') // Fix single-quoted keys
    .replace(/(:\s*)'([^']*)'(\s*[,}\]])/g, '$1"$2"$3'); // Fix single-quoted values

  try {
    return JSON.parse(fixed);
  } catch (e2) {
    console.warn('⚠️ [extractJSON] Fixed parse failed, trying completion...');
  }

  // Step 5: Try to close unclosed braces/brackets
  let completed = fixed;
  let braceCount = (completed.match(/{/g) || []).length;
  let closeCount = (completed.match(/}/g) || []).length;
  while (closeCount < braceCount) {
    completed += '}';
    closeCount++;
  }
  let bracketCount = (completed.match(/\[/g) || []).length;
  let closeBracketCount = (completed.match(/]/g) || []).length;
  while (closeBracketCount < bracketCount) {
    completed += ']';
    closeBracketCount++;
  }

  try {
    return JSON.parse(completed);
  } catch (e3) {
    // Step 6: Last resort — log for debugging
    console.error('❌ [extractJSON] ALL attempts failed');
    console.error('❌ [extractJSON] First 500 chars:', raw.substring(0, 500));
    console.error('❌ [extractJSON] Last 500 chars:', raw.substring(Math.max(0, raw.length - 500)));
    throw new Error(`AI response is not valid JSON: ${e3 instanceof Error ? e3.message : 'Unknown error'}`);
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
// ✅ VISUAL HELPERS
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
// ✅ PART 1 PROMPT — CORE DATA (keywords, clusters, roadmap)
// ═══════════════════════════════════════════════════════════════════════════

const buildCorePrompt = (
  niche: string,
  country: string,
  serpLinks: string[],
  trendData: number[],
  serpResults: any[]
): string => {
  const countryData = getCountryData(country);
  const countryName = countryData.name;
  const currency = countryData.currency;
  const currencySymbol = currency.symbol;
  const industry = detectIndustry(niche);
  const industryBenchmark = getIndustryBenchmarks(country, industry);
  const publishers = getPublishers(country);
  const backlinkSources = getBacklinkSources(country, industry);
  const competitors = getCompetitors(country, industry);

  const trendSummary = trendData.length > 0 
    ? `12-month trend: ${trendData.join(', ')}` 
    : 'No trend data.';
  
  const serpEvidence = serpResults.slice(0, 8)
    .map((r: any, i: number) => `${i+1}. ${r.title} - ${r.link}`)
    .join('\n');

  return `You are a senior SEO strategist. Return ONLY valid JSON, no markdown, no code blocks, no explanations.

Target: ${countryName} | Industry: ${industry.toUpperCase()} | Currency: ${currencySymbol}

**STRICT RULES:**
- Return ONLY the JSON object. Nothing else.
- NO markdown fences (\`\`\`json).
- NO explanatory text before/after JSON.
- 50 keywords: varied volume (50-5000), varied CPC, varied KD.
- If unsure about a number, use null (not 0, not fake).
- All monetary values in ${currencySymbol}.

**REAL COMPETITORS (${countryName}, ${industry}):**
${competitors.slice(0, 3).map(c => `- ${c.name} (${c.domain}, DA ${c.da}): ${c.strength} | Weakness: ${c.weakness}`).join('\n')}

**REAL PUBLISHERS (${countryName}):**
${publishers.slice(0, 4).map(p => `- ${p.name} (${p.domain}, DA ${p.da}): ${p.whatWorks}`).join('\n')}

**INDUSTRY BENCHMARKS (${industry.toUpperCase()}):**
- AOV: ${currencySymbol}${(industryBenchmark.aovUSD * currency.rateToUSD).toFixed(2)}
- CVR: ${(industryBenchmark.cvr * 100).toFixed(1)}%
- CAC: ${currencySymbol}${(industryBenchmark.cacUSD * currency.rateToUSD).toFixed(2)}

**SERP EVIDENCE:**
${serpEvidence || 'No SERP data.'}

**TREND:** ${trendSummary}

**Return this EXACT JSON (keep concise):**

{
  "key_insights": ["insight 1", "insight 2", "insight 3"],
  "immediate_actions": ["action 1", "action 2", "action 3"],
  "trend_summary": "One sentence trend summary",
  "trend_assessment": "2-3 sentences about seasonality and growth",
  "ranking_opportunity_score": 72,
  "ranking_opportunity_label": "High",
  "keywords": [
    {"keyword": "example keyword", "volume": 500, "cpc": 2.50, "kd": 25, "intent": "commercial", "potential": "Easy Win", "cluster": "Cluster 1"}
  ],
  "keyword_clusters": [
    {"cluster_name": "Cluster 1", "intent": "commercial", "difficulty": "Moderate", "total_volume": 2000, "target_pages": 3, "estimated_traffic_potential": 400, "priority": "P1"}
  ],
  "content_roadmap": [
    {"week": 1, "title": "Article title", "primary_keyword": "keyword", "type": "Pillar", "expected_traffic": 200, "word_count": 2500, "priority": "P1"}
  ],
  "quick_wins": [
    {"action": "Quick win action", "estimated_impact": "High", "effort": "Low", "timeline": "2 weeks"}
  ],
  "long_term_plays": [
    {"action": "Long term action", "estimated_impact": "High", "effort": "High", "timeline": "6 months"}
  ]
}

**Generate 50 keywords, 5-8 clusters, 12 roadmap items, 3 quick wins, 3 long-term plays.**`;
};

// ═══════════════════════════════════════════════════════════════════════════
// ✅ PART 2 PROMPT — STRATEGY DATA (SWOT, risks, financials, etc.)
// ═══════════════════════════════════════════════════════════════════════════

const buildStrategyPrompt = (
  niche: string,
  country: string,
  industry: string
): string => {
  const countryData = getCountryData(country);
  const countryName = countryData.name;
  const currency = countryData.currency;
  const currencySymbol = currency.symbol;
  const regs = countryData.regulations;
  const calendar = countryData.calendar;
  const payments = countryData.payments;
  const searchBehavior = countryData.searchBehavior;

  return `You are a senior SEO strategist. Return ONLY valid JSON, no markdown, no code blocks, no explanations.

Target: ${countryName} | Industry: ${industry.toUpperCase()} | Currency: ${currencySymbol}

**STRICT RULES:**
- Return ONLY the JSON object. Nothing else.
- NO markdown fences.
- NO explanatory text.
- If unsure, use "To be validated" (not fake data).
- All monetary values in ${currencySymbol}.

**REAL REGULATIONS (${countryName}):**
- Data Privacy: ${regs.dataPrivacy.law}
- Authority: ${regs.dataPrivacy.authority}
- Tax: ${regs.tax.framework}
- Business Registration: ${regs.businessRegistration.authority}
${regs.compliance.map(c => `- Compliance: ${c}`).join('\n')}

**CULTURAL CALENDAR (${countryName}):**
${calendar.map(c => `- ${c.period}: ${c.event} (${c.contentPriority})`).join('\n')}

**PAYMENT METHODS (${countryName}):**
- Cards: ${payments.cards.join(', ')}
- Wallets: ${payments.wallets.join(', ')}
- BNPL: ${payments.bnpl.join(', ')}
- Bank: ${payments.bank.join(', ')}

**SEARCH BEHAVIOR (${countryName}):**
- Mobile: ${searchBehavior.mobilePercent}%
- Buying journey: ${searchBehavior.buyingDays} days
- Language: ${searchBehavior.languageMix.en}% EN / ${searchBehavior.languageMix.local}% local

**Return this EXACT JSON (keep concise):**

{
  "onpage_checklist": ["checklist item 1", "checklist item 2", "..."],
  "growth_accelerators": ["accelerator 1", "accelerator 2", "..."],
  "related_resources": ["resource 1", "resource 2", "..."],
  "local_market_context": ["context 1", "context 2", "context 3"],
  "local_business_base": ["business 1", "business 2", "business 3", "business 4"],
  "actionable_plan": ["plan 1", "plan 2", "plan 3"],
  "client_value_proposition": ["value 1", "value 2", "value 3"],
  "swot_analysis": [
    {"type": "strength", "points": "..."},
    {"type": "weakness", "points": "..."},
    {"type": "opportunity", "points": "..."},
    {"type": "threat", "points": "..."}
  ],
  "action_priority_matrix": [
    {"task": "Task 1", "impact": "High", "effort": "Medium", "priority": "P1"}
  ],
  "risk_assessment": [
    {"risk_factor": "Risk 1", "impact_level": "Medium", "mitigation_strategy": "..."}
  ],
  "financial_projection": [
    "Based on ${industry.toUpperCase()} benchmarks for ${countryName}",
    "AOV: ${currencySymbol}... | CVR: ...% | CAC: ${currencySymbol}...",
    "Primary KPIs: ..."
  ],
  "final_ceo_summary": ["summary 1", "summary 2", "summary 3"],
  "data_limitations": ["limitation 1", "limitation 2", "limitation 3"]
}

**Generate: 15 checklist items, 5 accelerators, 5-8 resources, 3 contexts, 4 businesses, 3 plans, 3 values, 4 SWOT items, 3-5 matrix items, 3-5 risks, 3 financial projections, 3 summary points, 3 limitations.**`;
};

// ═══════════════════════════════════════════════════════════════════════════
// ✅ MAIN GENERATOR (2-PART APPROACH)
// ═══════════════════════════════════════════════════════════════════════════

export async function generateSEOReport(niche: string, country: string) {
  const cacheKey = `seo_v5_${niche}_${country}`;
  const cached = cacheService.get(cacheKey);
  if (cached) return cached;

  console.log(`🔍 [SEO v5] Generating for "${niche}" in ${country}...`);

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
  // ✅ PART 1: Core data (keywords, clusters, roadmap)
  // ═══════════════════════════════════════════════════════════════
  let coreData: any = {};
  try {
    console.log('🔄 [Part 1] Generating core data...');
    const corePrompt = buildCorePrompt(niche, country, serpLinks, trendData, serpResults);
    const coreResponse = await runGroqWithRetry(corePrompt, JSON.stringify({ niche, country }), 3);
    coreData = extractJSON(coreResponse);
    console.log('✅ [Part 1] Core data generated');
  } catch (err: any) {
    console.error('❌ [Part 1] Failed:', err.message);
    // Fallback: empty core data
    coreData = {
      key_insights: [`Market opportunity in ${niche} for ${countryName}`, 'To be validated with more data', 'Requires further research'],
      immediate_actions: ['Technical SEO audit', 'Content gap analysis', 'Backlink profile review'],
      trend_summary: 'Steady market interest',
      trend_assessment: 'Data validation required',
      ranking_opportunity_score: 60,
      ranking_opportunity_label: 'Medium',
      keywords: [],
      keyword_clusters: [],
      content_roadmap: [],
      quick_wins: [],
      long_term_plays: [],
    };
  }

  // ═══════════════════════════════════════════════════════════════
  // ✅ PART 2: Strategy data (SWOT, risks, financials, etc.)
  // ═══════════════════════════════════════════════════════════════
  let strategyData: any = {};
  try {
    console.log('🔄 [Part 2] Generating strategy data...');
    const strategyPrompt = buildStrategyPrompt(niche, country, industry);
    const strategyResponse = await runGroqWithRetry(strategyPrompt, JSON.stringify({ niche, country }), 3);
    strategyData = extractJSON(strategyResponse);
    console.log('✅ [Part 2] Strategy data generated');
  } catch (err: any) {
    console.error('❌ [Part 2] Failed:', err.message);
    // Fallback: empty strategy data
    strategyData = {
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

  // ── Merge ──
  const analysis = { ...coreData, ...strategyData };

  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const reference = `MKT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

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
  const dataValidation = ensureStringArray(analysis.data_validation);
  const caseStudies = Array.isArray(analysis.case_studies) 
    ? analysis.case_studies.filter((cs: any) => cs.title && cs.title !== 'N/A') 
    : [];

  // ── Ranking score ──
  const rankingScore = clampScore(safeNumber(analysis.ranking_opportunity_score, 60) ?? 60);
  const rankingLabel = safeString(analysis.ranking_opportunity_label, 
    rankingScore >= 70 ? 'High' : rankingScore >= 40 ? 'Medium' : 'Low'
  );

  // ── Keywords ──
  let keywords = Array.isArray(analysis.keywords) ? analysis.keywords : [];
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

  // ── Keyword clusters ──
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
    rawTitle = rawTitle.replace(/^Week \d+: Week \d+: /i, '');
    rawTitle = rawTitle.replace(/^Week \d+: /i, '');
    rawTitle = rawTitle.replace(/^How to How to /i, 'How to ');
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
  if (analysis.link_acquisition?.target_sites && Array.isArray(analysis.link_acquisition.target_sites)) {
    targetSites = analysis.link_acquisition.target_sites.filter((s: any) => 
      s.site && s.site !== 'N/A' && 
      !s.site.includes('Local Business Journal') &&
      !s.site.includes('Tech Times')
    ).map((s: any) => ({
      site: s.site,
      type: s.type || 'Publication',
      contact: 'Contact via official website',
      pitch: s.pitch || 'Pitch to be defined',
    }));
  }
  
  if (targetSites.length < 3) {
    const publishers = getPublishers(country);
    targetSites = publishers.slice(0, 5).map(p => ({
      site: p.name,
      type: p.sector,
      contact: 'Contact via official website',
      pitch: p.whatWorks,
    }));
  }

  const guestPosts = ensureStringArray(analysis.link_acquisition?.guest_post_topics);
  if (guestPosts.length === 0) {
    guestPosts.push(
      `The Ultimate Guide to ${niche} for ${countryName} Businesses`,
      `How ${countryName} Companies Can Leverage ${niche} for Growth`,
      `5 Common ${niche} Mistakes and How to Avoid Them`
    );
  }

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

  // ═══════════════════════════════════════════════════════════════════════════
  // ✅ BUILD MARKDOWN (VISUAL + INTERESTING)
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

${analysis.link_acquisition?.overview || ''}

🎯 TARGET SITES (from ${countryName} publishers):
`;
  targetSites.forEach((s: any, i: number) => {
    markdown += `  ${i+1}. ${s.site}\n     Type: ${s.type} | Contact: ${s.contact}\n     Pitch: ${s.pitch}\n\n`;
  });
  if (guestPosts.length > 0) {
    markdown += `📝 GUEST POST TOPICS:\n`;
    guestPosts.forEach((t: any, i: number) => markdown += `  ${i+1}. ${t}\n`);
    markdown += `\n`;
  }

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

`;
  if (caseStudies.length > 0) {
    caseStudies.forEach((cs: any, i: number) => {
      markdown += `Case Study ${i+1}: ${safeString(cs.title)}\n`;
      markdown += `  Challenge: ${safeString(cs.challenge)}\n`;
      markdown += `  Solution: ${safeString(cs.solution)}\n`;
      markdown += `  Results: ${safeString(cs.results)}\n\n`;
    });
  } else {
    markdown += `No verified case studies available. Case studies will be added only with permissioned client data and dated analytics exports.\n\n`;
  }

  markdown += `22. DATA LIMITATIONS & ASSUMPTIONS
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
    },
  };
  cacheService.set(cacheKey, result, 86400);
  return result;
}
