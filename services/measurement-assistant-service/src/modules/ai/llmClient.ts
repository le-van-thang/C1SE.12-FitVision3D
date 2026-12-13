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

async function callGemini(params: LlmGenerateParams, signal: AbortSignal): Promise<string | null> {
  if (!env.GEMINI_API_KEY) return null;

  const model = env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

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

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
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
    signal,
  });

  if (!response.ok) {
    return null;
  }

  const data: any = await response.json();
  const replyText: string | null = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
  return replyText ? replyText.trim() : null;
}

async function callNvidiaNim(params: LlmGenerateParams, signal: AbortSignal): Promise<string | null> {
  if (!env.NVIDIA_API_KEY) return null;

  const model = env.NVIDIA_MODEL || 'meta/llama-3.3-70b-instruct';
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
      max_tokens: params.maxOutputTokens ?? 320,
    }),
    signal,
  });

  if (!response.ok) {
    return null;
  }

  const data: any = await response.json();
  const replyText: string | null = data?.choices?.[0]?.message?.content ?? null;
  return replyText ? replyText.trim() : null;
}

/**
 * Provider-isolated LLM client (Gemini primary + optional NVIDIA NIM fallback).
 * - Passes GEMINI_API_KEY via `x-goog-api-key` header (never in URL query string).
 * - Enforces hard timeout via AbortController so slow upstream calls never hang Express workers.
 * - Returns `null` on missing key / timeout / upstream error so caller can invoke deterministic fallback.
 */
export async function generateLlmReply(params: LlmGenerateParams): Promise<string | null> {
  if (!env.GEMINI_API_KEY && !env.NVIDIA_API_KEY) {
    return null;
  }

  const timeoutMs = params.timeoutMs ?? 15_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const geminiReply = await callGemini(params, controller.signal).catch(() => null);
    if (geminiReply) return geminiReply;

    const nvidiaReply = await callNvidiaNim(params, controller.signal).catch(() => null);
    if (nvidiaReply) return nvidiaReply;

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
