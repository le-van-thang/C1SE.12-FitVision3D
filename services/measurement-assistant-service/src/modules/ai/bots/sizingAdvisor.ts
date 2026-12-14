export type FitPreference = 'tight' | 'regular' | 'loose';
export type GarmentSizeLabel = 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL';

export interface ParsedBodyMetrics {
  heightCm?: number;
  weightKg?: number;
  chestCm?: number;
  waistCm?: number;
  hipCm?: number;
  fitPreference: FitPreference;
  hasBelly?: boolean;
  broadShoulders?: boolean;
  genderHint?: 'male' | 'female';
  wantsTop: boolean;
  wantsBottom: boolean;
}

export interface SizingRecommendation {
  topSize: GarmentSizeLabel;
  bottomSize: GarmentSizeLabel;
  pantsNumericSize: string;
  waistInches?: number;
  bodyShapeVi?: string;
  bodyShapeEn?: string;
  bodySummaryVi: string;
  bodySummaryEn: string;
  altNoteVi?: string;
  altNoteEn?: string;
}

const SIZE_ORDER: GarmentSizeLabel[] = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

const PANTS_NUMERIC_BY_SIZE: Record<GarmentSizeLabel, string> = {
  XS: '26–27',
  S: '28–29',
  M: '30–31',
  L: '32–33',
  XL: '34–35',
  XXL: '36–38',
};

function clampSizeIndex(idx: number): GarmentSizeLabel {
  const safe = Math.max(0, Math.min(SIZE_ORDER.length - 1, idx));
  return SIZE_ORDER[safe];
}

function stripVietnameseDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * Parses natural Vietnamese (accented, unaccented, Gen-Z shorthand) and English body metrics from chat messages.
 * Supports: "1m68 54 kg", "m68 54 ký", "1.68m 54 cân", "cao 170 nặng 65", "54kg 1m68",
 * "1m7 60ky", "ngực 92 eo 76", "thích mặc rộng/oversize", "có bụng", "vai rộng", etc.
 */
