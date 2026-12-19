import 'dotenv/config';
import { isDbConfigured } from '../server/db.ts';
import { seedMockData } from '../server/seedData.ts';

if (!isDbConfigured()) {
  console.error('DATABASE_URL is not set. Nothing to seed.');
  process.exit(1);
}

const result = await seedMockData();
if (!result.seeded) {
  console.log('Database already has products — seed skipped.');
} else {
  console.log('Seeded demo data:', result.counts);
}
