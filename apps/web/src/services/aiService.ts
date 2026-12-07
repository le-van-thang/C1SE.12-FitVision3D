// ============================================================
// AI MEASUREMENT SERVICE BRIDGE
// Primary path: Asynchronous Task Queue & Polling via API Gateway
//   POST /api/v1/measurements/analyze -> 202 { jobId, pollUrl }
//   GET  /api/v1/measurements/jobs/:jobId -> SUCCEEDED | FAILED
// Dev fallback: Direct FastAPI AI-Worker when Node Gateway is offline.
// ============================================================

import { recommendGarmentSizes, GarmentSizeOutput } from '@/utils/garmentSizeCalculator';
import { loadPlatformConfig, syncPlatformConfigFromBackend } from './platformConfig';
import { GATEWAY_ORIGIN, getAccessToken } from './apiClient';

export interface AiMeasurementResponse {
  status: "success" | "error";
  subject_metadata: {
    gender: string;
    input_height_cm: number;
    input_weight_kg: number;
  };
  iso_8559_measurements: {
    chieu_cao_cm: number;
    vong_nguc_cm: number;
    vong_eo_cm: number;
    vong_mong_cm: number;
    rong_vai_cm: number;
    dai_tay_cm: number;
    vong_bap_tay_cm?: number;
    vong_co_tay_cm?: number;
    vong_dui_cm?: number;
    vong_bap_chan_cm?: number;
    vong_co_chan_cm?: number;
    dai_chan_inseam_cm: number;
    can_nang_kg?: number;
  };
  garment_size_recommendations: {
    topwear_shirt_size: string;
    bottomwear_trouser_size: string;
    waist_inches: number;
    inseam_inches: number;
    body_shape_classification: string;
    ease_allowance_recommendation: {
      slim_fit_chest_cm: number;
      regular_fit_chest_cm: number;
      trouser_waist_ease_cm: number;
    };
    topwear?: GarmentSizeOutput["topwear"];
    bottomwear?: GarmentSizeOutput["bottomwear"];
  };
  execution_time_seconds: number;
  is_live_backend?: boolean;
  fallback_reason?: string;
}

