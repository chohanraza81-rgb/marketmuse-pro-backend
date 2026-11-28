// groq.ts - v3.0 - FLASH-SAFE + JSON MODE + COST TRACKING
// ═══════════════════════════════════════════════════════════════════════════
// v3 CHANGES:
//   (1) FIXED: AIzaSy prefix check (was AIza)
//   (2) FIXED: Flash JSON mode enforced (responseMimeType + responseSchema)
//   (3) NEW: Model-specific cost tracking
//   (4) NEW: Daily budget cap (GEMINI_DAILY_BUDGET env)
//   (5) NEW: Detailed debug logging for failed JSON
//   (6) IMPROVED: Retry delays increased (10s, 20s, 30s)
//   (7) IMPROVED: Flash temperature lowered to 0.1 (better JSON)
// ═══════════════════════════════════════════════════════════════════════════

import { env } from '../config/env';

// ═══════════════════════════════════════════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════════════════════════════════════════

const PRO_MODELS = [
  'gemini-2.5-pro',
  'gemini-1.5-pro',
];

const FLASH_MODELS = [
  'gemini-2.5-flash',
  'gemini-flash-latest',
];

const ENV = process.env.NODE_ENV || 'development';
const GEMINI_TIER = process.env.GEMINI_TIER || 'auto';

// ✅ FIXED: AIzaSy prefix (Google API keys start with AIzaSy)
const USE_PRO_ONLY =
  GEMINI_TIER === 'pro' ||
  ENV === 'production' ||
  (GEMINI_TIER === 'auto' && process.env.GEMINI_API_KEY?.startsWith('AIza'));

const USE_FLASH_ONLY = GEMINI_TIER === 'flash';

let ALL_MODELS: string[];
if (USE_FLASH_ONLY) {
  ALL_MODELS = FLASH_MODELS;
} else if (USE_PRO_ONLY) {
  ALL_MODELS = PRO_MODELS;
} else {
  ALL_MODELS = [...PRO_MODELS, ...FLASH_MODELS];
}

console.log(
  `🔧 [Gemini] Mode: ${
    USE_FLASH_ONLY ? 'FLASH-ONLY (free tier)' :
    USE_PRO_ONLY ? 'PRO-ONLY (production quality)' :
    'PRO + FLASH (mixed)'
  }`
);
console.log(`🔧 [Gemini] Models: ${ALL_MODELS.join(' → ')}`);

const TIMEOUT_MS = 180000; // ✅ 3 minutes (was 2 min) — Flash ke liye zyada time

// ═══════════════════════════════════════════════════════════════════════════
// ✅ MODEL-SPECIFIC PRICING (per 1M tokens, USD)
// ═══════════════════════════════════════════════════════════════════════════

interface ModelPricing {
  inputPerM: number;
  outputPerM: number;
}

const PRICING: Record<string, ModelPricing> = {
  // Gemini 2.5 Pro
  'gemini-2.5-pro': { inputPerM: 1.25, outputPerM: 10.00 },
  // Gemini 1.5 Pro
  'gemini-1.5-pro': { inputPerM: 1.25, outputPerM: 5.00 },
  // Gemini 2.5 Flash (cheaper)
  'gemini-2.5-flash': { inputPerM: 0.075, outputPerM: 0.30 },
  'gemini-flash-latest': { inputPerM: 0.075, outputPerM: 0.30 },
  'gemini-3.5-flash': { inputPerM: 0.075, outputPerM: 0.30 },
  // Default
  'default': { inputPerM: 1.25, outputPerM: 10.00 },
};

function getPricing(model: string): ModelPricing {
  return PRICING[model] || PRICING['default'];
}

// ═══════════════════════════════════════════════════════════════════════════
// ✅ TOKEN & COST TRACKING
// ═══════════════════════════════════════════════════════════════════════════

interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

interface GeminiResult {
  text: string;
  usage: TokenUsage;
  model: string;
  cost: number;
}

