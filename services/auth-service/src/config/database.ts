import { createServiceDatabase } from '@fitvision3d/service-kit';

const db = createServiceDatabase('auth');

export const { pool, query, testConnection, closePool } = db;