const LOCAL_DIRECT_AI_ENDPOINTS = [
  "http://127.0.0.1:8000/api/v1/measure",
  "http://localhost:8000/api/v1/measure",
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function buildMeasureFormData(params: {
  frontFile: File | Blob;
  height_cm: number;
  weight_kg: number;
  gender: "male" | "female" | "neutral";
}): FormData {
  const formData = new FormData();
  formData.append("file", params.frontFile);
  formData.append("height_cm", String(params.height_cm));
  formData.append("weight_kg", String(params.weight_kg));
  formData.append("gender", params.gender);
  return formData;
}

function normalizeAiWorkerPayload(
  data: any,
  input: { height_cm: number; weight_kg: number; gender: "male" | "female" | "neutral" }
): AiMeasurementResponse {
  const { height_cm, weight_kg, gender } = input;
  const rawMeas = data.iso_8559_measurements?.so_do_may_mac_cm || data.iso_8559_measurements || {};
  const chieu_cao = Number(rawMeas.chieu_cao || rawMeas.chieu_cao_cm || height_cm);
  const vong_nguc = Number(rawMeas.vong_nguc || rawMeas.vong_nguc_cm || 92.0);
  const vong_eo = Number(rawMeas.vong_eo || rawMeas.vong_eo_cm || 78.0);
  const vong_mong = Number(rawMeas.vong_hong || rawMeas.vong_mong || rawMeas.vong_mong_cm || 94.0);
  const rong_vai = Number(rawMeas.rong_vai || rawMeas.rong_vai_cm || 42.0);
  const dai_tay = Number(rawMeas.dai_tay_ao || rawMeas.dai_tay || rawMeas.dai_tay_cm || 58.0);
  const dai_chan = Number(rawMeas.dai_chan_inseam || rawMeas.dai_chan_inseam_cm || 76.0);
  const can_nang = Number(rawMeas.can_nang_uoc_tinh_kg || weight_kg);

  const isMaleLive = gender !== "female";
  const liveBmi = can_nang / Math.pow(chieu_cao / 100, 2);
  const liveBmiFactor = Math.sqrt(Math.max(liveBmi / 22.0, 0.75));
  const liveBoneFactor = 0.5 + 0.5 * liveBmiFactor;

  const vong_bap_tay = Number(
    rawMeas.vong_bap_tay ||
      rawMeas.vong_bap_tay_cm ||
      Math.round(chieu_cao * (isMaleLive ? 0.165 : 0.15) * liveBmiFactor * 10) / 10
  );
  const vong_co_tay = Number(
    rawMeas.vong_co_tay ||
      rawMeas.vong_co_tay_cm ||
      Math.round(chieu_cao * (isMaleLive ? 0.095 : 0.088) * liveBoneFactor * 10) / 10
  );
  const vong_dui = Number(
    rawMeas.vong_dui ||
      rawMeas.vong_dui_cm ||
      Math.round(chieu_cao * (isMaleLive ? 0.31 : 0.32) * liveBmiFactor * 10) / 10
  );
  const vong_bap_chan = Number(
    rawMeas.vong_bap_chan ||
      rawMeas.vong_bap_chan_cm ||
      Math.round(chieu_cao * (isMaleLive ? 0.205 : 0.2) * liveBmiFactor * 10) / 10
  );
  const vong_co_chan = Number(
    rawMeas.vong_co_chan ||
      rawMeas.vong_co_chan_cm ||
      Math.round(chieu_cao * (isMaleLive ? 0.122 : 0.116) * liveBoneFactor * 10) / 10
  );

  let garmentRecs = data.garment_size_recommendations;
  if (!garmentRecs || !garmentRecs.topwear) {
    const enriched = recommendGarmentSizes({
      gender,
      height_cm: chieu_cao,
      weight_kg: can_nang,
      chest_cm: vong_nguc,
      waist_cm: vong_eo,
      hips_cm: vong_mong,
      shoulder_cm: rong_vai,
      inseam_cm: dai_chan,
    });
    garmentRecs = {
      topwear_shirt_size: enriched.topwear.recommended_label,
      bottomwear_trouser_size: enriched.bottomwear.tag,
      waist_inches: enriched.bottomwear.waist_inches,
      inseam_inches: enriched.bottomwear.inseam_inches,
      body_shape_classification: enriched.body_shape_classification,
      ease_allowance_recommendation: enriched.ease_allowance_recommendation,
      topwear: enriched.topwear,
      bottomwear: enriched.bottomwear,
    };
  }

  return {
    status: "success",
    is_live_backend: true,
    subject_metadata: data.subject_metadata || {
      gender,
      input_height_cm: height_cm,
      input_weight_kg: weight_kg,
    },
    iso_8559_measurements: {
      chieu_cao_cm: chieu_cao,
      vong_nguc_cm: vong_nguc,
      vong_eo_cm: vong_eo,
      vong_mong_cm: vong_mong,
      rong_vai_cm: rong_vai,
      dai_tay_cm: dai_tay,
      vong_bap_tay_cm: vong_bap_tay,
      vong_co_tay_cm: vong_co_tay,
      vong_dui_cm: vong_dui,
      vong_bap_chan_cm: vong_bap_chan,
      vong_co_chan_cm: vong_co_chan,
      dai_chan_inseam_cm: dai_chan,
      can_nang_kg: can_nang,
    },
    garment_size_recommendations: garmentRecs,
    execution_time_seconds: data.execution_time_seconds || 2.5,
  };
}

const AI_POLL_TIMEOUT_MS = 60_000;

function buildFormulaFallbackMeasurement(
  params: { height_cm: number; weight_kg: number; gender: "male" | "female" | "neutral" },
  reason: string
): AiMeasurementResponse {
  // Original ISO 8559-1:2017 & SMPL-X priors anthropometric regression model (verified on main/QuanHoang)
  let h = params.height_cm || 172.0;
  if (h > 0 && h < 3.0) h = Math.round(h * 100.0 * 10) / 10;
  const w = params.weight_kg || 70.0;
  const gender = params.gender || "neutral";
  const isMale = gender !== "female";

  const calcBmi = w / Math.pow(h / 100, 2);
  const bmiFactor = Math.sqrt(Math.max(calcBmi / 22.0, 0.75));
  const boneBmiFactor = 0.5 + 0.5 * bmiFactor;

  const chest = isMale
    ? Math.round((h * 0.54 * bmiFactor) * 10) / 10
    : Math.round((h * 0.52 * bmiFactor) * 10) / 10;
  const waist = isMale
    ? Math.round((h * 0.45 * bmiFactor) * 10) / 10
    : Math.round((h * 0.40 * bmiFactor) * 10) / 10;
  const hips = isMale
    ? Math.round((h * 0.55 * bmiFactor) * 10) / 10
    : Math.round((h * 0.57 * bmiFactor) * 10) / 10;
  const shoulders = Math.round((h * (isMale ? 0.255 : 0.235)) * 10) / 10;
  const inseam = Math.round((h * 0.46) * 10) / 10;
  const arm = Math.round((h * 0.35) * 10) / 10;
  const bicep = isMale
    ? Math.round((h * 0.165 * bmiFactor) * 10) / 10
    : Math.round((h * 0.150 * bmiFactor) * 10) / 10;
  const wrist = isMale
    ? Math.round((h * 0.095 * boneBmiFactor) * 10) / 10
    : Math.round((h * 0.088 * boneBmiFactor) * 10) / 10;
  const thigh = isMale
    ? Math.round((h * 0.310 * bmiFactor) * 10) / 10
    : Math.round((h * 0.320 * bmiFactor) * 10) / 10;
  const calf = isMale
    ? Math.round((h * 0.205 * bmiFactor) * 10) / 10
    : Math.round((h * 0.200 * bmiFactor) * 10) / 10;
  const ankle = isMale
    ? Math.round((h * 0.122 * boneBmiFactor) * 10) / 10
    : Math.round((h * 0.116 * boneBmiFactor) * 10) / 10;

  const enriched = recommendGarmentSizes({
    gender,
    height_cm: h,
    weight_kg: w,
    chest_cm: chest,
    waist_cm: waist,
    hips_cm: hips,
    shoulder_cm: shoulders,
    inseam_cm: inseam,
  });

  return {
    status: "success",
    is_live_backend: false,
    fallback_reason: reason,
    subject_metadata: {
      gender,
      input_height_cm: h,
      input_weight_kg: w,
    },
    iso_8559_measurements: {
      chieu_cao_cm: h,
      vong_nguc_cm: chest,
      vong_eo_cm: waist,
      vong_mong_cm: hips,
      rong_vai_cm: shoulders,
      dai_tay_cm: arm,
      vong_bap_tay_cm: bicep,
      vong_co_tay_cm: wrist,
      vong_dui_cm: thigh,
      vong_bap_chan_cm: calf,
      vong_co_chan_cm: ankle,
      dai_chan_inseam_cm: inseam,
      can_nang_kg: w,
    },
    garment_size_recommendations: {
      topwear_shirt_size: enriched.topwear.recommended_label,
      bottomwear_trouser_size: enriched.bottomwear.tag,
      waist_inches: enriched.bottomwear.waist_inches,
      inseam_inches: enriched.bottomwear.inseam_inches,
      body_shape_classification: enriched.body_shape_classification,
      ease_allowance_recommendation: enriched.ease_allowance_recommendation,
      topwear: enriched.topwear,
      bottomwear: enriched.bottomwear,
    },
    execution_time_seconds: 0.05,
  };
}

async function runViaAsyncGatewayQueue(params: {
  frontFile: File | Blob;
  height_cm: number;
  weight_kg: number;
  gender: "male" | "female" | "neutral";
}): Promise<AiMeasurementResponse | null> {
  const token = getAccessToken();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const submitRes = await fetch(`${GATEWAY_ORIGIN}/api/v1/measurements/analyze`, {
    method: "POST",
    headers,
    body: buildMeasureFormData(params),
    credentials: "include",
  });

  if (submitRes.status === 404 || submitRes.status === 502 || submitRes.status === 503 || submitRes.status === 504) {
    return null; // Gateway / AI worker unreachable or overloaded -> allow fallback
  }

  const submitJson: any = await submitRes.json().catch(() => null);
  if (!submitRes.ok || !submitJson?.data?.jobId) {
    const errMsg = submitJson?.error?.message || `HTTP ${submitRes.status}`;
    if (submitRes.status === 429) {
      throw new Error(`Dữ liệu ảnh hoặc thông số chưa hợp lệ (429): ${errMsg}`);
    }
    if (submitRes.status >= 400 && submitRes.status < 500 && submitRes.status !== 408) {
      throw new Error(`Dữ liệu ảnh hoặc thông số chưa hợp lệ (${submitRes.status}): ${errMsg}`);
    }
    throw new Error(errMsg);
  }

  const pollUrl = submitJson.data.pollUrl || `/api/v1/measurements/jobs/${submitJson.data.jobId}`;
  const deadlineMs = Date.now() + AI_POLL_TIMEOUT_MS;

  while (Date.now() < deadlineMs) {
    await sleep(750);
    const pollRes = await fetch(`${GATEWAY_ORIGIN}${pollUrl}`, {
      headers,
      credentials: "include",
    });
    const pollJson: any = await pollRes.json().catch(() => null);
    const job = pollJson?.data;
    if (!pollRes.ok || !job) continue;

    if (job.status === "SUCCEEDED" && job.result) {
      return normalizeAiWorkerPayload(job.result, params);
    }
    if (job.status === "FAILED") {
      const msg = String(job.errorMessage || "AI Worker xử lý thất bại.");
      if (msg.includes("Không thể giải mã") || msg.includes("ảnh") && msg.includes("400")) {
        throw new Error(`Dữ liệu ảnh hoặc thông số chưa hợp lệ (400): ${msg}`);
      }
      throw new Error(msg);
    }
  }

  throw new Error("Quá thời gian chờ AI Worker xử lý ảnh 3D (60s).");
}

function isAiInfraOverloadOrTimeout(err: unknown): boolean {
  if (!(err instanceof Error)) return true;
  const msg = err.message;
  if (msg.startsWith("Dữ liệu ảnh hoặc thông số chưa hợp lệ")) return false;
  return (
    msg.includes("Quá thời gian chờ AI Worker") ||
    msg.includes("chưa sẵn sàng") ||
    msg.includes("unavailable") ||
    msg.includes("Failed to fetch") ||
    msg.includes("timeout") ||
    msg.includes("SMPLer-X") ||
    msg.includes("AI Worker") ||
    msg.includes("HTTP 5")
  );
}

/**
 * Dispatches body scan to the Gateway Async Measurement Queue (SMPLer-X / ISO 8559).
 * Transparently falls back to the verified ISO 8559-1 & SMPL-X priors anthropometric regression formula
 * after 60s timeout or when the AI Worker is overloaded/unavailable (never on 400/429).
 */
export async function runAiMeasurement(params: {
  frontFile: File | Blob;
  height_cm: number;
  weight_kg: number;
  gender: "male" | "female" | "neutral";
}): Promise<AiMeasurementResponse> {
  const synced = await Promise.race([
    syncPlatformConfigFromBackend(false).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
  ]);
  const activeConfig = synced?.config ?? loadPlatformConfig();

  if (!activeConfig.aiMeasurementEnabled) {
    return buildFormulaFallbackMeasurement(
      params,
      "Quản trị viên đã tắt Model AI 3D (SMPLer-X) — đang đo bằng Thuật toán ISO 8559-1."
    );
  }

  let lastError: unknown = null;
  const isLocalBrowser =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  let gatewayUnreachable = false;
  try {
    const queued = await runViaAsyncGatewayQueue(params);
    if (queued) return queued;
    gatewayUnreachable = true;
    lastError = new Error("Dịch vụ AI 3D hiện đang quá tải hoặc chưa sẵn sàng qua Gateway.");
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Dữ liệu ảnh hoặc thông số chưa hợp lệ")) {
      throw err;
    }
    lastError = err;
    if (isAiInfraOverloadOrTimeout(err)) {
      return buildFormulaFallbackMeasurement(
        params,
        "Model AI 3D đang quá tải hoặc quá 60s phản hồi — đã tự động ước lượng theo công thức ISO 8559."
      );
    }
  }

  if (gatewayUnreachable && isLocalBrowser) {
    for (const endpoint of LOCAL_DIRECT_AI_ENDPOINTS) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);

        const res = await fetch(endpoint, {
          method: "POST",
          body: buildMeasureFormData(params),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          return normalizeAiWorkerPayload(data, params);
        } else {
          const errText = await res.text().catch(() => `HTTP ${res.status}`);
          const clientErr = new Error(`Dữ liệu ảnh hoặc thông số chưa hợp lệ (${res.status}): ${errText}`);
          if (res.status >= 400 && res.status < 500 && res.status !== 404 && res.status !== 408 && res.status !== 429) {
            throw clientErr;
          }
          lastError = clientErr;
        }
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("Dữ liệu ảnh hoặc thông số chưa hợp lệ")) {
          throw err;
        }
        lastError = err;
      }
    }
  }

  return buildFormulaFallbackMeasurement(
    params,
    lastError instanceof Error
      ? `Dịch vụ AI 3D tạm gián đoạn (${lastError.message}) — đã tự động ước lượng theo công thức ISO 8559.`
      : "Dịch vụ AI 3D tạm gián đoạn — đã tự động ước lượng theo công thức ISO 8559."
  );
}

