/**
 * Bilingual Fashion Product Localization Helpers (VI -> EN)
 *
 * Ensures every product created or updated by a Shop automatically receives a
 * clean English title & fabric label even if the Shop only fills Vietnamese fields.
 */

const VIETNAMESE_DIACRITICS_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

export function hasVietnameseDiacritics(text?: string | null): boolean {
  return VIETNAMESE_DIACRITICS_RE.test(String(text || ''));
}

// Unicode-safe word boundary helper (JS \b fails on non-ASCII letters like đ, á, ơ, ư)
function viPhrase(phrase: string): RegExp {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<=^|[\\s,./()\\-])${escaped}(?=$|[\\s,./()\\-])`, 'gi');
}

// Ordered longest-phrase-first so multi-word Vietnamese fashion terms translate naturally
const FASHION_PHRASE_MAP: Array<[RegExp, string]> = [
  // Garment types
  [viPhrase('đầm sơ mi'), 'Shirt Dress'],
  [viPhrase('áo sơ mi'), 'Shirt'],
  [viPhrase('áo blazer'), 'Blazer'],
  [viPhrase('áo vest'), 'Suit Jacket'],
  [viPhrase('áo polo'), 'Polo Shirt'],
  [viPhrase('áo thun'), 'T-Shirt'],
  [viPhrase('áo phông'), 'T-Shirt'],
  [viPhrase('áo khoác'), 'Jacket'],
  [viPhrase('quần tây'), 'Tailored Trousers'],
  [viPhrase('quần âu'), 'Dress Trousers'],
  [viPhrase('quần chinos'), 'Chinos'],
  [viPhrase('quần kaki'), 'Khaki Chinos'],
  [viPhrase('quần dài'), 'Trousers'],
  [viPhrase('quần short'), 'Shorts'],
  [viPhrase('chân váy'), 'Skirt'],
  [viPhrase('đầm'), 'Dress'],
  [viPhrase('váy'), 'Dress'],
  // Fit, cut & details
  [viPhrase('2 hàng cúc'), 'Double-Breasted'],
  [viPhrase('hai hàng cúc'), 'Double-Breasted'],
  [viPhrase('2 cúc'), 'Two-Button'],
  [viPhrase('1 cúc'), 'Single-Button'],
  [viPhrase('kèm đai thắt eo'), 'Belted'],
  [viPhrase('đai thắt eo'), 'Belted Waist'],
  [viPhrase('ống rộng'), 'Wide-Leg'],
  [viPhrase('ống đứng'), 'Straight-Leg'],
  [viPhrase('ống suông'), 'Relaxed-Leg'],
  [viPhrase('xếp ly'), 'Pleated'],
  [viPhrase('cạp cao'), 'High-Waisted'],
  [viPhrase('hack dáng'), 'Flattering'],
  [viPhrase('tôn dáng'), 'Tailored Fit'],
  [viPhrase('dáng slim-fit'), 'Slim-Fit'],
  [viPhrase('dáng regular'), 'Regular-Fit'],
  [viPhrase('dáng suông'), 'Relaxed-Fit'],
  [viPhrase('dáng rộng'), 'Oversized'],
  [viPhrase('dáng ôm'), 'Fitted'],
  [viPhrase('dáng may đo'), 'Tailored'],
  [viPhrase('cổ đức'), 'Classic Collar'],
  [viPhrase('cổ tròn'), 'Crewneck'],
  [viPhrase('cổ v'), 'V-Neck'],
  [viPhrase('cổ bẻ'), 'Collared'],
  [viPhrase('tay dài'), 'Long-Sleeve'],
  [viPhrase('tay ngắn'), 'Short-Sleeve'],
  [viPhrase('dệt kim'), 'Knit'],
  [viPhrase('co giãn nhẹ'), 'Light Stretch'],
  [viPhrase('co giãn'), 'Stretch'],
  [viPhrase('không nhăn'), 'Wrinkle-Free'],
  [viPhrase('ít nhăn'), 'Wrinkle-Resistant'],
  [viPhrase('thoáng mát'), 'Breathable'],
  [viPhrase('cao cấp'), 'Premium'],
  [viPhrase('chính hãng'), 'Authentic'],
  // Style & audience
  [viPhrase('phong cách ý'), 'Italian-Style'],
  [viPhrase('chuẩn ý'), 'Italian Tailored'],
  [viPhrase('công sở'), 'Office'],
  [viPhrase('thanh lịch'), 'Elegant'],
  [viPhrase('nữ tính'), 'Feminine'],
  [viPhrase('lịch lãm'), 'Refined'],
  [viPhrase('tối giản'), 'Minimalist'],
  [viPhrase('nam'), "Men's"],
  [viPhrase('nữ'), "Women's"],
  // Fabrics
  [viPhrase('lụa tơ tằm'), 'Mulberry Silk'],
  [viPhrase('lụa'), 'Silk'],
  [viPhrase('vải lanh'), 'Linen'],
  [viPhrase('vải bông'), 'Cotton'],
  [viPhrase('vải'), 'Fabric'],
  [viPhrase('len'), 'Wool'],
  [viPhrase('nhung'), 'Velvet'],
  [viPhrase('da lộn'), 'Suede'],
  [viPhrase('trắng'), 'White'],
  [viPhrase('đen'), 'Black'],
  [viPhrase('xanh navy'), 'Navy Blue'],
  [viPhrase('xám'), 'Grey'],
  [viPhrase('be'), 'Beige'],
];

function normalizeSpaces(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

function stripResidualDiacritics(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function translateVietnameseFashionTitle(viTitle: string, category?: string): string {
  const raw = normalizeSpaces(String(viTitle || ''));
  if (!raw) return '';
  if (!hasVietnameseDiacritics(raw)) return raw;

  let out = raw;
  for (const [pattern, replacement] of FASHION_PHRASE_MAP) {
    out = out.replace(pattern, replacement);
  }

  out = normalizeSpaces(out);
  if (hasVietnameseDiacritics(out)) {
    out = stripResidualDiacritics(out);
  }

  // Fallback category prefix if translation ended up empty
  if (!out && category) {
    const catLabels: Record<string, string> = {
      shirt: 'Tailored Shirt',
      polo: 'Polo Shirt',
      pants: 'Tailored Trousers',
      chinos: 'Slim-Fit Chinos',
      dress: 'Tailored Dress',
      blazer: 'Tailored Blazer',
    };
    return catLabels[category] || 'Fashion Garment';
  }

  return out;
}

export function translateVietnameseFabric(viFabric: string): string {
  const raw = normalizeSpaces(String(viFabric || ''));
  if (!raw) return 'Premium Cotton';
  if (!hasVietnameseDiacritics(raw)) return raw;

  let out = raw;
  for (const [pattern, replacement] of FASHION_PHRASE_MAP) {
    out = out.replace(pattern, replacement);
  }
  out = normalizeSpaces(out);
  if (hasVietnameseDiacritics(out)) {
    out = stripResidualDiacritics(out);
  }
  return out;
}

export function resolveProductEnglishFields(input: {
  name: string;
  nameEn?: string | null;
  fabricMaterial?: string | null;
  fabricMaterialEn?: string | null;
  description?: string | null;
  descriptionEn?: string | null;
  category?: string;
}): {
  nameEn: string;
  fabricMaterialEn: string;
  descriptionEn: string;
} {
  const cleanName = normalizeSpaces(input.name || '');
  const candidateNameEn = normalizeSpaces(input.nameEn || '');
  const nameEn =
    candidateNameEn && !hasVietnameseDiacritics(candidateNameEn)
      ? candidateNameEn
      : translateVietnameseFashionTitle(cleanName, input.category);

  const cleanFabric = normalizeSpaces(input.fabricMaterial || '');
  const candidateFabricEn = normalizeSpaces(input.fabricMaterialEn || '');
  const fabricMaterialEn =
    candidateFabricEn && !hasVietnameseDiacritics(candidateFabricEn)
      ? candidateFabricEn
      : translateVietnameseFabric(cleanFabric);

  const cleanDesc = normalizeSpaces(input.description || '');
  const candidateDescEn = normalizeSpaces(input.descriptionEn || '');
  const descriptionEn =
    candidateDescEn && !hasVietnameseDiacritics(candidateDescEn)
      ? candidateDescEn
      : cleanDesc && !hasVietnameseDiacritics(cleanDesc)
        ? cleanDesc
        : `${nameEn} — crafted with ${fabricMaterialEn} for precise 3D-tailored comfort.`;

  return { nameEn, fabricMaterialEn, descriptionEn };
}
