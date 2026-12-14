import { pool, query } from '../../../config/database.js';
import { ensureCommerceTablesAndSeed } from '../commerce.bootstrap.js';

export interface SyncCartItemInput {
  productId: string;
  variantSku?: string;
  sizeLabel: string;
  colorName?: string;
  colorHex?: string;
  quantity: number;
}

export const cartRepository = {
  async getUserCart(userId: string) {
    await ensureCommerceTablesAndSeed();
    return query(
      `SELECT c.id, c.product_id, c.variant_sku, c.size_label, c.color_name, c.color_hex, c.quantity, c.updated_at,
              p.name AS product_name, p.slug AS product_slug, p.brand_name,
              COALESCE(p.sale_price, p.price) AS unit_price
       FROM cart_items c
       JOIN products p ON p.id = c.product_id
       WHERE c.user_id = $1
       ORDER BY c.updated_at DESC
       LIMIT 30`,
      [userId]
    );
  },

  async syncUserCart(userId: string, rawItems: SyncCartItemInput[]) {
    await ensureCommerceTablesAndSeed();
    const cleanItems = (Array.isArray(rawItems) ? rawItems : [])
      .slice(0, 30)
      .map((it) => ({
        productId: String(it?.productId || '').trim().slice(0, 128),
        variantSku: String(it?.variantSku || '').trim().slice(0, 128),
        sizeLabel: String(it?.sizeLabel || 'M').trim().slice(0, 32),
        colorName: String(it?.colorName || '').trim().slice(0, 64),
        colorHex: String(it?.colorHex || '').trim().slice(0, 32),
        quantity: Math.max(1, Math.min(99, Math.round(Number(it?.quantity || 1)))),
      }))
      .filter((it) => it.productId.length > 0);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize concurrent cart sync calls from multiple browser tabs of the same user
      await client.query("SELECT pg_advisory_xact_lock(hashtext('cart:' || $1))", [userId]);
      await client.query('DELETE FROM cart_items WHERE user_id = $1', [userId]);

      for (const item of cleanItems) {
        await client.query(
          `INSERT INTO cart_items (user_id, product_id, variant_sku, size_label, color_name, color_hex, quantity, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
           ON CONFLICT (user_id, product_id, size_label, color_hex)
           DO UPDATE SET quantity = LEAST(99, cart_items.quantity + EXCLUDED.quantity),
                         variant_sku = EXCLUDED.variant_sku,
                         color_name = EXCLUDED.color_name,
                         updated_at = NOW()`,
          [
            userId,
            item.productId,
            item.variantSku,
            item.sizeLabel,
            item.colorName,
            item.colorHex,
            item.quantity,
          ]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    return cartRepository.getUserCart(userId);
  },
};
