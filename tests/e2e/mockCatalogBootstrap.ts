import type { Page } from '@playwright/test';

const E2E_SAMPLE_PRODUCTS = [
  {
    id: 'prod-01',
    brand_name: 'Sartoria Milan',
    name: 'Áo Sơ Mi Oxford Dệt Nổi Chuẩn Phom 3D',
    name_en: 'Signature Oxford Textured Shirt',
    slug: 'ao-so-mi-oxford-royal',
    category: 'shirt',
    gender_target: 'male',
    price: 680000,
    sale_price: 590000,
    rating: 4.9,
    reviews_count: 142,
    fabric_material: '100% Giza Cotton Ai Cập (Sợi chải kỹ 80/2)',
    fabric_material_en: '100% Egyptian Giza Cotton (80/2 Combed Yarn)',
    stretch_type: 'Không co giãn',
    image_url: 'https://images.unsplash.com/photo-1602810318383-e386cc2a3ccf?auto=format&fit=crop&w=800&q=80',
    secondary_image_url: 'https://images.unsplash.com/photo-1596755094514-f87e34085b2c?auto=format&fit=crop&w=800&q=80',
    description: 'Áo sơ mi Oxford chuẩn phom 3D.',
    description_en: 'Classic Oxford weave shirt tailored with 3D ISO 8559 fit.',
    is_bestseller: true,
    is_hidden: false,
    variants: [
      {
        id: 'var-01-s',
        size_label: 'S',
        color_name: 'Trắng Sữa (Optic White)',
        color_hex: '#FAFAF9',
        sku: 'OXF-WHT-S',
        stock: 14,
        spec: { chest_cm: 98, waist_cm: 84, shoulder_cm: 42, length_cm: 71, ease_min_cm: 3, ease_max_cm: 7 },
      },
      {
        id: 'var-01-m',
        size_label: 'M',
        color_name: 'Trắng Sữa (Optic White)',
        color_hex: '#FAFAF9',
        sku: 'OXF-WHT-M',
        stock: 28,
        spec: { chest_cm: 102, waist_cm: 88, shoulder_cm: 43.5, length_cm: 73, ease_min_cm: 4, ease_max_cm: 8 },
      },
      {
        id: 'var-01-l',
        size_label: 'L',
        color_name: 'Trắng Sữa (Optic White)',
        color_hex: '#FAFAF9',
        sku: 'OXF-WHT-L',
        stock: 35,
        spec: { chest_cm: 106, waist_cm: 92, shoulder_cm: 45, length_cm: 75, ease_min_cm: 4, ease_max_cm: 8 },
      },
    ],
  },
];

/**
 * Mocks GET /api/v1/commerce/bootstrap in Playwright CI (where no live PostgreSQL backend runs)
 * so storefront E2E journeys stay deterministic while production storefront still renders 0 items on an empty DB.
 */
export async function mockStorefrontCatalog(page: Page): Promise<void> {
  await page.route('**/api/v1/commerce/bootstrap*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          settings: null,
          vouchers: [],
          products: E2E_SAMPLE_PRODUCTS,
        },
        error: null,
        timestamp: new Date().toISOString(),
      }),
    });
  });
}
