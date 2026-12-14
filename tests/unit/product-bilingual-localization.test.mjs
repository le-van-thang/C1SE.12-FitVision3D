import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Bilingual Product Localization (VI / EN) Across Catalog & Future Products', () => {
  it('TC-I18N-PROD-01: backend resolveProductEnglishFields auto-translates Vietnamese titles/fabrics and keeps custom English titles', async () => {
    const { resolveProductEnglishFields, hasVietnameseDiacritics } = await import(
      '../../services/commerce-service/src/modules/commerce/productLocalization.helpers.ts'
    );

    const autoTranslated = resolveProductEnglishFields({
      name: 'Quần Tây Ống Rộng Nữ Xếp Ly Cạp Cao Hack Dáng',
      nameEn: '',
      fabricMaterial: 'Vải lụa co giãn nhẹ thoáng mát',
      category: 'pants',
    });
    assert.equal(hasVietnameseDiacritics(autoTranslated.nameEn), false);
    assert.match(autoTranslated.nameEn, /Tailored Trousers/i);
    assert.match(autoTranslated.nameEn, /Wide-Leg/i);
    assert.match(autoTranslated.nameEn, /High-Waisted/i);
    assert.equal(hasVietnameseDiacritics(autoTranslated.fabricMaterialEn), false);

    // If legacy Vietnamese was stored in name_en, still auto-translate instead of echoing Vietnamese
    const legacyOverwrite = resolveProductEnglishFields({
      name: 'Áo Blazer Nữ 2 Hàng Cúc Dáng Suông Công Sở',
      nameEn: 'Áo Blazer Nữ 2 Hàng Cúc Dáng Suông Công Sở',
      category: 'blazer',
    });
    assert.equal(hasVietnameseDiacritics(legacyOverwrite.nameEn), false);
    assert.match(legacyOverwrite.nameEn, /Blazer/i);
    assert.match(legacyOverwrite.nameEn, /Double-Breasted/i);

    // Custom shop-authored English title is preserved verbatim
    const customEn = resolveProductEnglishFields({
      name: 'Quần Chinos Nam Dáng Slim-Fit Co Giãn Sartoria',
      nameEn: "Sartoria Slim-Fit Stretch Men's Chinos",
      category: 'chinos',
    });
    assert.equal(customEn.nameEn, "Sartoria Slim-Fit Stretch Men's Chinos");
  });

  it('TC-I18N-PROD-02: frontend getLocalizedProductName handles VI, clean EN, and legacy Vietnamese-in-name_en records', async () => {
    const { getLocalizedProductName, hasVietnameseDiacritics } = await import(
      '../../apps/web/src/utils/productLocalization.ts'
    );

    const legacyProd = {
      name: 'Đầm Sơ Mi Linen Cổ V Kèm Đai Thắt Eo Nữ Tính',
      name_en: 'Đầm Sơ Mi Linen Cổ V Kèm Đai Thắt Eo Nữ Tính',
    };

    assert.equal(getLocalizedProductName(legacyProd, 'vi'), legacyProd.name);
    const enTitle = getLocalizedProductName(legacyProd, 'en');
    assert.equal(hasVietnameseDiacritics(enTitle), false);
    assert.match(enTitle, /Shirt Dress/i);
    assert.match(enTitle, /V-Neck/i);
    assert.match(enTitle, /Belted/i);

    const properProd = {
      name: 'Quần Chinos Nam Dáng Slim-Fit Co Giãn Sartoria',
      name_en: "Sartoria Slim-Fit Stretch Men's Chinos",
    };
    assert.equal(getLocalizedProductName(properProd, 'en'), "Sartoria Slim-Fit Stretch Men's Chinos");
  });

  it('TC-I18N-PROD-03: backend createShopProduct/updateShopProduct and all storefront surfaces use localized product helpers', () => {
    const catalogRepo = read(
      'services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts'
    );
    assert.match(catalogRepo, /resolveProductEnglishFields\(/);
    assert.doesNotMatch(catalogRepo, /\$1, \$2, \$3, \$4, \$5, \$5,/);

    for (const rel of [
      'apps/web/src/features/ecommerce/FashionStoreHome.tsx',
      'apps/web/src/features/ecommerce/FitAnalysisDrawer.tsx',
      'apps/web/src/features/ecommerce/SmartCartDrawer.tsx',
      'apps/web/src/features/ecommerce/CheckoutModal.tsx',
      'apps/web/src/features/ecommerce/CustomerProfileModal.tsx',
      'apps/web/src/utils/productShare.ts',
    ]) {
      assert.match(read(rel), /getLocalizedProductName\(/, `Missing getLocalizedProductName in ${rel}`);
    }
  });
});