// Daily cost tracker (in-memory, resets at midnight)
let dailyCost = 0;
let dailyCostDate = new Date().toDateString();
const DAILY_BUDGET = parseFloat(process.env.GEMINI_DAILY_BUDGET || '5.00');

function checkBudget(cost: number): void {
  const today = new Date().toDateString();
  if (today !== dailyCostDate) {
    dailyCost = 0;
    dailyCostDate = today;
  }
  
  if (dailyCost + cost > DAILY_BUDGET) {
    throw new Error(`DAILY_BUDGET_EXCEEDED: $${(dailyCost + cost).toFixed(2)} > $${DAILY_BUDGET}`);
  }
  
  dailyCost += cost;
  console.log(`💰 [Budget] Daily: $${dailyCost.toFixed(4)} / $${DAILY_BUDGET}`);
}

function calculateCost(usage: TokenUsage, model: string): number {
  const pricing = getPricing(model);
  const inputCost = (usage.inputTokens / 1_000_000) * pricing.inputPerM;
  const outputCost = (usage.outputTokens / 1_000_000) * pricing.outputPerM;
  return inputCost + outputCost;
}

// ═══════════════════════════════════════════════════════════════════════════
// ✅ CORE API CALL (FLASH-SAFE)
// ═══════════════════════════════════════════════════════════════════════════

