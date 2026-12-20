// src/services/serpapi.extra.ts - v1.0
// Extra SerpAPI endpoints used by the SEO report:
//   * google_autocomplete   -> real search suggestions (with Google's relevance score)
//   * google_trends         -> RELATIVE interest of up to 5 queries compared in one call
// Both use the same SerpAPI key as your existing ./serpapi wrapper.
// Key lookup: setSerpApiKey() > SERPAPI_KEY > SERPAPI_API_KEY > SERP_API_KEY.
// Every function returns an empty result (never throws) if the key is missing or a call fails.
// Cost: 1 SerpAPI search credit per call.

const g: any = globalThis as any;
let overrideKey = '';

export const setSerpApiKey = (key: string): void => {
  overrideKey = key;
};

export const getSerpApiKey = (): string => overrideKey || g.process?.env?.SERPAPI_KEY || g.process?.env?.SERPAPI_API_KEY || g.process?.env?.SERP_API_KEY || '';

export const isSerpApiExtrasAvailable = (): boolean => !!getSerpApiKey() && typeof g.fetch === 'function';

// Google's "gl" country parameter (the UK is "uk", not "gb")
const glOf = (country: string): string => {
  const c = country.toLowerCase();
  return c === 'gb' ? 'uk' : c;
};

async function call(params: Record<string, string>, timeoutMs = 15000): Promise<any | null> {
  const key = getSerpApiKey();
  if (!key || typeof g.fetch !== 'function') return null;
  const qs = Object.entries({ ...params, api_key: key })
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const ctrl = typeof g.AbortController === 'function' ? new g.AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : undefined;
  try {
    const res = await g.fetch(`https://serpapi.com/search.json?${qs}`, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res || !res.ok) return null;
    const json = await res.json();
    if (json?.error) return null;
    return json;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface Suggestion {
  value: string;
  relevance: number; // Google's relevance score for the suggestion (higher = stronger)
}

// Real autocomplete suggestions for a prefix, localized to the country
export async function serpApiAutocomplete(q: string, country: string): Promise<Suggestion[]> {
  const json = await call({ engine: 'google_autocomplete', q, gl: glOf(country), hl: 'en' });
  const arr: any[] = Array.isArray(json?.suggestions) ? json.suggestions : [];
  return arr
    .filter(s => s?.value && (s.type === undefined || s.type === 'QUERY'))
    .map(s => ({ value: String(s.value).toLowerCase().trim(), relevance: Number(s.relevance) || 0 }))
    .filter(s => s.value.length > 0);
}

// Average Google Trends interest (0-100, relative to the highest term in THE SAME call) for up to 5 queries.
// Values are only comparable between terms of the same call -> always include a common anchor term.
export async function serpApiTrendsAverages(queries: string[], country: string): Promise<Map<string, number> | null> {
  if (!queries.length || queries.length > 5) return null;
  const json = await call({
    engine: 'google_trends',
    q: queries.join(','),
    data_type: 'TIMESERIES',
    geo: country.toUpperCase(),
    date: 'today 12-m',
  });
  const out = new Map<string, number>();
  const averages = json?.interest_over_time?.averages;
  if (Array.isArray(averages) && averages.length) {
    averages.forEach((a: any) => out.set(String(a.query).toLowerCase().trim(), Number(a.value) || 0));
  } else {
    const timeline = json?.interest_over_time?.timeline_data;
    if (Array.isArray(timeline)) {
      const sums = new Map<string, { s: number; n: number }>();
      timeline.forEach((row: any) =>
        (row?.values || []).forEach((v: any) => {
          const q = String(v?.query).toLowerCase().trim();
          const x = Number(v?.extracted_value ?? v?.value) || 0;
          const c = sums.get(q) || { s: 0, n: 0 };
          c.s += x;
          c.n += 1;
          sums.set(q, c);
        })
      );
      sums.forEach((c, q) => out.set(q, c.n ? c.s / c.n : 0));
    }
  }
  return out.size ? out : null;
}
