import { createServiceDatabase } from '@fitvision3d/service-kit';

const db = createServiceDatabase('commerce');

export const { pool, query, testConnection, closePool } = db;

