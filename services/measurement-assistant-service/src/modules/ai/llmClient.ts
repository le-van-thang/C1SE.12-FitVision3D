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

// Temporary cooldown map (provider:key:model -> resumeTimestampMs) so failing/region-blocked pairs are skipped in 0ms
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

/**
 * Safely extracts visible answer text from Gemini generateContent responses,
 * skipping any internal thinking parts (`part.thought === true`) emitted by Gemini 3.x models.
 */
export function extractGeminiResponseText(data: any): string | null {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;

  const visibleText = parts
    .filter((p: any) => !p?.thought && typeof p?.text === 'string')
    .map((p: any) => p.text)
    .join('')
    .trim();

  // Never fall back to internal thinking parts (`part.thought === true`);
  // return null so callGeminiChain rotates to the next model or deterministic fallback.
  return visibleText || null;
}

async function callGeminiWithModelAndKey(
  model: string,
  apiKey: string,
  params: LlmGenerateParams,
  attemptTimeoutMs: number
): Promise<{ text: string | null; status: number; elapsedMs: number; errorHint?: string }> {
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
  const startedAt = Date.now();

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
          temperature: 0.65,
          maxOutputTokens: params.maxOutputTokens ?? 1024,
        },
      }),
      signal: controller.signal,
    });

    const elapsedMs = Date.now() - startedAt;
    if (!response.ok) {
      let errorHint = '';
      try {
        const errBody: any = await response.json();
        errorHint = String(errBody?.error?.message || '').slice(0, 120);
      } catch {
        // ignore JSON parse failure on error body
      }
      return { text: null, status: response.status, elapsedMs, errorHint };
    }

    const data: any = await response.json();
    const replyText = extractGeminiResponseText(data);
    if (!replyText) {
      const finishReason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || 'EMPTY';
      return { text: null, status: response.status, elapsedMs, errorHint: `empty_reply:${finishReason}` };
    }
    return { text: replyText, status: response.status, elapsedMs };
  } catch (err: any) {
    const elapsedMs = Date.now() - startedAt;
    const errorHint = err?.name === 'AbortError' ? `timeout_${attemptTimeoutMs}ms` : String(err?.message || 'network_error').slice(0, 100);
    return { text: null, status: 0, elapsedMs, errorHint };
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

      const pairKey = `gemini:${keyIdx}:${model}`;
      if (isPairCoolingDown(pairKey)) continue;

      const attemptMs = Math.min(7_500, remainingMs);
      const result = await callGeminiWithModelAndKey(model, apiKeys[keyIdx], params, attemptMs);
      if (result.text) {
        return result.text;
      }

      console.warn('[LLM] Gemini attempt failed:', {
        model,
        keyIdx,
        status: result.status,
        elapsedMs: result.elapsedMs,
        hint: result.errorHint || 'unknown',
      });

      // Short cooldown on transient rate-limit (429) or high-demand spike (503) so fast rotation recovers quickly
      if (result.status === 429 || result.status === 503) {
        markPairCooldown(pairKey, 20_000);
      } else if (result.status === 401 || result.status === 403) {
        markPairCooldown(pairKey, 300_000);
      } else if (result.status === 400 || result.status === 404) {
        // Region-blocked (400) or deprecated model (404) -> cool down for 1 hour so subsequent calls skip in 0ms
        markPairCooldown(pairKey, 3_600_000);
      }
    }
  }

  return null;
}