export function parseBodyMetricsFromQuery(rawQuery: string): ParsedBodyMetrics {
  const q = stripVietnameseDiacritics(String(rawQuery || '').toLowerCase()).replace(/,/g, '.');

  let heightCm: number | undefined;
  let weightKg: number | undefined;
  let chestCm: number | undefined;
  let waistCm: number | undefined;
  let hipCm: number | undefined;

  // 1. Height patterns
  // a) "1m68", "1m7", "1m75", "1 m 68"
  const mCompact = q.match(/\b1\s*m\s*(\d{1,2})\b/);
  if (mCompact) {
    const dec = mCompact[1].length === 1 ? Number(mCompact[1]) * 10 : Number(mCompact[1]);
    const h = 100 + dec;
    if (h >= 135 && h <= 215) heightCm = h;
  }

  // b) Shorthand without leading 1: "m68", "m7", "m58"
  if (!heightCm) {
    const mShort = q.match(/(?:^|[\s,;/(-])m(\d{1,2})\b/);
    if (mShort) {
      const dec = mShort[1].length === 1 ? Number(mShort[1]) * 10 : Number(mShort[1]);
      const h = 100 + dec;
      if (h >= 140 && h <= 205) heightCm = h;
    }
  }

  // c) Decimal meters: "1.68m", "1.7 m"
  if (!heightCm) {
    const mDecimal = q.match(/\b(1\.\d{1,2})\s*m\b/);
    if (mDecimal) {
      const h = Math.round(parseFloat(mDecimal[1]) * 100);
      if (h >= 135 && h <= 215) heightCm = h;
    }
  }

  // d) Explicit cm or "cao 168" / "cc 168" / "height 168"
  if (!heightCm) {
    const cmExplicit = q.match(/\b(1[3-9]\d|20\d|21\d)\s*cm\b/);
    if (cmExplicit) {
      heightCm = Number(cmExplicit[1]);
    } else {
      const caoMatch = q.match(/\b(?:cao|chieu\s*cao|cc|height)\s*[:=]?\s*(1[3-9]\d|20\d)\b/);
      if (caoMatch) {
        heightCm = Number(caoMatch[1]);
      }
    }
  }

  // 2. Weight patterns: "54kg", "54 kg", "54 ky", "54 ki", "54 can", "nang 54", "cn 54"
  const weightUnit = q.match(/\b(\d{2,3}(?:\.\d)?)\s*(?:kg|kilo|ky|ki|can)\b/);
  if (weightUnit) {
    const w = parseFloat(weightUnit[1]);
    if (w >= 32 && w <= 160) weightKg = w;
  }
  if (!weightKg) {
    const weightKeyword = q.match(/\b(?:nang|can\s*nang|cn|weight)\s*[:=]?\s*(\d{2,3}(?:\.\d)?)\b/);
    if (weightKeyword) {
      const w = parseFloat(weightKeyword[1]);
      if (w >= 32 && w <= 160) weightKg = w;
    }
  }

  // 3. Circumferences (optional direct input)
  const chestMatch = q.match(/\b(?:nguc|vong\s*1|v1|chest)\s*[:=]?\s*(\d{2,3}(?:\.\d)?)\b/);
  if (chestMatch) {
    const v = parseFloat(chestMatch[1]);
    if (v >= 65 && v <= 150) chestCm = v;
  }
  const waistMatch = q.match(/\b(?:eo|vong\s*2|v2|bung|waist)\s*[:=]?\s*(\d{2,3}(?:\.\d)?)\b/);
  if (waistMatch) {
    const v = parseFloat(waistMatch[1]);
    if (v >= 50 && v <= 145) waistCm = v;
  }
  const hipMatch = q.match(/\b(?:mong|vong\s*3|v3|hip)\s*[:=]?\s*(\d{2,3}(?:\.\d)?)\b/);
  if (hipMatch) {
    const v = parseFloat(hipMatch[1]);
    if (v >= 70 && v <= 155) hipCm = v;
  }

  // 4. Fit preferences & body traits
  let fitPreference: FitPreference = 'regular';
  if (/(oversize|over\s*size|form\s*rong|mac\s*rong|rong\s*rai|thoai\s*mai|baggy|loose|suong\s*rong)/i.test(q)) {
    fitPreference = 'loose';
  } else if (/(mac\s*om|form\s*om|slim|body|bo\s*sat|fit\s*sat|om\s*nguoi|tight)/i.test(q)) {
    fitPreference = 'tight';
  }

  const hasBelly = /(co\s*bung|bung\s*to|bung\s*bia|bung\s*mo|mum\s*mim|tron\s*nguoi|beo\s*bung|belly)/i.test(q);
  const broadShoulders = /(vai\s*rong|vai\s*ngang|tap\s*gym|do\s*con|co\s*bap|broad\s*shoulder)/i.test(q);

  let genderHint: 'male' | 'female' | undefined;
  if (/\b(nu|ban\s*gai|chi|co\s*ay|dam|vay|female|woman|women|girl)\b/i.test(q)) {
    genderHint = 'female';
  } else if (/\b(nam|ban\s*trai|anh|chong|male|man|men|boy)\b/i.test(q)) {
    genderHint = 'male';
  }

  const mentionsTop = /\b(ao|so\s*mi|polo|blazer|vest|khoac|thun|dam|vay|shirt|top|jacket|dress)\b/i.test(q);
  const mentionsBottom = /\b(quan|chino|tay|jean|jeans|short|pants|trousers|bottom)\b/i.test(q);

  return {
    heightCm,
    weightKg,
    chestCm,
    waistCm,
    hipCm,
    fitPreference,
    hasBelly,
    broadShoulders,
    genderHint,
    wantsTop: mentionsTop || !mentionsBottom,
    wantsBottom: mentionsBottom || !mentionsTop,
  };
}

export function isSizingQuery(rawQuery: string, parsed?: ParsedBodyMetrics): boolean {
  const m = parsed ?? parseBodyMetricsFromQuery(rawQuery);
  if ((m.heightCm && m.weightKg) || m.chestCm || m.waistCm) {
    return true;
  }
  const q = stripVietnameseDiacritics(String(rawQuery || '').toLowerCase());
  return /\b(size|sz|co\s*ao|co\s*quan|co\s*nao|mac\s*vua|mac\s*size|tu\s*van\s*size|tu\s*van\s*co|chon\s*size|chon\s*co|so\s*do|vua\s*khong|vua\s*ko|fit\s*size|my\s*size|what\s*size)\b/i.test(
    q
  );
}

/**
 * Detects open-ended styling, body-proportion, and outfit-pairing questions
 * (e.g., "dáng người tôi có nên mặc quần ống rộng không", "nên mặc cái gì", "phối đồ sao cho đẹp").
 */
export function isStylingAdviceQuery(rawQuery: string): boolean {
  const q = stripVietnameseDiacritics(String(rawQuery || '').toLowerCase());
  return /\b(nen\s*mac|nen\s*mang|nen\s*chon|mac\s*cai\s*gi|mac\s*gi|co\s*hop|hop\s*khong|hop\s*ko|hop\s*dang|dang\s*nguoi|phoi\s*do|ong\s*rong|ong\s*suong|ong\s*dung|hack\s*dang|che\s*bung|mua\s*he|mua\s*dong|khi\s*hau|thoi\s*tiet|mau\s*hong|mau\s*gi|chat\s*vai|style|outfit|what\s*should\s*i\s*wear|wide\s*leg)\b/i.test(
    q
  );
}

/**
 * Computes exact Storefront-parity ISO 8559 bottomwear size index using real-wear trouser waist offset
 * (+0 cm slim, +3.0 cm regular, +4.5 cm relaxed/loose — matching apps/web/src/utils/garmentSizeCalculator.ts).
 */
function resolveBottomIdxFromWaist(
  waistCm: number,
  fitPreference: FitPreference,
  genderHint?: 'male' | 'female'
): { idx: number; waistInches: number } {
  const offset = fitPreference === 'tight' ? 0 : fitPreference === 'loose' ? 4.5 : 3.0;
  const effectiveWaist = Math.round((waistCm + offset) * 10) / 10;
  const waistInches = Math.round(effectiveWaist / 2.54);

  if (genderHint === 'female') {
    const idx =
      effectiveWaist <= 64
        ? 0
        : effectiveWaist <= 68
          ? 1
          : effectiveWaist <= 72
            ? 2
            : effectiveWaist <= 76
              ? 3
              : 4;
    return { idx, waistInches };
  }

  // Men's shared/size-charts.json bottomwear thresholds (XS<=70, S<=74, M<=79.5, L<=84.5, XL<=89.5, XXL>89.5)
  const idx =
    effectiveWaist <= 70.5
      ? 0
      : effectiveWaist <= 75
        ? 1
        : effectiveWaist <= 80
          ? 2
          : effectiveWaist <= 85
            ? 3
            : effectiveWaist <= 90
              ? 4
              : 5;
  return { idx, waistInches };
}

/**
 * Recommends topwear & bottomwear ISO 8559 / Vietnamese apparel sizes from explicit body metrics or height/weight.
 */
export function recommendSizesFromMetrics(metrics: ParsedBodyMetrics): SizingRecommendation | null {
  const { heightCm, weightKg, chestCm, waistCm, fitPreference, hasBelly, broadShoulders, genderHint } = metrics;

  let topIdx: number | null = null;
  let bottomIdx: number | null = null;
  let explicitWaistInches: number | undefined;

  // Prefer direct anthropometric measurements when present (synchronized with shared/size-charts.json)
  if (chestCm && chestCm > 0) {
    if (genderHint === 'female') {
      topIdx = chestCm <= 82 ? 0 : chestCm <= 86 ? 1 : chestCm <= 90 ? 2 : chestCm <= 94 ? 3 : 4;
    } else {
      topIdx = chestCm <= 84 ? 0 : chestCm <= 90 ? 1 : chestCm <= 96 ? 2 : chestCm <= 102 ? 3 : chestCm <= 108 ? 4 : 5;
    }
  }
  if (waistCm && waistCm > 0) {
    const resolved = resolveBottomIdxFromWaist(waistCm, fitPreference, genderHint);
    bottomIdx = resolved.idx;
    explicitWaistInches = resolved.waistInches;
  }

  // Compute from height + weight when chest/waist not provided
  if ((topIdx === null || bottomIdx === null) && (heightCm || weightKg)) {
    const h = heightCm ?? (genderHint === 'female' ? 160 : 170);
    const w = weightKg ?? (genderHint === 'female' ? 50 : 63);
    const bmi = w / ((h / 100) * (h / 100));

    // Standard Vietnamese / Asian apparel sizing matrix calibrated to ISO 8559-1 ease allowance
    let baseIdx: number;
    if (genderHint === 'female') {
      if (w < 46 && h < 160) baseIdx = 0; // XS
      else if (w <= 52 && h <= 165) baseIdx = 1; // S
      else if (w <= 58 && h <= 170) baseIdx = 2; // M
      else if (w <= 65 && h <= 174) baseIdx = 3; // L
      else if (w <= 73) baseIdx = 4; // XL
      else baseIdx = 5; // XXL
    } else {
      if (w < 50 && h < 164) baseIdx = 0; // XS
      else if (w <= 58 && h <= 170) baseIdx = 1; // S
      else if (w <= 66 && h <= 175) baseIdx = 2; // M
      else if (w <= 75 && h <= 181) baseIdx = 3; // L
      else if (w <= 85 && h <= 187) baseIdx = 4; // XL
      else baseIdx = 5; // XXL
    }

    // Adjust slightly for tall-slim or high-BMI builds
    if (heightCm && heightCm >= 176 && baseIdx < 2) {
      baseIdx = 2; // prevent sleeves/trousers from being too short
    }
    if (bmi >= 25.5 && baseIdx < 5) {
      baseIdx = Math.min(5, baseIdx + 1);
    }

    if (topIdx === null) topIdx = baseIdx;
    if (bottomIdx === null) bottomIdx = baseIdx;
  }

  if (topIdx === null && bottomIdx === null) return null;
  let finalTopIdx = topIdx ?? bottomIdx ?? 2;
  let finalBottomIdx = bottomIdx ?? topIdx ?? 2;

  if (broadShoulders && finalTopIdx < 5) {
    finalTopIdx += 1;
  }
  if (hasBelly) {
    if (finalBottomIdx < 5) finalBottomIdx += 1;
    if (finalTopIdx < 5 && fitPreference !== 'tight') finalTopIdx = Math.max(finalTopIdx, finalBottomIdx);
  }
  if (fitPreference === 'loose') {
    if (finalTopIdx < 5) finalTopIdx += 1;
  }

  const topSize = clampSizeIndex(finalTopIdx);
  const bottomSize = clampSizeIndex(finalBottomIdx);

  const summaryPartsVi: string[] = [];
  const summaryPartsEn: string[] = [];
  if (heightCm) {
    const mStr = heightCm >= 100 ? `1m${String(heightCm - 100).padStart(2, '0')}` : `${heightCm} cm`;
    summaryPartsVi.push(`cao ${mStr}`);
    summaryPartsEn.push(`height ${heightCm} cm`);
  }
  if (weightKg) {
    summaryPartsVi.push(`nặng ${weightKg} kg`);
    summaryPartsEn.push(`weight ${weightKg} kg`);
  }
  if (chestCm) {
    summaryPartsVi.push(`ngực ${chestCm} cm`);
    summaryPartsEn.push(`chest ${chestCm} cm`);
  }
  if (waistCm) {
    summaryPartsVi.push(`eo ${waistCm} cm`);
    summaryPartsEn.push(`waist ${waistCm} cm`);
  }

  let altNoteVi: string | undefined;
  let altNoteEn: string | undefined;
  if (fitPreference === 'regular' && finalTopIdx < 5) {
    const upSize = clampSizeIndex(finalTopIdx + 1);
    altNoteVi = `Nếu bạn thích mặc rộng/oversize hoặc vai rộng hơn bình thường có thể tăng lên size **${upSize}**.`;
    altNoteEn = `If you prefer a relaxed/oversized fit or have broader shoulders, consider sizing up to **${upSize}**.`;
  } else if (fitPreference === 'loose') {
    altNoteVi = 'Đã cộng thêm 1 cỡ theo sở thích mặc rộng thoải mái của bạn.';
    altNoteEn = 'Already sized up for your relaxed/oversized fit preference.';
  } else if (fitPreference === 'tight') {
    altNoteVi = 'Ưu tiên form ôm gọn theo dáng người của bạn.';
    altNoteEn = 'Tailored toward a slim, close-to-body fit.';
  }

  let bodyShapeVi: string | undefined;
  let bodyShapeEn: string | undefined;
  if (chestCm && waistCm && waistCm > 0) {
    const ratio = chestCm / waistCm;
    if (ratio > 1.2) {
      bodyShapeVi = 'Dáng thể thao V-Shape (ngực nở, eo thon)';
      bodyShapeEn = 'Athletic V-Shape (broad chest, trim waist)';
    } else if (ratio < 1.05) {
      bodyShapeVi = 'Dáng đầy đặn phần giữa (ưu tiên form thoải mái)';
      bodyShapeEn = 'Full-midsection / Comfort fit build';
    } else {
      bodyShapeVi = 'Dáng cân đối tiêu chuẩn';
      bodyShapeEn = 'Balanced / Regular proportions';
    }
  }

  return {
    topSize,
    bottomSize,
    pantsNumericSize: explicitWaistInches ? `Số ${explicitWaistInches} (${PANTS_NUMERIC_BY_SIZE[bottomSize]})` : PANTS_NUMERIC_BY_SIZE[bottomSize],
    waistInches: explicitWaistInches,
    bodyShapeVi,
    bodyShapeEn,
    bodySummaryVi: summaryPartsVi.join(', '),
    bodySummaryEn: summaryPartsEn.join(', '),
    altNoteVi,
    altNoteEn,
  };
}