export interface VirtualTryOn2DResponse {
  resultDataUrl: string;
  provider: string;
  clothType: string;
  executionTimeMs: number;
}

/**
 * Calls Gateway -> Measurement Service -> AI Worker (CatVTON) to dress a shop garment
 * onto the user's uploaded photo in 2D.
 */
export async function requestVirtualTryOn2D(params: {
  personDataUrl: string;
  garmentImageUrl: string;
  garmentType: "top" | "bottom" | "full";
}): Promise<VirtualTryOn2DResponse> {
  const personBlob = await (await fetch(params.personDataUrl)).blob();
  const fd = new FormData();
  fd.append("person_image", personBlob, "person.png");

  // Resolve relative public asset paths (e.g. /assets/...) to absolute browser origin if needed
  let resolvedGarmentUrl = params.garmentImageUrl;
  if (resolvedGarmentUrl.startsWith("/") && typeof window !== "undefined") {
    resolvedGarmentUrl = `${window.location.origin}${resolvedGarmentUrl}`;
  }

  // If the garment image is a same-origin / data URL asset, send it directly as a Blob
  // so the backend ai-worker container doesn't need to fetch localhost:80.
  if (resolvedGarmentUrl.startsWith("data:image/") || resolvedGarmentUrl.startsWith(window.location.origin)) {
    try {
      const gRes = await fetch(resolvedGarmentUrl);
      if (gRes.ok) {
        const gBlob = await gRes.blob();
        fd.append("garment_image", gBlob, "garment.png");
      }
    } catch {
      fd.append("garment_image_url", resolvedGarmentUrl);
    }
  } else {
    fd.append("garment_image_url", resolvedGarmentUrl);
  }

  fd.append("garment_type", params.garmentType);

  const token = getAccessToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 180_000);

  try {
    const res = await fetch(`${GATEWAY_ORIGIN}/api/v1/measurements/try-on-2d`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: fd,
      credentials: "include",
      signal: controller.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success || !json?.data?.resultDataUrl) {
      throw new Error(
        json?.error?.message ||
          json?.detail ||
          `AI Try-On 2D chưa phản hồi (HTTP ${res.status}).`
      );
    }
    return json.data as VirtualTryOn2DResponse;
  } finally {
    clearTimeout(timer);
  }
}
