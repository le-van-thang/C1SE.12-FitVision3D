/**
 * Frontend Bilingual Product Localization Helpers (VI / EN)
 *
 * Guarantees every product title & fabric label switches cleanly between Vietnamese and English,
 * even if an older DB record or newly created product stored Vietnamese text in `name_en`.
 */

const VIETNAMESE_DIACRITICS_RE =
  /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ]/;

export function hasVietnameseDiacritics(text?: string | null): boolean {
  return VIETNAMESE_DIACRITICS_RE.test(String(text || ''));
}

function viPhrase(phrase: string): RegExp {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<=^|[\\s,./()\\-])${escaped}(?=$|[\\s,./()\\-])`, 'gi');
}

const FASHION_PHRASE_MAP: Array<[RegExp, string]> = [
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
  [viPhrase('phong cách ý'), 'Italian-Style'],
  [viPhrase('chuẩn ý'), 'Italian Tailored'],
  [viPhrase('công sở'), 'Office'],
  [viPhrase('thanh lịch'), 'Elegant'],
  [viPhrase('nữ tính'), 'Feminine'],
  [viPhrase('lịch lãm'), 'Refined'],
  [viPhrase('tối giản'), 'Minimalist'],
  [viPhrase('nam'), "Men's"],
  [viPhrase('nữ'), "Women's"],
  [viPhrase('lụa tơ tằm'), 'Mulberry Silk'],
  [viPhrase('lụa'), 'Silk'],
  [viPhrase('vải lanh'), 'Linen'],
  [viPhrase('vải bông'), 'Cotton'],
  [viPhrase('vải'), 'Fabric'],
  [viPhrase('len'), 'Wool'],
  [viPhrase('nhung'), 'Velvet'],
  [viPhrase('da lộn'), 'Suede'],
];

export function autoTranslateVietnameseProductText(viText: string): string {
  const raw = String(viText || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  if (!hasVietnameseDiacritics(raw)) return raw;

  let out = raw;
  for (const [pattern, replacement] of FASHION_PHRASE_MAP) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(/\s+/g, ' ').trim();
  if (hasVietnameseDiacritics(out)) {
    out = out
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D');
  }
  return out;
}

export function getLocalizedProductName(
  product: { name?: string | null; name_en?: string | null } | null | undefined,
  locale: 'vi' | 'en' | string
): string {
  if (!product) return '';
  const viName = String(product.name || '').trim();
  if (locale !== 'en') return viName;

  const enName = String(product.name_en || '').trim();
  if (enName && !hasVietnameseDiacritics(enName)) {
    return enName;
  }
  return autoTranslateVietnameseProductText(viName);
}

export function getLocalizedProductFabric(
  product: { fabric_material?: string | null; fabric_material_en?: string | null } | null | undefined,
  locale: 'vi' | 'en' | string
): string {
  if (!product) return '';
  const viFabric = String(product.fabric_material || '').trim();
  if (locale !== 'en') return viFabric;

  const enFabric = String(product.fabric_material_en || '').trim();
  if (enFabric && !hasVietnameseDiacritics(enFabric)) {
    return enFabric;
  }
  return autoTranslateVietnameseProductText(viFabric);
}
