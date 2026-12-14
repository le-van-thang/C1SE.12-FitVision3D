/**
 * System-Wide Synchronization Test for Product Category: `chinos` (Quần Kaki / Chinos)
 * Ensures every layer (Backend, AI Retriever, 3D Fit Engine, Storefront, Sidebar,
 * Shop Create/Edit, Admin Catalog, and VI/EN i18n) supports `chinos` consistently.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const read = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Product Category `chinos` (Quần Kaki / Chinos) — System-Wide Sync', () => {
  it('TC-CHINO-01: Backend commerce-service accepts chinos and maps its 3D size chart specs to pants', () => {
    const catalogRepo = read('services/commerce-service/src/modules/commerce/repositories/settingsCatalog.repository.ts');
    const shared = read('services/commerce-service/src/modules/commerce/repositories/commerce.shared.ts');

    assert.match(catalogRepo, /\['shirt', 'polo', 'pants', 'chinos', 'dress', 'blazer'\]\.includes\(payload\.category\)/);
    assert.match(catalogRepo, /\['shirt', 'polo', 'pants', 'chinos', 'dress', 'blazer'\]\.includes\(patch\.category\)/);
    assert.match(catalogRepo, /category === 'pants' \|\| category === 'chinos'/);
    assert.match(catalogRepo, /nextCategory === 'pants' \|\| nextCategory === 'chinos'/);
    assert.match(shared, /category === 'chinos'\s*\?\s*'pants'/);
  });

  it('TC-CHINO-02: AI catalogRetriever recognizes kaki/chino queries as categoryHint=chinos', () => {
    const retriever = read('services/measurement-assistant-service/src/modules/ai/bots/catalogRetriever.ts');
    assert.match(retriever, /\(kaki\|chino\).*categoryHint = 'chinos'/);
  });

  it('TC-CHINO-03: Frontend types, API, 3D Fit Engine, Virtual Studio, Storefront, ShopPortal, EditModal, Admin & i18n all support chinos', () => {
    const files = [
      'apps/web/src/features/ecommerce/types.ts',
      'apps/web/src/services/commerceApi.ts',
      'apps/web/src/features/ecommerce/fitCalculator.ts',
      'apps/web/src/features/ecommerce/FitAnalysisDrawer.tsx',
      'apps/web/src/features/ecommerce/VellVirtualStudioModal.tsx',
      'apps/web/src/features/ecommerce/FashionStoreHome.tsx',
      'apps/web/src/features/ecommerce/FashionSidebarNav.tsx',
      'apps/web/src/pages/ShopPortal.tsx',
      'apps/web/src/components/shop/ShopProductEditModal.tsx',
      'apps/web/src/components/admin/AdminOperationsTabs.tsx',
    ];
    for (const f of files) {
      assert.match(read(f), /'chinos'|"chinos"/, `Missing 'chinos' support in ${f}`);
    }

    const vi = JSON.parse(read('apps/web/src/i18n/vi.json'));
    const en = JSON.parse(read('apps/web/src/i18n/en.json'));
    assert.equal(vi.storefrontW1.tabChinos, 'Quần Kaki / Chinos');
    assert.equal(en.storefrontW1.tabChinos, 'Khaki / Chinos');
    assert.equal(vi.adminOpsW3.catChinos, 'Quần Kaki / Chinos');
    assert.equal(en.adminOpsW3.catChinos, 'Khaki / Chinos');
    assert.equal(vi.shopPortalW2.catChinos, 'Quần Kaki / Chinos');
    assert.equal(en.shopPortalW2.catChinos, 'Khaki / Chinos');
  });
});