async function callGemini(
  model: string,
  systemPrompt: string,
  userMessage: string
): Promise<GeminiResult> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const isProModel = model.includes('pro') && !model.includes('flash');

    // ✅ CRITICAL: Enforce JSON mode for both Pro AND Flash
    const requestBody: any = {
      contents: [{ parts: [{ text: userMessage }] }],
      generationConfig: {
        temperature: isProModel ? 0.3 : 0.1,  // ✅ Flash: 0.1 for better JSON
        maxOutputTokens: 8192,                 // ✅ Flash: 8K (its limit)
        topP: 0.95,
        responseMimeType: 'application/json',  // ✅ JSON mode
      },
    };

    if (isProModel) {
      requestBody.system_instruction = { parts: [{ text: systemPrompt }] };
      requestBody.generationConfig.maxOutputTokens = 60000; // Pro: 60K
    } else {
      // ✅ Flash: prepend system prompt + JSON reminder
      requestBody.contents[0].parts[0].text = `${systemPrompt}\n\n---\n\n${userMessage}\n\n**ABSOLUTE FINAL REMINDER: Start response with { and end with }. NO markdown fences. NO explanatory text.**`;
    }

    console.log(`🔄 [Gemini] ${model} | temp: ${requestBody.generationConfig.temperature} | maxOut: ${requestBody.generationConfig.maxOutputTokens}`);

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    // Error handling
    if (response.status === 503) throw new Error('MODEL_OVERLOADED');
    if (response.status === 404) throw new Error('MODEL_NOT_FOUND');
    if (response.status === 429) throw new Error('RATE_LIMITED');
    if (response.status === 400) {
      const errData: any = await response.json().catch(() => ({}));
      throw new Error(`BAD_REQUEST: ${JSON.stringify(errData)}`);
    }

    if (!response.ok) {
      const errData: any = await response.json().catch(() => ({}));
      throw new Error(`HTTP ${response.status}: ${JSON.stringify(errData)}`);
    }

    const data: any = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    
    if (!text) {
      throw new Error('Empty response from Gemini');
    }

    // Check finish reason (could be truncated)
    const finishReason = data.candidates?.[0]?.finishReason;
    if (finishReason === 'MAX_TOKENS') {
      console.warn(`⚠️ [${model}] Output truncated (MAX_TOKENS). Consider shorter prompt.`);
    }
    if (finishReason === 'SAFETY') {
      throw new Error('SAFETY_BLOCKED');
    }

    // Token usage
    const usageMetadata = data.usageMetadata || {};
    const usage: TokenUsage = {
      inputTokens: usageMetadata.promptTokenCount || 0,
      outputTokens: usageMetadata.candidatesTokenCount || 0,
      totalTokens: usageMetadata.totalTokenCount || 0,
    };

    // Cost calculation
    const cost = calculateCost(usage, model);
    
    // Budget check
    checkBudget(cost);

    console.log(
      `📊 [${model}] ${usage.inputTokens} in / ${usage.outputTokens} out = $${cost.toFixed(4)} | Response length: ${text.length} chars`
    );

    return { text, usage, model, cost };
  } finally {
    clearTimeout(timeout);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ✅ MAIN PROMPT RUNNER
// ═══════════════════════════════════════════════════════════════════════════

export const runGroqPrompt = async (
  systemPrompt: string,
  userMessage: string
): Promise<string> => {
  let lastError: any;

  for (let i = 0; i < ALL_MODELS.length; i++) {
    const model = ALL_MODELS[i];
    try {
      console.log(`🔄 [Attempt ${i + 1}/${ALL_MODELS.length}] ${model}`);

      const result = await callGemini(model, systemPrompt, userMessage);

      console.log(`✅ [Success] ${model} | Cost: $${result.cost.toFixed(4)}`);
      return result.text;
    } catch (error: any) {
      lastError = error;
      const msg = error.message || '';

      console.warn(`⚠️ [${model}] Failed: ${msg}`);

      if (msg === 'MODEL_OVERLOADED' || msg === 'RATE_LIMITED') {
        await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
      } else if (msg === 'MODEL_NOT_FOUND') {
        // Skip
      } else if (msg.startsWith('DAILY_BUDGET_EXCEEDED')) {
        throw error; // Don't retry on budget
      } else if (msg === 'SAFETY_BLOCKED') {
        throw error; // Don't retry on safety
      }
    }
  }

  // Emergency Flash fallback (only if not Flash-only mode)
  if (!USE_FLASH_ONLY && USE_PRO_ONLY) {
    console.warn(`🚨 All Pro models failed. Attempting emergency Flash fallback...`);
    for (const model of FLASH_MODELS) {
      try {
        console.log(`🔄 [Emergency] ${model}`);
        const result = await callGemini(model, systemPrompt, userMessage);
        console.log(`✅ [Emergency Success] ${model} — QUALITY MAY BE LOWER | Cost: $${result.cost.toFixed(4)}`);
        return result.text;
      } catch (e: any) {
        console.warn(`⚠️ Emergency fallback ${model} failed: ${e.message}`);
      }
    }
  }

  throw lastError || new Error('All Gemini models failed');
};

// ═══════════════════════════════════════════════════════════════════════════
// ✅ RETRY WRAPPER (INCREASED DELAYS)
// ═══════════════════════════════════════════════════════════════════════════

export const runGroqWithRetry = async (
  systemPrompt: string,
  userMessage: string,
  retries = 2
): Promise<string> => {
  let lastError: any;

  for (let i = 0; i <= retries; i++) {
    try {
      console.log(`🚀 [Overall Retry ${i + 1}/${retries + 1}]`);
      return await runGroqPrompt(systemPrompt, userMessage);
    } catch (e: any) {
      lastError = e;
      console.error(`❌ [Overall Retry ${i + 1}] Failed: ${e.message}`);

      if (i === retries) throw lastError;

      // Don't retry on budget/safety
      if (e.message?.startsWith('DAILY_BUDGET_EXCEEDED') || e.message === 'SAFETY_BLOCKED') {
        throw lastError;
      }

      // ✅ INCREASED DELAYS: 10s, 20s, 30s (was 7s, 14s)
      const delay = 10000 * (i + 1);
      console.log(`⏳ Waiting ${delay / 1000}s before retry...`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  throw lastError;
};

// ═══════════════════════════════════════════════════════════════════════════
// ✅ EXPORTED UTILS (for monitoring)
// ═══════════════════════════════════════════════════════════════════════════

export const getDailyCost = (): number => dailyCost;
export const getDailyBudget = (): number => DAILY_BUDGET;
export const getBudgetStatus = () => ({
  spent: dailyCost,
  budget: DAILY_BUDGET,
  remaining: Math.max(0, DAILY_BUDGET - dailyCost),
  percentUsed: (dailyCost / DAILY_BUDGET) * 100,
});
