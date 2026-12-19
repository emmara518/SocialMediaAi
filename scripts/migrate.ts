import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, isDbConfigured } from '../server/db.ts';

if (!isDbConfigured()) {
  console.error('DATABASE_URL is not set. Nothing to migrate.');
  process.exit(1);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.join(here, '..', 'server', 'schema.sql');
const sql = fs.readFileSync(schemaPath, 'utf8');

await getDb().query(sql);
console.log('Schema applied from server/schema.sql');
