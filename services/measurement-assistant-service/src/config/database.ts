import { createServiceDatabase } from '@fitvision3d/service-kit';

const db = createServiceDatabase('measurement');

export const { pool, query, testConnection, closePool } = db;

