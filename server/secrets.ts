import crypto from 'node:crypto';

/**
 * Page access tokens have to be stored so the webhook can answer Meta when no
 * admin is logged in. They are encrypted at rest with AES-256-GCM using a key
 * derived from SESSION_SECRET, so a database dump alone does not expose them.
 */

const PREFIX = 'v1';

function deriveKey(): Buffer {
  const secret = process.env['SESSION_SECRET'];
  if (!secret || secret.length < 16) {
    throw new Error(
      'MISSING_SESSION_SECRET: set SESSION_SECRET (16+ chars). It protects stored Meta access tokens.'
    );
  }
  return crypto.scryptSync(secret, 'luster-token-key', 32);
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString('base64'), tag.toString('base64'), ciphertext.toString('base64')].join(':');
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error('Stored secret is not in the expected format.');
  }
  const iv = Buffer.from(parts[1] ?? '', 'base64');
  const tag = Buffer.from(parts[2] ?? '', 'base64');
  const ciphertext = Buffer.from(parts[3] ?? '', 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
