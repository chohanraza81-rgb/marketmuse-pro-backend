// product.report.generator.ts - v2.0 - EVIDENCE-FIRST PRODUCT INTELLIGENCE
// ═══════════════════════════════════════════════════════════════════════════
// v2.0 CHANGES (over v1):
//   HONESTY FIXES
//   (1) Removed the prompt rules that told the AI to NEVER say "Est."/"Modeled"
//       and to INVENT competitors when SERP was missing -> now: never invent.
//   (2) Fabricated case studies, "customer quotes" and made-up revenue
//       projections removed. Case studies = "none verified"; sentiment =
//       themes inferred only from retrieved search snippets.
//   (3) Unit economics + 3-year projection are now COMPUTED from market prices
//       and explicit, labelled assumptions (or your own inputs) — not AI numbers.
//   (4) Unsupported % / currency claims written by the AI are flagged with †.
//   BUGS FIXED
//   (5) Marketplaces (Amazon/Daraz/Noon/eBay...) were FILTERED OUT of the SERP;
//       for product research they are the key price signal -> now classified
//       (marketplace / store / content) instead of discarded.
//   (6) SWOT rendered as "type: strength | points: ..." -> proper format.
//   (7) "Market Price: Typical Price: ..." duplicate labels, "$39 USD" mixed
//       with RM, hard-coded stale exchange rates -> live rate, one price format.
//   (8) One giant 28-key prompt (truncation risk) -> 3 smaller parallel calls
//       with per-part fallbacks and stack-based JSON repair.
//   (9) Degraded reports were cached 24h -> short TTL.
//   NEW
//   (10) Real price landscape (min / P25 / median / P75 / max) from shopping
//        results, structured SERP prices and an optional Merchant provider.
//   (11) Local compliance/tax/calendar pulled from the country database.
//   (12) Computed viability score, competition pressure and data confidence.
//   (13) Optional inputs: your selling price, unit cost, etc.  (backward compatible)
//   (14) Optional hook: ./dataforseo exporting getMerchantListings(niche, country).
// ═══════════════════════════════════════════════════════════════════════════
 
import { cacheService } from './cache';
import { getGoogleTrends } from './trends';
import { getSearchResults } from './serpapi';
import { getSerperResults } from './serper';
import { getScraperAPISearch } from './scraperapi';
import { convertCurrency } from './exchange';
import { runGroqWithRetry } from './groq';
import { getCountryData, getIndustryBenchmarks, detectIndustry } from './countries';
 
// ═══════════════════════════════════════════════════════════════════════════
// CONFIG & TYPES
// ═══════════════════════════════════════════════════════════════════════════
 
const VERSION = 'product-v2.0';
const AI_PARALLEL = true;
const FETCH_BUY_QUERY = true; // 2nd search ("buy <niche>") to surface shopping/price results
const CACHE_TTL_OK = 86400;
const CACHE_TTL_DEGRADED = 900;
 
export interface ProductReportOptions {
  clientName?: string;
  /** All money values in LOCAL currency of the target country */
  sellingPrice?: number;
  unitCost?: number; // landed cost per unit
  shippingCost?: number; // per order
  marketplaceFeePct?: number; // marketplace + payment fees, %
  adCostPerOrder?: number; // paid acquisition cost per order
  returnRatePct?: number;
  fixedMonthlyCosts?: number;
  startMonthlyOrders?: number;
  paidOrderSharePct?: number; // share of orders coming from paid channels
}
 
type ResultKind = 'marketplace' | 'store' | 'content';
 
interface SerpItem {
  title: string;
  link: string;
  snippet: string;
  host: string;
  brand: string;
  kind: ResultKind;
}
 
interface Listing {
  title: string;
  price: number; // local currency
  source: string;
  link: string;
  origin: 'shopping' | 'structured' | 'merchant';
}
 
interface Assumption {
  label: string;
  value: string;
  source: string;
}
 
const MARKETPLACES = [
  'amazon', 'ebay', 'aliexpress', 'alibaba', 'daraz', 'noon', 'temu', 'walmart', 'etsy', 'shopee',
  'lazada', 'flipkart', 'trendyol', 'hepsiburada', 'jumia', 'tokopedia', 'carousell', 'olx', 'mudah',
  'target.com', 'bestbuy', 'argos', 'allegro', 'otto.de', 'cdiscount', 'mercadolibre', '1688', 'shein',
  'takealot', 'jarir', 'namshi', 'myntra', 'meesho', 'n11', 'ozon', 'rakuten', 'kaspi', 'bol.com',
  'ebay', 'newegg', 'wish.com', 'dhgate', 'taobao', 'tmall', 'jd.com', 'catch.com.au', 'kogan', 'ubuy',
];
 
const CONTENT_HOSTS = [
  'wikipedia', 'reddit', 'quora', 'youtube', 'medium', 'pinterest', 'facebook', 'instagram', 'tiktok',
  'linkedin', 'forbes', 'investopedia', 'bbc', 'cnn', 'nytimes', 'healthline', 'webmd', 'scribd',
  'slideshare', 'blogspot', 'wordpress', 'substack', 'twitter', 'x.com', 'github', 'stackoverflow',
];
 
// ═══════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════
 
const safeNumber = (val: any, fallback: number | null = null): number | null => {
  const num = Number(val);
  if (val === null || val === undefined || val === '' || isNaN(num)) return fallback;
  return num;
};
 
const safeString = (val: any, fallback: string = 'Data not available'): string => {
  if (!val || val === 'undefined' || val === 'null') return fallback;
  return String(val).replace(/[-.]mock$/i, '').trim() || fallback;
};
 
const cap = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const clamp = (v: number, lo = 0, hi = 100): number => Math.min(hi, Math.max(lo, v));
 
const cell = (val: any): string =>
  String(val ?? '')
    .replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
 
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};
 
const brandOf = (host: string, fallback = 'Competitor'): string => {
  if (!host) return fallback;
  const parts = host.split('.');
  const sld =
    parts.length > 2 && ['co', 'com', 'org', 'net', 'gov', 'edu'].includes(parts[parts.length - 2])
      ? parts[parts.length - 3]
      : parts[parts.length - 2] || parts[0];
  return cap(sld);
};
 
const percentile = (sorted: number[], p: number): number => {
  if (!sorted.length) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
};
 
// "RM 1,299.90" / "€1.299,90" / "$29.99" -> number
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
 