async function callNvidiaSingleModel(
  model: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  maxTokens: number,
  attemptTimeoutMs: number,
  disableThinking: boolean
): Promise<{ text: string | null; status: number; elapsedMs: number; errorHint?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
  const startedAt = Date.now();

  const bodyPayload: Record<string, any> = {
    model,
    messages,
    temperature: 0.65,
    max_tokens: maxTokens,
  };
  if (disableThinking) {
    bodyPayload.chat_template_kwargs = { enable_thinking: false };
  }

  try {
    const response = await fetch(NVIDIA_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.NVIDIA_API_KEY}`,
      },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });

    const elapsedMs = Date.now() - startedAt;
    if (!response.ok) {
      let errorHint = '';
      try {
        const errBody: any = await response.json();
        errorHint = String(errBody?.detail || errBody?.error?.message || '').slice(0, 120);
      } catch {
        // ignore
      }
      return { text: null, status: response.status, elapsedMs, errorHint };
    }

    const data: any = await response.json();
    const rawContent = data?.choices?.[0]?.message?.content;
    const replyText = typeof rawContent === 'string' ? rawContent.trim() : '';
    if (!replyText) {
      return { text: null, status: response.status, elapsedMs, errorHint: 'empty_content' };
    }
    return { text: replyText, status: response.status, elapsedMs };
  } catch (err: any) {
    const elapsedMs = Date.now() - startedAt;
    const errorHint = err?.name === 'AbortError' ? `timeout_${attemptTimeoutMs}ms` : String(err?.message || 'network_error').slice(0, 100);
    return { text: null, status: 0, elapsedMs, errorHint };
  } finally {
    clearTimeout(timer);
  }
}

async function callNvidiaNimChain(params: LlmGenerateParams, totalBudgetMs: number): Promise<string | null> {
  if (!env.NVIDIA_API_KEY) return null;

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

  // Use configured NVIDIA_MODEL first (proven working on Azure VM1), with fast multi-model fallbacks.
  const models = Array.from(
    new Set(
      [
        env.NVIDIA_MODEL,
        ...env.NVIDIA_FALLBACK_MODELS,
        'meta/llama-3.3-70b-instruct',
        'qwen/qwen2.5-72b-instruct',
      ].filter(Boolean)
    )
  );

  const deadline = Date.now() + totalBudgetMs;

  for (const model of models) {
    const remainingMs = deadline - Date.now();
    if (remainingMs < 2_500) return null;

    const pairKey = `nvidia:${model}`;
    if (isPairCoolingDown(pairKey)) continue;

    const isThinkingModel = /(glm-5|glm-4\.5|qwen3|deepseek-r1)/i.test(model);
    // Give thinking models (e.g. z-ai/glm-5.3-flash) 24s & 1536 max_tokens so longer Customer/Shop prompts never abort at 11s
    const attemptMs = Math.min(isThinkingModel ? 24_000 : 12_000, remainingMs);
    const maxTokens = isThinkingModel
      ? Math.max(params.maxOutputTokens ?? 1536, 1536)
      : Math.max(params.maxOutputTokens ?? 1024, 1024);

    let result = await callNvidiaSingleModel(model, messages, maxTokens, attemptMs, isThinkingModel);

    // If a thinking model rejected chat_template_kwargs with 400, retry once without extra kwargs
    if (!result.text && result.status === 400 && isThinkingModel && deadline - Date.now() >= 6_000) {
      result = await callNvidiaSingleModel(model, messages, maxTokens, Math.min(24_000, deadline - Date.now()), false);
    }

    if (result.text) {
      return result.text;
    }

    console.warn('[LLM] NVIDIA NIM attempt failed:', {
      model,
      status: result.status,
      elapsedMs: result.elapsedMs,
      hint: result.errorHint || 'unknown',
    });

    if (result.status === 429 || result.status === 503) {
      markPairCooldown(pairKey, 20_000);
    } else if (result.status === 401 || result.status === 403) {
      markPairCooldown(pairKey, 300_000);
    } else if (result.status === 404) {
      markPairCooldown(pairKey, 3_600_000);
    }
  }

  return null;
}

/**
 * Provider-isolated LLM client with automatic multi-model Gemini failover + fast multi-model NVIDIA NIM failover.
 * - Passes GEMINI_API_KEY via `x-goog-api-key` header (never in URL query string).
 * - Cooldowns region-blocked Gemini (400) for 1h so Azure East Asia / HK VMs route straight to fast NVIDIA NIM in 0ms.
 * - Prioritizes fast non-thinking NVIDIA NIM models (Llama 3.3 70B -> Qwen 2.5 72B -> GLM 5.3 Flash) so replies land in ~2–4s.
 */
export async function generateLlmReply(params: LlmGenerateParams): Promise<string | null> {
  if (!env.GEMINI_API_KEY && env.GEMINI_FALLBACK_API_KEYS.length === 0 && !env.NVIDIA_API_KEY) {
    return null;
  }

  const totalBudgetMs = params.timeoutMs ?? 28_000;

  try {
    const geminiReply = await callGeminiChain(params, Math.min(10_000, totalBudgetMs));
    if (geminiReply) return geminiReply;

    const nvidiaReply = await callNvidiaNimChain(params, Math.min(26_000, totalBudgetMs));
    if (nvidiaReply) return nvidiaReply;

    return null;
  } catch {
    return null;
  }
}
