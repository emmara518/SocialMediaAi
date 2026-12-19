import 'dotenv/config';
import { isDbConfigured } from '../server/db.ts';
import { setAdminPassword } from '../server/auth.ts';

/**
 * Explicit admin password change. The only command that rewrites a password:
 * booting the server never touches an existing admin row.
 *
 * Usage: ADMIN_EMAIL=... NEW_ADMIN_PASSWORD=... npx tsx scripts/set-admin-password.ts
 */

const email = (process.env['ADMIN_EMAIL'] || '').trim();
const password = process.env['NEW_ADMIN_PASSWORD'] || '';

if (!isDbConfigured()) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}
if (!email || password.length < 10) {
  console.error('Set ADMIN_EMAIL and NEW_ADMIN_PASSWORD (10+ characters).');
  process.exit(1);
}

await setAdminPassword(email, password);
console.log(`Password changed for ${email}.`);
