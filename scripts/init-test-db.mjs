import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const host = process.env.TEST_DB_HOST || process.env.DB_HOST || '127.0.0.1';
const port = parseInt(process.env.TEST_DB_PORT || process.env.DB_PORT || '5432', 10);
const user = process.env.TEST_DB_USER || process.env.DB_USER || 'postgres';
const password = process.env.TEST_DB_PASSWORD || process.env.DB_PASSWORD || 'postgres';
const database = process.env.TEST_DB_NAME || process.env.DB_NAME || 'fitvision3d_test';

if (!database.toLowerCase().includes('test')) {
  console.error(`[init-test-db] Refusing to initialize non-test database: "${database}"`);
  process.exit(1);
}

const MIGRATIONS = [
  'database/migrations/20261105_complete_schema.sql',
  'database/migrations/20261117_commerce_and_membership.sql',
  'database/migrations/20261120_measurements_13_metrics.sql',
  'database/migrations/20261120_orders_security_inventory.sql',
  'database/migrations/20261126_paypal_and_clean_shop.sql',
  'database/migrations/20261129_pr30_shop_settings.sql',
  'database/migrations/20261129_microservice_schemas.sql',
  'database/migrations/20261201_cleanup_tailor_and_add_missing_tables.sql',
  'database/migrations/20261202_voucher_validity_and_limits.sql',
  'database/migrations/20261203_admin_system_settings.sql',
  'database/migrations/20261212_shop_vouchers_approval.sql',
  'database/migrations/20261212_order_escrow_delivery_proof.sql',
  'database/migrations/20261212_shop_tier_and_mall_governance.sql',
  'database/migrations/20261213_shop_combos.sql',
];

const client = new pg.Client({ host, port, user, password, database });

async function main() {
  await client.connect();
  try {
    for (const relPath of MIGRATIONS) {
      const fullPath = path.join(repoRoot, relPath);
      const sql = fs.readFileSync(fullPath, 'utf8');
      await client.query(sql);
      console.log(`✓ Applied ${relPath}`);
    }
    console.log(`✨ Initialized PostgreSQL test database "${database}" (${MIGRATIONS.length} migrations).`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[init-test-db] Migration failed:', err?.message || err);
  process.exit(1);
});
