import app from './app.js';
import { env } from './config/env.js';
import { testConnection, closePool } from './config/database.js';
import { ensureCommerceTablesAndSeed } from './modules/commerce/commerce.bootstrap.js';

async function bootstrap() {
  const isDbConnected = await testConnection();
  if (isDbConnected) {
    await ensureCommerceTablesAndSeed();
  }

  const server = app.listen(env.PORT, () => {
    console.log(`🛍️ [commerce-service] Running at http://localhost:${env.PORT} (schema=commerce, db=${isDbConnected ? 'connected' : 'fallback'})`);
  });

  const gracefulShutdown = async (signal: string) => {
    console.log(`[commerce-service] ${signal} received. Shutting down...`);
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('❌ [commerce-service] Failed to start:', err);
  process.exit(1);
});

