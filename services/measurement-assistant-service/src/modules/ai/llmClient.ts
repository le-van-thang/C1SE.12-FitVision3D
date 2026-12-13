import { env } from '../../config/env.js';

export interface LlmTurn {
  role: 'user' | 'model';
  text: string;
}

export interface LlmGenerateParams {
  systemInstruction: string;
  history?: LlmTurn[];
  userQuery: string;
  timeoutMs?: number;
  maxOutputTokens?: number;
}

const NVIDIA_ENDPOINT = 'https://integrate.api.nvidia.com/v1/chat/completions';

// Temporary cooldown map (key+model -> resumeTimestampMs) so exhausted/rate-limited pairs are skipped seamlessly
const pairCooldownUntil = new Map<string, number>();

function isPairCoolingDown(cacheKey: string): boolean {
  const until = pairCooldownUntil.get(cacheKey);
  if (!until) return false;
  if (Date.now() >= until) {
    pairCooldownUntil.delete(cacheKey);
    return false;
  }
  return true;
}

function markPairCooldown(cacheKey: string, durationMs: number): void {
  pairCooldownUntil.set(cacheKey, Date.now() + durationMs);
}

async function callGeminiWithModelAndKey(
  model: string,
  apiKey: string,
  params: LlmGenerateParams,
  attemptTimeoutMs: number
): Promise<{ text: string | null; status: number }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const turn of params.history ?? []) {
    if (turn.text.trim()) {
      contents.push({
        role: turn.role,
        parts: [{ text: turn.text.trim() }],
      });
    }
  }
  contents.push({
    role: 'user',
    parts: [{ text: params.userQuery.trim() }],
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.systemInstruction }],
        },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: params.maxOutputTokens ?? 320,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return { text: null, status: response.status };
    }

    const data: any = await response.json();
    const replyText: string | null = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
    return { text: replyText ? replyText.trim() : null, status: response.status };
  } catch {
    return { text: null, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiChain(params: LlmGenerateParams, totalBudgetMs: number): Promise<string | null> {
  const apiKeys = Array.from(new Set([env.GEMINI_API_KEY, ...env.GEMINI_FALLBACK_API_KEYS].filter(Boolean)));
  const models = Array.from(new Set([env.GEMINI_MODEL, ...env.GEMINI_FALLBACK_MODELS].filter(Boolean)));
  if (apiKeys.length === 0 || models.length === 0) return null;

  const deadline = Date.now() + totalBudgetMs;

  for (const model of models) {
    for (let keyIdx = 0; keyIdx < apiKeys.length; keyIdx++) {
      const remainingMs = deadline - Date.now();
      if (remainingMs < 1_500) return null;

      const pairKey = `${keyIdx}:${model}`;
      if (isPairCoolingDown(pairKey)) continue;

      const attemptMs = Math.min(8_000, remainingMs);
      const result = await callGeminiWithModelAndKey(model, apiKeys[keyIdx], params, attemptMs);
      if (result.text) {
        return result.text;
      }

      // Cool down rate-limited (429), unauthorized/quota-blocked (401/403), location-blocked (400), or unavailable (404) pairs
      if (result.status === 429 || result.status === 403 || result.status === 401) {
        markPairCooldown(pairKey, 60_000);
      } else if (result.status === 400 || result.status === 404) {
        markPairCooldown(pairKey, 3_600_000);
      }
    }
  }

  return null;
}

async function callNvidiaNim(params: LlmGenerateParams, attemptTimeoutMs: number): Promise<string | null> {
  if (!env.NVIDIA_API_KEY) return null;

  const model = env.NVIDIA_MODEL || 'z-ai/glm-5.3-flash';
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: params.systemInstruction },
  ];

  for (const turn of params.history ?? []) {
    if (turn.text.trim()) {
      messages.push({
        role: turn.role === 'model' ? 'assistant' : 'user',
        content: turn.text.trim(),
      });
    }
  }
  messages.push({ role: 'user', content: params.userQuery.trim() });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);

  try {
    const response = await fetch(NVIDIA_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.NVIDIA_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.4,
        max_tokens: Math.max(params.maxOutputTokens ?? 320, 1024),
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const data: any = await response.json();
    const replyText: string | null = data?.choices?.[0]?.message?.content ?? null;
    return replyText ? replyText.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Provider-isolated LLM client with automatic multi-model & multi-key Gemini failover + optional NVIDIA NIM fallback.
 * - Passes GEMINI_API_KEY via `x-goog-api-key` header (never in URL query string).
 * - Rotates seamlessly across GEMINI_MODEL -> GEMINI_FALLBACK_MODELS and GEMINI_API_KEY -> GEMINI_FALLBACK_API_KEYS.
 * - Returns `null` on missing key / timeout / upstream error so caller can invoke deterministic fallback.
 */
export async function generateLlmReply(params: LlmGenerateParams): Promise<string | null> {
  if (!env.GEMINI_API_KEY && env.GEMINI_FALLBACK_API_KEYS.length === 0 && !env.NVIDIA_API_KEY) {
    return null;
  }

  const totalBudgetMs = params.timeoutMs ?? 22_000;

  try {
    const geminiReply = await callGeminiChain(params, Math.min(12_000, totalBudgetMs));
    if (geminiReply) return geminiReply;

    const nvidiaReply = await callNvidiaNim(params, Math.min(18_000, totalBudgetMs));
    if (nvidiaReply) return nvidiaReply;

    return null;
  } catch {
    return null;
  }
}