const ensureStringArray = (arr: any): string[] => {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x: any) => {
      if (typeof x === 'string') return x.trim();
      if (x && typeof x === 'object') {
        return Object.entries(x)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : safeString(v, '')}`)
          .join(' | ');
      }
      return '';
    })
    .filter(Boolean);
};
 
// ── JSON extraction with stack-based repair ───────────────────────────────
 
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
 
// ── Visual helpers ─────────────────────────────────────────────────────────
 
function barChart(label: string, value: number, max: number = 100, width: number = 20): string {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  const filled = Math.round((pct / 100) * width);
  const color = pct >= 70 ? '🟢' : pct >= 40 ? '🟡' : '🔴';
  return `${color} ${label.padEnd(28)} ${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${Math.round(value)}/${max}`;
}
 
function sparkline(data: number[]): string {
  const chars = '▁▂▃▄▅▆▇█';
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  return data.map(v => chars[Math.floor(((v - min) / range) * 7)]).join('');
}
 
// ── Normalizers for structured sections ────────────────────────────────────
 
function normalizeSwot(arr: any): Array<{ type: string; points: string[] }> {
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
}
 
const normPriority = (p: any): string => {
  const s = String(p || '').toLowerCase();
  if (s.includes('quick')) return 'Quick Win';
  if (s.includes('major')) return 'Major Project';
  if (s.includes('fill')) return 'Fill-in';
  if (s.includes('thankless')) return 'Thankless Task';
  return 'Major Project';
};
 
const normLevel = (v: any, def = 'Medium'): string => {
  const s = String(v || '').toLowerCase();
  return s.startsWith('h') ? 'High' : s.startsWith('l') ? 'Low' : s.startsWith('m') ? 'Medium' : def;
};
 
// ═══════════════════════════════════════════════════════════════════════════
// DATA GATHERING
// ═══════════════════════════════════════════════════════════════════════════
 
async function fetchSerp(query: string, country: string): Promise<any> {
  let d: any = await getSearchResults(query, country).catch(() => null);
  if (!d?.organic_results?.length) d = await getScraperAPISearch(query, country).catch(() => null);
  if (!d?.organic_results?.length) d = await getSerperResults(query, country).catch(() => null);
  return d;
}
 
// Optional provider hook: ./dataforseo can export getMerchantListings(niche, country)
// -> [{ title, price (local currency) | priceUsd, seller|source, url|link }]
async function loadMerchantListings(niche: string, country: string, usdToLocal: number): Promise<Listing[]> {
  try {
    const modPath = './dataforseo';
    const mod: any = await import(modPath);
    if (typeof mod?.getMerchantListings !== 'function') return [];
    const rows: any[] = (await mod.getMerchantListings(niche, country)) || [];
    const out: Listing[] = [];
    for (const r of rows) {
      const price = parsePrice(r?.price) ?? (parsePrice(r?.priceUsd) ? (parsePrice(r.priceUsd) as number) * usdToLocal : null);
      if (!price) continue;
      out.push({
        title: safeString(r.title, 'Listing'),
        price,
        source: safeString(r.seller || r.source, brandOf(hostOf(r.url || r.link || ''), 'Seller')),
        link: safeString(r.url || r.link, ''),
        origin: 'merchant',
      });
    }
    return out;
  } catch {
    return [];
  }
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
 
function classify(url: string, title: string): ResultKind {
  const host = hostOf(url);
  if (MARKETPLACES.some(m => host.includes(m))) return 'marketplace';
  if (CONTENT_HOSTS.some(c => host.includes(c)) || /(^|\.)(gov|edu)(\.|$)/.test(host)) return 'content';
  let path = '';
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    /* ignore */
  }
  if (/\/(blog|news|article|articles|guide|guides|learn|resources|wiki|how-to|review|reviews)(\/|$)/.test(path)) return 'content';
  if (/^(how to|what is|best \d|\d+ best|top \d+|guide|\d+ )/i.test(title.trim())) return 'content';
  return 'store';
}
 
function collectListings(searchDatas: any[]): Listing[] {
  const out: Listing[] = [];
  for (const d of searchDatas) {
    if (!d) continue;
    const shopping: any[] = [...(d.shopping_results || []), ...(d.inline_shopping_results || [])];
    for (const s of shopping) {
      const price = parsePrice(s.extracted_price) ?? parsePrice(s.price);
      if (!price) continue;
      out.push({
        title: safeString(s.title, 'Listing'),
        price,
        source: safeString(s.source || s.seller || brandOf(hostOf(s.link || s.product_link || '')), 'Seller'),
        link: safeString(s.link || s.product_link, ''),
        origin: 'shopping',
      });
    }
    for (const r of d.organic_results || []) {
      const ext =
        r?.rich_snippet?.top?.detected_extensions?.price ??
        r?.rich_snippet?.bottom?.detected_extensions?.price ??
        r?.price;
      const price = parsePrice(ext);
      if (!price || !r.link) continue;
      out.push({
        title: safeString(r.title, 'Listing'),
        price,
        source: brandOf(hostOf(r.link)),
        link: r.link,
        origin: 'structured',
      });
    }
  }
  return out;
}
 
function priceStats(listings: Listing[]) {
  let prices = listings.map(l => l.price).sort((a, b) => a - b);
  if (prices.length >= 6) {
    const q1 = percentile(prices, 0.25);
    const q3 = percentile(prices, 0.75);
    const iqr = q3 - q1;
    const lo = q1 - 1.5 * iqr;
    const hi = q3 + 1.5 * iqr;
    prices = prices.filter(p => p >= lo && p <= hi);
  }
  if (!prices.length) return null;
  return {
    count: prices.length,
    min: prices[0],
    p25: percentile(prices, 0.25),
    median: percentile(prices, 0.5),
    p75: percentile(prices, 0.75),
    max: prices[prices.length - 1],
    prices,
  };
}
 
// ═══════════════════════════════════════════════════════════════════════════
// UNIT ECONOMICS & PROJECTION (deterministic)
// ═══════════════════════════════════════════════════════════════════════════
 
function computeEconomics(a: {
  price: number; unitCost: number; shipping: number; feePct: number; adCost: number;
  returnPct: number; fixedMonthly: number; paidShare: number; startOrders: number;
}) {
  const fee = (a.price * a.feePct) / 100;
  const returns = (a.price * a.returnPct) / 100;
  const baseCost = a.unitCost + a.shipping + fee + returns;
  const organic = a.price - baseCost;
  const paid = organic - a.adCost;
  const share = clamp(a.paidShare, 0, 100) / 100;
  const blended = share * paid + (1 - share) * organic;
  const maxCpa = Math.max(0, organic);
  const breakEvenRoas = organic > 0 ? a.price / organic : null;
  return {
    fee, returns, organic, paid, blended,
    organicMarginPct: (organic / a.price) * 100,
    paidMarginPct: (paid / a.price) * 100,
    blendedMarginPct: (blended / a.price) * 100,
    maxCpa,
    breakEvenRoas,
    breakEvenOrdersPaid: paid > 0 ? a.fixedMonthly / paid : null,
    breakEvenOrdersOrganic: organic > 0 ? a.fixedMonthly / organic : null,
    breakEvenOrdersBlended: blended > 0 ? a.fixedMonthly / blended : null,
  };
}
 
function projectThreeYears(a: { price: number; blended: number; fixedMonthly: number; startOrders: number }) {
  const growth = [0.08, 0.03, 0.015]; // monthly growth for Y1, Y2, Y3 (stated assumption)
  const scenarios: Array<[string, number]> = [['Conservative', 0.5], ['Base', 1], ['Optimistic', 1.5]];
  const rows: Array<{ scenario: string; year: number; orders: number; revenue: number; net: number }> = [];
  scenarios.forEach(([name, f]) => {
    let orders = a.startOrders * f;
    for (let y = 0; y < 3; y++) {
      let yOrders = 0;
      for (let m = 0; m < 12; m++) {
        yOrders += orders;
        orders *= 1 + growth[y];
      }
      rows.push({
        scenario: name,
        year: y + 1,
        orders: Math.round(yOrders),
        revenue: yOrders * a.price,
        net: yOrders * a.blended - a.fixedMonthly * 12,
      });
    }
  });
  return { growth, rows };
}
 
// ═══════════════════════════════════════════════════════════════════════════
// PROMPTS
// ═══════════════════════════════════════════════════════════════════════════
 
const JSON_RULES = `Return ONLY valid JSON. NO markdown. NO code blocks. NO commentary. Start with { and end with }.`;
 
const EVIDENCE_RULES = `EVIDENCE RULES (mandatory):
- Use ONLY the brands, URLs and numbers given in the FACTS and COMPETITORS sections. NEVER invent brands, prices, statistics, customer quotes or case studies.
- If something is not in the data, write "data unavailable" instead of guessing.
- Do not write any percentage or currency amount unless it appears in FACTS. No guarantees ("guaranteed savings", "up to X% savings").
- Be specific to the niche and the country. No generic filler. Plain, confident, professional tone.`;
 
const buildPromptA = (niche: string, countryName: string, facts: string, serpText: string): string => `You are a senior e-commerce and product consultant at MusePRO. ${JSON_RULES}
 
Niche/product: "${niche}" | Target market: ${countryName}
 
${facts}
 
LIVE SEARCH RESULTS (titles/snippets):
${serpText || 'none'}
 
${EVIDENCE_RULES}
 
Return this JSON shape:
{
  "key_insights": ["<exactly 3 insights referencing the FACTS or listed results>"],
  "immediate_actions": ["<exactly 3 concrete actions for the next 7 days>"],
  "trend_summary": "<one sentence; if trend data is unavailable say so>",
  "trend_assessment": "<2-3 sentences; do not claim trend data you were not given>",
  "local_business_insight": ["<3 market opportunities or challenges specific to ${countryName}>"],
  "consumer_persona": [{"demographics":"<specific>","pain_points":"<specific>","goals":"<specific>","buying_triggers":"<specific>"}],
  "marketing_channels": ["<4 channels relevant to ${countryName}>"],
  "growth_accelerators": ["<3 ideas>"],
  "cold_start_strategy": ["<3 ways to get the first 5 customers>"],
  "launch_action_plan": ["30 Days: ...","60 Days: ...","90 Days: ..."],
  "customer_sentiment_themes": ["<3 themes inferred ONLY from the search snippets above; say 'data unavailable' if none>"],
  "client_value_proposition": ["<3 outcome-focused statements without numeric promises>"]
}
Give 2-3 personas. Personas must be distinct and described as hypotheses to validate.`;
 
const buildPromptB = (niche: string, countryName: string, facts: string, competitors: string): string => `You are a senior e-commerce and product consultant at MusePRO. ${JSON_RULES}
 
Niche/product: "${niche}" | Target market: ${countryName}
 
${facts}
 
COMPETITORS (real, from live results):
${competitors || 'none found'}
 
${EVIDENCE_RULES}
 
Return this JSON shape:
{
  "competitor_positioning": [{"brand":"<exact brand from COMPETITORS>","market_position":"<1 sentence>","gap":"<1 sentence opportunity>"}],
  "competition_analysis": ["<3-5 strings analysing strengths/weaknesses of the listed competitors>"],
  "sourcing_analysis": ["<3-5 sourcing strategy points; do NOT name specific suppliers unless in the data>"],
  "logistics_risk_map": [{"risk":"<risk>","likelihood":"High|Medium|Low","impact":"High|Medium|Low","mitigation":"<mitigation>"}],
  "pricing_tiers": [{"tier_name":"Value","features":"<comma-separated features>","target_audience":"<who>"},{"tier_name":"Core","features":"...","target_audience":"..."},{"tier_name":"Premium","features":"...","target_audience":"..."}]
}
Give 3-4 logistics risks specific to ${countryName} (customs, last-mile, COD/returns, etc. where relevant).`;
 
const buildPromptC = (niche: string, countryName: string, facts: string): string => `You are a senior e-commerce and product consultant at MusePRO. ${JSON_RULES}
 
Niche/product: "${niche}" | Target market: ${countryName}
 
${facts}
 
${EVIDENCE_RULES}
 
Return this JSON shape:
{
  "swot_analysis": [
    {"type":"Strengths","points":["<p1>","<p2>"]},
    {"type":"Weaknesses","points":["<p1>","<p2>"]},
    {"type":"Opportunities","points":["<p1>","<p2>"]},
    {"type":"Threats","points":["<p1>","<p2>"]}
  ],
  "action_priority_matrix": [{"task":"<task>","impact":"High|Medium|Low","effort":"High|Medium|Low","priority":"Quick Win|Major Project|Fill-in|Thankless Task"}],
  "risk_assessment": [{"risk_factor":"<risk>","impact_level":"High|Medium|Low","mitigation_strategy":"<mitigation>"}],
  "scenario_planning": [{"scenario":"Best Case","action_plan":"<plan>"},{"scenario":"Expected Case","action_plan":"<plan>"},{"scenario":"Worst Case","action_plan":"<plan>"}],
  "csr_esg_roadmap": ["<2-3 realistic initiatives for a small seller>"],
  "assumptions_risk": ["<3-4 strings: 'Assumption: ... Risk: ... Mitigation: ...'>"],
  "final_ceo_summary": ["<3 executive-level sentences grounded in FACTS>"]
}
Give 4 action_priority_matrix items and 4 risk_assessment items.`;
 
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
 
// ═══════════════════════════════════════════════════════════════════════════
// MAIN GENERATOR
// ═══════════════════════════════════════════════════════════════════════════
 
export async function generateProductReport(niche: string, country: string, options: ProductReportOptions = {}) {
  niche = (niche || '').trim();
  const clientName = options.clientName || '[Client Name]';
  const cacheKey = `product_v2_${niche.toLowerCase()}_${country.toLowerCase()}_${JSON.stringify(options)}`;
  const cached = cacheService.get(cacheKey);
  if (cached) return cached;
 
  console.log(`🔍 [${VERSION}] Generating for "${niche}" in ${country}...`);
 
  const countryData = getCountryData(country);
  const countryName = countryData.name;
  const currency = countryData.currency;
  const sym = currency.symbol.trim();
  const industry = detectIndustry(niche);
  const benchmark = getIndustryBenchmarks(country, industry);
  const year = new Date().getFullYear();
 
  // ── 1. LIVE DATA (parallel) ───────────────────────────────────────────────
  const [trendRaw, serpMain, serpBuy, usdToLocal] = await Promise.all([
    getGoogleTrends(niche, country).catch(() => []),
    fetchSerp(niche, country),
    FETCH_BUY_QUERY ? fetchSerp(`buy ${niche}`, country) : Promise.resolve(null),
    getUsdToLocalRate(country, currency.rateToUSD),
  ]);
 
  const trendData: number[] = (Array.isArray(trendRaw) ? trendRaw : []).map((v: any) => Number(v)).filter(v => isFinite(v));
  const trendAvailable = trendData.length >= 3;
 
  // SERP items (classified, NOT discarded)
  const seenUrls = new Set<string>();
  const serpItems: SerpItem[] = [];
  for (const d of [serpMain, serpBuy]) {
    for (const r of d?.organic_results || []) {
      if (!r?.link || r.link.includes('google.com/goto') || seenUrls.has(r.link)) continue;
      seenUrls.add(r.link);
      const host = hostOf(r.link);
      serpItems.push({
        title: safeString(r.title, 'Untitled'),
        link: r.link,
        snippet: safeString(r.snippet, ''),
        host,
        brand: brandOf(host),
        kind: classify(r.link, safeString(r.title, '')),
      });
    }
  }
  const serpTop = serpItems.slice(0, 12);
 
  // Listings & price stats
  const merchant = await loadMerchantListings(niche, country, usdToLocal);
  const listings: Listing[] = [...merchant, ...collectListings([serpMain, serpBuy])];
  const dedup = new Map<string, Listing>();
  listings.forEach(l => dedup.set(`${l.source}|${l.title}|${l.price}`, l));
  const allListings = Array.from(dedup.values());
  const stats = priceStats(allListings);
 
  const nonContent = serpTop.filter(s => s.kind !== 'content');
  const competitionPressure = serpTop.length ? Math.round((nonContent.length / serpTop.length) * 100) : null;
 
  console.log(`✅ [Data] SERP: ${serpTop.length} | listings: ${allListings.length} | trend pts: ${trendData.length}`);
 
  // ── 2. TREND ──────────────────────────────────────────────────────────────
  let trendDirection = 'Unknown';
  let trendLine = 'Google Trends data for this phrase/region was unavailable — assessment is based on search results only.';
  let demandScore: number | null = null;
  if (trendAvailable) {
    const n = Math.min(3, Math.floor(trendData.length / 2));
    const first = trendData.slice(0, n).reduce((a, b) => a + b, 0) / n;
    const last = trendData.slice(-n).reduce((a, b) => a + b, 0) / n;
    const change = first > 0 ? ((last - first) / first) * 100 : 0;
    trendDirection = change > 10 ? 'Rising' : change < -10 ? 'Declining' : 'Stable';
    demandScore = trendDirection === 'Rising' ? 80 : trendDirection === 'Stable' ? 55 : 25;
    trendLine = `12-Month Search Trend: ${sparkline(trendData)}   (${trendDirection}${first > 0 ? `, ${change >= 0 ? '+' : ''}${Math.round(change)}%` : ''})`;
  }
 
  // ── 3. UNIT ECONOMICS (inputs + labelled assumptions) ─────────────────────
  const money = (v: number): string => (Math.abs(v) < 100 ? `${sym}${v.toFixed(2)}` : `${sym}${Math.round(v).toLocaleString()}`);
  const assumptions: Assumption[] = [];
  let econ: ReturnType<typeof computeEconomics> | null = null;
  let econInputs: any = null;
 
  const userPrice = options.sellingPrice && options.sellingPrice > 0 ? options.sellingPrice : null;
  const priceVal = userPrice ?? (stats ? stats.median : null);
  if (priceVal) {
    assumptions.push({
      label: 'Selling price',
      value: money(priceVal),
      source: userPrice ? 'You provided' : `Market median of ${stats!.count} price points`,
    });
    const val = (u: number | undefined, assumed: number, label: string, fmt: (n: number) => string, src: string): number => {
      const v = u !== undefined && u >= 0 ? u : assumed;
      assumptions.push({ label, value: fmt(v), source: u !== undefined && u >= 0 ? 'You provided' : src });
      return v;
    };
    const unitCost = val(options.unitCost, priceVal * 0.35, 'Unit cost (landed)', money, 'ASSUMED 35% of price — replace with your supplier quote');
    const shipping = val(options.shippingCost, priceVal * 0.08, 'Shipping per order', money, 'ASSUMED 8% of price');
    const feePct = val(options.marketplaceFeePct, 10, 'Marketplace + payment fees', n => `${n}%`, 'ASSUMED 10%');
    const returnPct = val(options.returnRatePct, 5, 'Return rate', n => `${n}%`, 'ASSUMED 5%');
    const adCost = val(options.adCostPerOrder, benchmark.cacUSD * usdToLocal, 'Paid acquisition cost / order', money, `Industry benchmark CAC (${industry})`);
    const fixedMonthly = val(options.fixedMonthlyCosts, 300 * usdToLocal, 'Fixed monthly costs', money, 'ASSUMED US$300/month equivalent');
    const paidShare = val(options.paidOrderSharePct, 50, 'Orders from paid channels', n => `${n}%`, 'ASSUMED 50%');
    const startOrders = val(options.startMonthlyOrders, 40, 'Starting orders / month', n => `${Math.round(n)}`, 'ASSUMED 40 orders/month');
    econInputs = { price: priceVal, unitCost, shipping, feePct, adCost, returnPct, fixedMonthly, paidShare, startOrders };
    econ = computeEconomics(econInputs);
  }
  const projection = econ ? projectThreeYears({ price: econInputs.price, blended: econ.blended, fixedMonthly: econInputs.fixedMonthly, startOrders: econInputs.startOrders }) : null;
 
  // ── 4. SCORES (computed) ──────────────────────────────────────────────────
  const marginScore = econ ? clamp(((econ.blendedMarginPct + 10) / 40) * 100) : null;
  const compScore = competitionPressure !== null ? 100 - competitionPressure * 0.8 : null;
  const comps: Array<[number | null, number]> = [[demandScore, 0.3], [marginScore, 0.4], [compScore, 0.3]];
  const avail = comps.filter(([v]) => v !== null) as Array<[number, number]>;
  const viability = avail.length >= 2 ? Math.round(avail.reduce((s, [v, w]) => s + v * w, 0) / avail.reduce((s, [, w]) => s + w, 0)) : null;
  const viabilityLabel = viability === null ? 'INSUFFICIENT DATA' : viability >= 65 ? 'STRONG' : viability >= 45 ? 'MODERATE' : 'WEAK';
 
  const hasUserInputs = !!(userPrice || options.unitCost || options.adCostPerOrder);
  const confidence = Math.round(
    Math.min(serpTop.length / 10, 1) * 30 +
      Math.min((stats?.count || 0) / 8, 1) * 30 +
      (trendAvailable ? 20 : 0) +
      (hasUserInputs ? 20 : 0)
  );
 
  // ── 5. FACTS & COMPETITORS FOR AI ─────────────────────────────────────────
  const competitorsForAI = nonContent.slice(0, 6).map(s => {
    const lp = allListings.find(l => l.source.toLowerCase().includes(s.brand.toLowerCase()) || s.host.includes(l.source.toLowerCase().replace(/\s/g, '')));
    return { brand: s.brand, url: s.link, kind: s.kind, snippet: s.snippet, price: lp ? lp.price : null };
  });
 
  const factsLines = [
    'FACTS (computed from live data; safe to quote):',
    `- Local currency: ${sym}`,
    `- Live results analysed: ${serpTop.length} (${nonContent.length} stores/marketplaces, ${serpTop.length - nonContent.length} content pages)`,
    stats
      ? `- Price points found: ${stats.count}; min ${money(stats.min)}, median ${money(stats.median)}, max ${money(stats.max)}`
      : '- Price points found: none (price data unavailable)',
    `- Trend: ${trendAvailable ? trendDirection : 'unavailable'}`,
    econ
      ? `- Unit economics (assumptions labelled): contribution/order paid ${money(econ.paid)} (${econ.paidMarginPct.toFixed(1)}%), organic ${money(econ.organic)} (${econ.organicMarginPct.toFixed(1)}%)`
      : '- Unit economics: not computed (no price data)',
    `- Competition pressure: ${competitionPressure ?? 'unknown'}${competitionPressure !== null ? '%' : ''}`,
    `- Viability score: ${viability ?? 'insufficient data'}`,
  ];
  assumptions.forEach(a => factsLines.push(`- Assumption: ${a.label} = ${a.value} (${a.source})`));
  const facts = factsLines.join('\n');
 
  const serpText = serpTop.slice(0, 8).map((s, i) => `${i + 1}. ${s.title} | ${s.link} | ${s.snippet.slice(0, 160)}`).join('\n');
  const competitorText = competitorsForAI
    .map(c => `- ${c.brand} (${c.kind}) ${c.url}${c.price ? ` | listed price ${money(c.price)}` : ''} | ${c.snippet.slice(0, 140)}`)
    .join('\n');
 
  // ── 6. AI (3 parallel calls) ──────────────────────────────────────────────
  const [aiA, aiB, aiC] = await runJobs<any>([
    () => callAI('Product-A', buildPromptA(niche, countryName, facts, serpText), niche, country),
    () => callAI('Product-B', buildPromptB(niche, countryName, facts, competitorText), niche, country),
    () => callAI('Product-C', buildPromptC(niche, countryName, facts), niche, country),
  ]);
  const aiOk = { partA: !!aiA, partB: !!aiB, partC: !!aiC };
  const degraded = !aiOk.partA || !aiOk.partB || !aiOk.partC;
 
  // ── 7. CLAIM GUARD ────────────────────────────────────────────────────────
  const corpus = `${facts}\n${serpTop.map(s => `${s.title} ${s.snippet}`).join('\n')}`;
  const corpusNums = new Set((corpus.match(/\d[\d,]*\.?\d*/g) || []).map(n => n.replace(/,/g, '').replace(/\.$/, '')));
  let flagged = 0;
  const guard = (s: string): string => {
    if (!s || s.endsWith('†')) return s;
    const claims = s.match(/\d[\d,]*\.?\d*\s?%|(?:RM|S\$|A\$|C\$|US\$|\$|£|€|₹|₺|₨|Rs\.?|SAR|AED|PKR)\s?\d[\d,]*\.?\d*/gi) || [];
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
  const strs = (x: any): string[] => ensureStringArray(x).map(guard);
 
  // ── 8. NORMALIZE AI OUTPUT (with honest fallbacks) ────────────────────────
  const A: any = aiA || {};
  const B: any = aiB || {};
  const C: any = aiC || {};
 
  const keyInsights = strs(A.key_insights);
  if (!keyInsights.length) {
    keyInsights.push(
      stats ? `Market prices for "${niche}" in ${countryName} range from ${money(stats.min)} to ${money(stats.max)} (median ${money(stats.median)}) across ${stats.count} price points.` : `No reliable price points were found for "${niche}" in ${countryName}.`,
      competitionPressure !== null ? `${competitionPressure}% of the top results are stores or marketplaces, indicating ${competitionPressure >= 70 ? 'high' : competitionPressure >= 40 ? 'moderate' : 'low'} commercial competition.` : 'Competition data was unavailable.',
      trendAvailable ? `Search interest is ${trendDirection.toLowerCase()} over the last 12 months.` : 'Trend data was unavailable; validate demand with first small test orders.'
    );
  }
  const immediateActions = strs(A.immediate_actions);
  if (!immediateActions.length)
    immediateActions.push('Get 3 supplier quotes to replace the assumed unit cost.', 'List 3 competitor products and compare price, reviews and shipping promise.', 'Run a small paid test (or marketplace listing) to validate real conversion.');
 
  const trendAssessment = safeString(A.trend_assessment, trendAvailable ? `Search interest appears ${trendDirection.toLowerCase()} over the last 12 months.` : 'Trend data unavailable; validate demand through a small test launch.');
  const trendSummary = safeString(A.trend_summary, trendAvailable ? `${trendDirection} search interest.` : 'Trend data unavailable.');
 
  const localInsights = strs(A.local_business_insight);
  if (!localInsights.length) localInsights.push(`Local ${countryName} market insights were unavailable; review the compliance and calendar notes below.`);
 
  let personas: Array<{ demographics: string; pain_points: string; goals: string; buying_triggers: string }> = (Array.isArray(A.consumer_persona) ? A.consumer_persona : [])
    .map((p: any) => {
      let d = p?.demographics;
      if (d && typeof d === 'object') d = ['age', 'gender', 'location', 'occupation', 'income'].map(k => d[k]).filter(Boolean).join(', ');
      return {
        demographics: guard(safeString(d, '')),
        pain_points: guard(safeString(p?.pain_points, '')),
        goals: guard(safeString(p?.goals, '')),
        buying_triggers: guard(safeString(p?.buying_triggers, '')),
      };
    })
    .filter((p: any) => p.demographics && p.pain_points && p.goals && p.buying_triggers);
  if (personas.length < 2) {
    personas = [
      { demographics: `Price-sensitive online shopper in ${countryName} comparing marketplaces (hypothesis)`, pain_points: 'Unsure which seller is trustworthy; compares price across several listings', goals: `Find a reliable ${niche} option at a fair price`, buying_triggers: 'Clear reviews, fast delivery promise and easy returns' },
      { demographics: `Quality-focused buyer in ${countryName} willing to pay a premium (hypothesis)`, pain_points: 'Low-quality or counterfeit listings and weak after-sales support', goals: `Buy a durable ${niche} product with warranty`, buying_triggers: 'Brand credibility, verified reviews and local support' },
    ];
  }
 
  const marketingChannels = strs(A.marketing_channels);
  if (!marketingChannels.length) marketingChannels.push('Marketplace listings with optimized titles and images', 'Short-form video and social proof (UGC)', 'Search ads on high-intent product keywords', 'Email/WhatsApp follow-ups for repeat orders');
  const growthAccelerators = strs(A.growth_accelerators);
  if (!growthAccelerators.length) growthAccelerators.push('Bundle offers to raise average order value', 'Review-collection flow after delivery', 'Referral code for first customers');
  const coldStart = strs(A.cold_start_strategy);
  if (!coldStart.length) coldStart.push('Sell to your own network and local groups for the first 5 orders', 'Offer a launch discount in exchange for honest reviews', 'List on one marketplace first to borrow its traffic');
  let launchPlan = strs(A.launch_action_plan);
  if (!launchPlan.length)
    launchPlan = ['30 Days: validate supplier quotes, finalize pricing and list the product.', '60 Days: run small paid/organic tests and fix conversion issues.', '90 Days: scale the best channel and set reorder/stock rules.'];
  const sentiment = strs(A.customer_sentiment_themes);
  if (!sentiment.length) sentiment.push('Customer sentiment data unavailable — no review/discussion snippets were retrieved. Collect reviews from competing listings manually.');
  const valueProp = strs(A.client_value_proposition);
  if (!valueProp.length) valueProp.push(`Clear view of the ${niche} price landscape in ${countryName}.`, 'Transparent unit-economics model with labelled assumptions.', 'Prioritized launch plan based on live market evidence.');
 
  // Competitor benchmark (real brands only)
  const aiPos: any[] = Array.isArray(B.competitor_positioning) ? B.competitor_positioning : [];
  const benchmarkRows = competitorsForAI.slice(0, 5).map(c => {
    const m = aiPos.find((x: any) => String(x?.brand || '').toLowerCase() === c.brand.toLowerCase());
    return {
      brand: c.brand,
      type: cap(c.kind),
      price: c.price ? money(c.price) : 'Price unavailable',
      url: c.url,
      market_position: guard(safeString(m?.market_position, 'Active in the local results for this product.')),
      gap: guard(safeString(m?.gap, 'Differentiate on service, bundles or localized support.')),
    };
  });
 
  const competitionAnalysis = strs(B.competition_analysis);
  if (!competitionAnalysis.length) competitionAnalysis.push(competitorsForAI.length ? `Top commercial results: ${competitorsForAI.map(c => c.brand).join(', ')}. Review each listing's price, reviews and delivery promise.` : 'No competing store or marketplace results were retrieved for this query.');
  const sourcing = strs(B.sourcing_analysis);
  if (!sourcing.length) sourcing.push('Request quotes from at least 3 suppliers and compare MOQ, lead time and quality samples.', 'Order samples before committing to volume.', 'Confirm landed cost (shipping, duties, taxes) before fixing your price.');
 
  const logistics: Array<{ risk: string; likelihood: string; impact: string; mitigation: string }> = (Array.isArray(B.logistics_risk_map) ? B.logistics_risk_map : [])
    .map((r: any) => ({ risk: guard(safeString(r?.risk, '')), likelihood: normLevel(r?.likelihood), impact: normLevel(r?.impact), mitigation: guard(safeString(r?.mitigation, 'To be defined.')) }))
    .filter((r: any) => r.risk);
  if (!logistics.length)
    logistics.push(
      { risk: 'Supplier delays or stock-outs', likelihood: 'Medium', impact: 'High', mitigation: 'Keep a backup supplier and safety stock.' },
      { risk: 'Last-mile delivery failures / returns', likelihood: 'Medium', impact: 'Medium', mitigation: 'Use reliable couriers and a clear returns policy.' },
      { risk: 'Customs or duty changes on imports', likelihood: 'Low', impact: 'High', mitigation: 'Recalculate landed cost regularly and keep price buffers.' }
    );
 
  // Pricing tiers: computed prices + AI features
  const aiTiers: any[] = Array.isArray(B.pricing_tiers) ? B.pricing_tiers : [];
  const tierDefs: Array<[string, number | null]> = [['Value', stats ? stats.p25 : null], ['Core', stats ? stats.median : null], ['Premium', stats ? stats.p75 : null]];
  const tiers = tierDefs.map(([name, price]) => {
    const t = aiTiers.find((x: any) => String(x?.tier_name || '').toLowerCase().startsWith(name.toLowerCase())) || {};
    return {
      tier: name,
      price: price !== null ? money(price) : 'Price data unavailable',
      features: guard(safeString(t.features, name === 'Value' ? 'Essential features, competitive price' : name === 'Core' ? 'Balanced features and reliability' : 'Premium quality, warranty and service')),
      audience: guard(safeString(t.target_audience, name === 'Value' ? 'Price-sensitive buyers' : name === 'Core' ? 'Mainstream buyers' : 'Quality-focused buyers')),
    };
  });
 
  // Strategy part C
  const swot = normalizeSwot(C.swot_analysis);
  const swotFallback: Record<string, string[]> = {
    Strengths: ['Agility to test products and prices quickly', 'Ability to differentiate on local service'],
    Weaknesses: ['No brand awareness or reviews at launch', 'Limited purchasing power versus established sellers'],
    Opportunities: [stats ? 'Gap between value and premium price tiers can be filled' : 'Underserved local niches can be tested cheaply', 'Bundles and better after-sales service'],
    Threats: ['Price competition from marketplaces and cross-border sellers', 'Supply, currency and shipping-cost fluctuations'],
  };
  swot.forEach(g => {
    if (!g.points.length) g.points = swotFallback[g.type] || [];
    g.points = g.points.map(guard);
  });
 
  const matrix: Array<{ task: string; impact: string; effort: string; priority: string }> = (Array.isArray(C.action_priority_matrix) ? C.action_priority_matrix : [])
    .map((m: any) => ({ task: guard(safeString(m?.task, '')), impact: normLevel(m?.impact), effort: normLevel(m?.effort), priority: normPriority(m?.priority) }))
    .filter((m: any) => m.task);
  if (!matrix.length)
    matrix.push(
      { task: 'Validate supplier quote and landed cost', impact: 'High', effort: 'Low', priority: 'Quick Win' },
      { task: 'Create optimized marketplace listing', impact: 'High', effort: 'Medium', priority: 'Quick Win' },
      { task: 'Run a small paid traffic test', impact: 'Medium', effort: 'Medium', priority: 'Major Project' },
      { task: 'Build brand website and email list', impact: 'Medium', effort: 'High', priority: 'Major Project' }
    );
 
  const risks: Array<{ risk: string; impact: string; mitigation: string }> = (Array.isArray(C.risk_assessment) ? C.risk_assessment : [])
    .map((r: any) => ({ risk: guard(safeString(r?.risk_factor || r?.risk, '')), impact: normLevel(r?.impact_level || r?.impact), mitigation: guard(safeString(r?.mitigation_strategy || r?.mitigation, 'To be defined.')) }))
    .filter((r: any) => r.risk);
  if (!risks.length)
    risks.push(
      { risk: 'Margin squeeze from price wars', impact: 'High', mitigation: 'Differentiate with bundles/service; monitor competitor prices weekly.' },
      { risk: 'Weak conversion on first listings', impact: 'Medium', mitigation: 'Test images, titles and offers in small batches.' },
      { risk: 'Supply or currency shocks', impact: 'Medium', mitigation: 'Keep price buffers and backup suppliers.' }
    );
 
  const scenarioPlans: Array<{ scenario: string; plan: string }> = (Array.isArray(C.scenario_planning) ? C.scenario_planning : [])
    .map((s: any) => ({ scenario: safeString(s?.scenario, ''), plan: guard(safeString(s?.action_plan, '')) }))
    .filter((s: any) => s.scenario && s.plan);
  if (!scenarioPlans.length)
    scenarioPlans.push(
      { scenario: 'Best Case', plan: 'Scale the winning channel, negotiate better supplier terms, add complementary products.' },
      { scenario: 'Expected Case', plan: 'Keep spend lean, optimize conversion and reinvest profit into the best-performing channel.' },
      { scenario: 'Worst Case', plan: 'Pause paid spend, sell remaining stock via marketplaces and pivot to a better-margin variant.' }
    );
 
  const csr = strs(C.csr_esg_roadmap);
  if (!csr.length) csr.push('Use recyclable packaging where possible.', 'Be transparent about product origin and warranty.');
  const assumptionNotes = strs(C.assumptions_risk);
  if (!assumptionNotes.length)
    assumptionNotes.push('Assumption: Market median price is a fair reference for your pricing. Risk: Listings may include different quality levels. Mitigation: Compare like-for-like specs.', 'Assumption: Unit cost and fees match the labelled assumptions. Risk: Actual costs differ. Mitigation: Replace with real quotes before launch.');
  const ceoSummary = strs(C.final_ceo_summary);
  if (!ceoSummary.length)
    ceoSummary.push(
      `Viability for "${niche}" in ${countryName} is assessed as ${viabilityLabel}${viability !== null ? ` (score ${viability}/100)` : ''}, with data confidence at ${confidence}/100.`,
      econ ? `At the market median price, blended contribution is ${money(econ.blended)} per order (${econ.blendedMarginPct.toFixed(1)}%), based on labelled assumptions.` : 'Unit economics could not be computed without price data.',
      'Validate supplier cost and run a small test before committing significant capital.'
    );
 
  // ── 9. DATA LIMITATIONS ───────────────────────────────────────────────────
  const dataLimitations: string[] = [
    trendAvailable ? 'Google Trends gives a normalized interest index, not absolute demand.' : 'Google Trends data for this phrase in the target region was unavailable.',
    stats ? `Price landscape is based on ${stats.count} price points from shopping/structured search results${merchant.length ? ' and a merchant data provider' : ''}; it may not cover all sellers.` : 'No price points were retrieved; price-dependent sections are limited.',
    'Unit economics and projections use the assumptions listed in the Assumptions table; replace them with your own numbers.',
    'Competitor list is limited to what appears in live search results and is not exhaustive.',
    'No verified case studies or customer quotes are included.',
  ];
  if (flagged > 0) dataLimitations.push(`${flagged} AI-written statements contain figures not found in the retrieved sources and are marked †.`);
  if (!serpTop.length) dataLimitations.push('Live SERP data was unavailable.');
 
  // ═════════════════════════════════════════════════════════════════════════
  // MARKDOWN
  // ═════════════════════════════════════════════════════════════════════════
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const reference = `MKT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const LINE = '━'.repeat(68);
  const md: string[] = [];
  let n = 0;
  const sec = (title: string) => md.push(`\n${++n}. ${title}\n${LINE}\n`);
  const secPlain = (title: string) => md.push(`\n${title}\n${LINE}\n`);
 
  md.push(`${LINE}
MusePRO
Market Intelligence & Strategic Modeling
${LINE}
 
                PRODUCT INTELLIGENCE REPORT
 
Prepared For:      ${clientName}
Date:              ${today}
Reference:         ${reference}
Classification:    CONFIDENTIAL
 
Product / Niche:   ${niche}
Target Market:     ${countryName}
Local Currency:    ${sym}
${LINE}
 
🎯 HEADLINE:
"${keyInsights[0]}"
 
📊 DASHBOARD (computed from live data)
${LINE}
${viability !== null ? barChart('Viability Score', viability) : '⚪ Viability Score             insufficient data'}
${demandScore !== null ? barChart('Demand Signal (trend)', demandScore) : '⚪ Demand Signal (trend)       unavailable'}
${marginScore !== null ? barChart('Margin Health (blended)', Math.round(marginScore)) : '⚪ Margin Health              no price data'}
${competitionPressure !== null ? barChart('Competition Pressure', competitionPressure) : '⚪ Competition Pressure        unknown'}
${barChart('Data Confidence', confidence)}
 
Overall Verdict:   ${viabilityLabel}
${LINE}`);
 
  sec('CLIENT VALUE PROPOSITION');
  valueProp.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('EXECUTIVE BRIEF');
  keyInsights.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
  md.push('\nPriority Actions:');
  immediateActions.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('TREND ASSESSMENT');
  md.push(trendLine);
  md.push(`\n${trendAssessment}`);
 
  sec('MARKET PRICE LANDSCAPE');
  if (stats) {
    md.push(`Based on ${stats.count} price points (outliers removed).\n`);
    md.push(`| Min | P25 | Median | P75 | Max |
|-----|-----|--------|-----|-----|
| ${money(stats.min)} | ${money(stats.p25)} | ${money(stats.median)} | ${money(stats.p75)} | ${money(stats.max)} |`);
    const buckets = 5;
    const span = (stats.max - stats.min) / buckets || 1;
    const counts = Array.from({ length: buckets }, () => 0);
    stats.prices.forEach(p => counts[Math.min(buckets - 1, Math.floor((p - stats.min) / span))]++);
    md.push('\nPrice distribution:');
    counts.forEach((c, i) => md.push(`  ${money(stats.min + i * span)} – ${money(stats.min + (i + 1) * span)}  ${'█'.repeat(c)} ${c}`));
    md.push(`\n| Seller | Product | Price | Source |
|--------|---------|-------|--------|`);
    allListings
      .slice()
      .sort((a, b) => a.price - b.price)
      .slice(0, 12)
      .forEach(l => md.push(`| ${cell(l.source)} | ${cell(l.title.slice(0, 70))} | ${money(l.price)} | ${l.origin} |`));
  } else {
    md.push('Price data unavailable: no shopping or structured price results were retrieved for this query. Connect a merchant data provider (e.g. DataForSEO Merchant) or provide your own selling price to unlock pricing and unit-economics sections.');
  }
 
  sec('COMPETITOR BENCHMARK');
  if (benchmarkRows.length) {
    md.push(`| Brand | Type | Price | Market Position | Gap |
|-------|------|-------|-----------------|-----|`);
    benchmarkRows.forEach(c => md.push(`| ${cell(c.brand)} | ${c.type} | ${c.price} | ${cell(c.market_position)} | ${cell(c.gap)} |`));
    md.push('\nSources:');
    benchmarkRows.forEach(c => md.push(`  - ${c.brand}: ${c.url}`));
  } else {
    md.push('Competitor data unavailable: no store or marketplace results were retrieved.');
  }
 
  sec('COMPETITION & SATURATION ANALYSIS');
  competitionAnalysis.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('CONSUMER PERSONAS (HYPOTHESES TO VALIDATE)');
  personas.slice(0, 3).forEach((p, i) => {
    md.push(`Persona #${i + 1}:`);
    md.push(`  Demographics: ${p.demographics}`);
    md.push(`  Pain Points: ${p.pain_points}`);
    md.push(`  Goals: ${p.goals}`);
    md.push(`  Buying Triggers: ${p.buying_triggers}\n`);
  });
 
  sec('PRICING STRATEGY & PRODUCT VIABILITY');
  md.push(`| Tier | Price Point | Features | Target |
|------|-------------|----------|--------|`);
  tiers.forEach(t => md.push(`| ${t.tier} | ${t.price} | ${cell(t.features)} | ${cell(t.audience)} |`));
  if (stats) md.push('\nTier prices are the market P25 / median / P75 — position yours deliberately, not by guess.');
 
  sec('UNIT ECONOMICS');
  if (econ && econInputs) {
    md.push(`| Input | Value | Source |
|-------|-------|--------|`);
    assumptions.forEach(a => md.push(`| ${cell(a.label)} | ${cell(a.value)} | ${cell(a.source)} |`));
    md.push(`
| Per order | Organic / Marketplace | Paid Acquisition |
|-----------|----------------------|------------------|
| Revenue | ${money(econInputs.price)} | ${money(econInputs.price)} |
| Landed unit cost | -${money(econInputs.unitCost)} | -${money(econInputs.unitCost)} |
| Shipping | -${money(econInputs.shipping)} | -${money(econInputs.shipping)} |
| Fees | -${money(econ.fee)} | -${money(econ.fee)} |
| Returns allowance | -${money(econ.returns)} | -${money(econ.returns)} |
| Ad cost | ${money(0)} | -${money(econInputs.adCost)} |
| **Contribution** | **${money(econ.organic)} (${econ.organicMarginPct.toFixed(1)}%)** | **${money(econ.paid)} (${econ.paidMarginPct.toFixed(1)}%)** |`);
    md.push(`\n• Max ad cost per order before losing money: ${money(econ.maxCpa)}`);
    md.push(`• Break-even ROAS: ${econ.breakEvenRoas ? `${econ.breakEvenRoas.toFixed(2)}x` : 'not achievable at these costs'}`);
    md.push(`• Break-even orders / month (fixed costs ${money(econInputs.fixedMonthly)}): organic ${econ.breakEvenOrdersOrganic ? Math.ceil(econ.breakEvenOrdersOrganic) : 'n/a'} | paid ${econ.breakEvenOrdersPaid ? Math.ceil(econ.breakEvenOrdersPaid) : 'n/a'} | blended ${econ.breakEvenOrdersBlended ? Math.ceil(econ.breakEvenOrdersBlended) : 'n/a'}`);
    if (econ.paid <= 0) md.push('\n⚠️ At these assumptions, paid acquisition loses money per order. Improve margin (cost, price, bundles) or rely on organic/marketplace channels first.');
  } else {
    md.push('Unit economics not computed: no market price data and no selling price provided. Provide sellingPrice (and ideally unitCost) to generate this section.');
  }
 
  sec('3-YEAR PROJECTION (SCENARIO-BASED, ILLUSTRATIVE)');
  if (projection && econ) {
    md.push(`Assumed monthly order growth: Year 1 ${projection.growth[0] * 100}%, Year 2 ${projection.growth[1] * 100}%, Year 3 ${projection.growth[2] * 100}%. Scenarios scale starting orders by 0.5x / 1x / 1.5x. Net = orders x blended contribution - fixed costs. This is NOT a forecast.\n`);
    md.push(`| Scenario | Year | Orders | Revenue | Net after fixed costs |
|----------|------|--------|---------|-----------------------|`);
    projection.rows.forEach(r => md.push(`| ${r.scenario} | Y${r.year} | ${r.orders.toLocaleString()} | ${money(r.revenue)} | ${money(r.net)} |`));
    md.push('\nScenario action plans:');
    scenarioPlans.forEach((s, i) => md.push(`  ${i + 1}. ${s.scenario}: ${s.plan}`));
  } else {
    md.push('Projection not computed (requires price data or your selling price).');
    md.push('\nScenario action plans:');
    scenarioPlans.forEach((s, i) => md.push(`  ${i + 1}. ${s.scenario}: ${s.plan}`));
  }
 
  sec('SOURCING & SUPPLIER ANALYSIS');
  sourcing.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('MARKETING & SALES CHANNELS');
  marketingChannels.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('LOCAL MARKET CONTEXT, COMPLIANCE & SEASONALITY');
  md.push('💡 LOCAL INSIGHTS:');
  localInsights.slice(0, 3).forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
  md.push('\n⚖️ REGULATIONS (country database):');
  md.push(`- Data Privacy: ${countryData.regulations.dataPrivacy.law}`);
  md.push(`- Authority: ${countryData.regulations.dataPrivacy.authority}`);
  md.push(`- Tax Framework: ${countryData.regulations.tax.framework}`);
  md.push(`- Business Registration: ${countryData.regulations.businessRegistration.authority}`);
  countryData.regulations.compliance.forEach((c: string) => md.push(`- Compliance: ${c}`));
  md.push('\n📅 SEASONAL CALENDAR (plan stock and promotions):');
  countryData.calendar.forEach((c: any) => {
    const icon = c.contentPriority === 'MAXIMUM' || c.contentPriority === 'HIGH' ? '🟢' : c.contentPriority === 'MEDIUM' ? '🟡' : '🔴';
    md.push(`${icon} ${c.period}: ${c.event} (${c.contentPriority})`);
  });
 
  sec('LOGISTICS & SUPPLY CHAIN RISK MAP');
  md.push(`| # | Risk | Likelihood | Impact | Mitigation |
|---|------|------------|--------|------------|`);
  logistics.forEach((r, i) => md.push(`| ${i + 1} | ${cell(r.risk)} | ${r.likelihood} | ${r.impact} | ${cell(r.mitigation)} |`));
 
  sec('COLD-START STRATEGY (FIRST 5 CUSTOMERS)');
  coldStart.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('GROWTH ACCELERATORS');
  growthAccelerators.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('30-60-90 DAY LAUNCH ACTION PLAN');
  launchPlan.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('SWOT ANALYSIS');
  swot.forEach(g => {
    md.push(`  ${g.type}:`);
    g.points.forEach(p => md.push(`    • ${p}`));
    md.push('');
  });
 
  sec('ACTION PRIORITY MATRIX (IMPACT vs. EFFORT)');
  md.push(`| # | Task | Impact | Effort | Priority |
|---|------|--------|--------|----------|`);
  matrix.forEach((m, i) => md.push(`| ${i + 1} | ${cell(m.task)} | ${m.impact} | ${m.effort} | ${m.priority} |`));
 
  sec('RISK ASSESSMENT');
  md.push(`| # | Risk Factor | Impact | Mitigation |
|---|-------------|--------|------------|`);
  risks.forEach((r, i) => md.push(`| ${i + 1} | ${cell(r.risk)} | ${r.impact} | ${cell(r.mitigation)} |`));
 
  sec('ASSUMPTIONS & RISK NOTES');
  assumptionNotes.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('CUSTOMER SENTIMENT SIGNALS');
  md.push('(Themes inferred only from retrieved search snippets; not verified customer quotes.)');
  sentiment.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('CSR & ESG ROADMAP');
  csr.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('FINAL CEO SUMMARY');
  ceoSummary.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
 
  sec('CASE STUDIES');
  md.push('No verified case studies available. Case studies will be added only with permissioned client data and dated analytics exports.');
 
  secPlain('EVIDENCE & SOURCES (Live Search Data)');
  if (serpTop.length) {
    md.push(`| # | Type | Title | URL | Snippet |
|---|------|-------|-----|---------|`);
    serpTop.forEach((s, i) => md.push(`| ${i + 1} | ${cap(s.kind)} | ${cell(s.title)} | ${cell(s.link)} | ${cell(s.snippet || 'N/A')} |`));
  } else {
    md.push('No live search data available.');
  }
 
  secPlain('DATA VALIDATION & CITATIONS');
  if (serpTop.length) serpTop.slice(0, 5).forEach((s, i) => md.push(`  ${i + 1}. ${s.title} - ${s.link}`));
  else md.push('  No citations available.');
  md.push(`\nData confidence: ${confidence}/100 (search results ${Math.min(serpTop.length, 10)}/10, price points ${stats?.count || 0}, trend ${trendAvailable ? 'yes' : 'no'}, your inputs ${hasUserInputs ? 'yes' : 'no'}).`);
 
  secPlain('METHODOLOGY & DATA LIMITATIONS');
  dataLimitations.forEach((x, i) => md.push(`  ${i + 1}. ${x}`));
  md.push(`
This report is based on research conducted on ${today} from:
 
• Live Search Engine Results (SERP) and shopping results via SerpAPI / ScraperAPI / Serper
• Merchant price data${merchant.length ? ' (provider connected)' : ' (no provider connected)'}
• 12-Month Search Trend via Google Trends — where available
• Real-time exchange rate (1 USD = ${usdToLocal.toFixed(4)} ${currency.code})
• MusePRO Country Database (${countryName}) and ${industry.toUpperCase()} benchmarks
• Computed unit economics using the labelled assumptions above
• Strategic synthesis by MusePRO Senior Research Division
 
† = AI-written figure not found in the retrieved sources; treat as unverified.`);
 
  md.push(`
${LINE}
DISCLAIMER
${LINE}
This report is for informational purposes only and does not constitute legal, tax, or financial advice. Projections are illustrative and depend on the assumptions shown. Please consult qualified professionals before making business decisions.
${LINE}
`);
 
  const markdown = md.join('\n');
 
  // ═════════════════════════════════════════════════════════════════════════
  // RESULT
  // ═════════════════════════════════════════════════════════════════════════
  const analysis: any = {
    key_insights: keyInsights,
    immediate_actions: immediateActions,
    trend_summary: trendSummary,
    trend_assessment: trendAssessment,
    local_business_insight: localInsights,
    consumer_persona: personas,
    pricing_tiers: tiers,
    price_stats: stats ? { count: stats.count, min: stats.min, p25: stats.p25, median: stats.median, p75: stats.p75, max: stats.max } : null,
    unit_economics: econ ? { inputs: econInputs, assumptions, ...econ } : null,
    projection_3y: projection ? projection.rows : [],
    competitor_benchmark: benchmarkRows,
    competition_analysis: competitionAnalysis,
    sourcing_analysis: sourcing,
    marketing_channels: marketingChannels,
    growth_accelerators: growthAccelerators,
    launch_action_plan: launchPlan,
    logistics_risk_map: logistics,
    cold_start_strategy: coldStart,
    csr_esg_roadmap: csr,
    swot_analysis: swot,
    action_priority_matrix: matrix,
    risk_assessment: risks,
    scenario_planning: scenarioPlans,
    assumptions_risk: assumptionNotes,
    customer_sentiment: sentiment,
    client_value_proposition: valueProp,
    final_ceo_summary: ceoSummary,
    data_limitations: dataLimitations,
    case_studies: [],
    scores: { viability, viabilityLabel, demandScore, marginScore, competitionPressure, confidence },
  };
 
  const result = {
    niche,
    country,
    type: 'product',
    data: analysis,
    keywords: [],
    serp_landscape: serpTop.map((s, i) => ({ position: i + 1, title: s.title, link: s.link, type: s.kind, snippet: s.snippet })),
    markdown,
    trend_summary: trendSummary,
    chart_data: {
      trend_12m: trendAvailable ? trendData.map((v: number, i: number) => ({ month: `M${i + 1}`, value: v })) : [],
      traffic_forecast_6m: [],
      market_share: [],
      price_distribution: stats ? stats.prices.map(p => ({ price: Math.round(p * 100) / 100 })) : [],
      projection_3y: projection ? projection.rows : [],
    },
    traffic_estimate: 0,
    metadata: {
      version: VERSION,
      countryName,
      industry,
      currency: currency.code,
      usdToLocalRate: usdToLocal,
      serpCount: serpTop.length,
      listingCount: allListings.length,
      merchantProviderListings: merchant.length,
      trendAvailable,
      viability,
      confidence,
      flaggedClaims: flagged,
      aiParts: aiOk,
      degraded,
    },
  };
 
  cacheService.set(cacheKey, result, degraded ? CACHE_TTL_DEGRADED : CACHE_TTL_OK);
  return result;
}
 
