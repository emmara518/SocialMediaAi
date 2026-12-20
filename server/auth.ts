import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { many, one, query } from './db.ts';

/**
 * Single-admin authentication.
 *
 * The panel has exactly one operator account for v1, configured through
 * ADMIN_EMAIL / ADMIN_PASSWORD. The password is stored as scrypt with a random
 * per-user salt; the session is an opaque random token whose sha256 lives in
 * `auth_sessions`, so sessions survive restarts and work across instances.
 */

export const AUTH_COOKIE_NAME = 'luster_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

const MIN_PASSWORD_LENGTH = 10;

/**
 * The owner's preview login is short on purpose ("admin"). The relaxed floor is
 * opt-in through ALLOW_WEAK_ADMIN_PASSWORD and announced on every use, so a
 * short password is never mistaken for the real setting.
 */
function minPasswordLength(): number {
  if (process.env['ALLOW_WEAK_ADMIN_PASSWORD'] === 'true') {
    console.warn(
      '[auth] ALLOW_WEAK_ADMIN_PASSWORD=true — short admin passwords accepted (preview login). Change it before sharing the panel URL.'
    );
    return 1;
  }
  return MIN_PASSWORD_LENGTH;
}

const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

interface AuthUser {
  id: string;
  email: string;
  role: string;
}

export interface UserRecord {
  id: string;
  email: string;
  role: string;
}

/**
 * Two roles exist: `admin` (the owner: can add people) and `operator` (runs
 * the shop: products, orders, conversations, publishing). Nothing else in the
 * app is role-gated today because the app has no destructive endpoints; this
 * is the one action an operator must not have.
 */
export const USER_ROLES = ['admin', 'operator'] as const;
export type UserRole = (typeof USER_ROLES)[number];

const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      KEY_LEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await derive(password, salt);
  return [
    'scrypt',
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString('base64'),
    key.toString('base64'),
  ].join('$');
}

export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[4] ?? '', 'base64');
  const expected = Buffer.from(parts[5] ?? '', 'base64');
  if (salt.length === 0 || expected.length !== KEY_LEN) return false;
  const actual = await derive(password, salt);
  return (
    actual.length === expected.length &&
    crypto.timingSafeEqual(actual, expected)
  );
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Creates or updates the single admin account from the environment. */
export async function ensureAdminUser(): Promise<void> {
  const email = (process.env['ADMIN_EMAIL'] || '').trim().toLowerCase();
  const password = process.env['ADMIN_PASSWORD'] || '';

  if (!email || !password) {
    throw new Error(
      'MISSING_ADMIN_CREDENTIALS: set ADMIN_EMAIL and ADMIN_PASSWORD. They create (or update) the panel login on boot.'
    );
  }
  const floor = minPasswordLength();
  if (password.length < floor) {
    throw new Error(`WEAK_ADMIN_PASSWORD: ADMIN_PASSWORD must be at least ${floor} characters.`);
  }

  // Bootstrap only: an existing admin row is never rewritten on boot. Changing
  // the password is an explicit command (scripts/set-admin-password.ts), so a
  // deploy can never rotate a password out from under whoever holds it.
  const existing = await one<{ password_hash: string }>(
    'select password_hash from users where email = $1',
    [email]
  );
  if (existing) return;

  const passwordHash = await hashPassword(password);
  const id = `user-${sha256Hex(email).slice(0, 16)}`;
  await query(
    `insert into users (id, email, password_hash, role)
     values ($1, $2, $3, 'admin')
     on conflict (email) do update set password_hash = excluded.password_hash`,
    [id, email, passwordHash]
  );
}

/** Explicit password change. The only path that rewrites an admin password. */
export async function setAdminPassword(email: string, password: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const floor = minPasswordLength();
  if (password.length < floor) {
    throw new Error(`WEAK_ADMIN_PASSWORD: password must be at least ${floor} characters.`);
  }
  const passwordHash = await hashPassword(password);
  const result = await query(
    'update users set password_hash = $1 where email = $2',
    [passwordHash, normalized]
  );
  if (result.rowCount === 0) {
    throw new Error(`NO_SUCH_ADMIN: no user row for ${normalized}.`);
  }
}

export async function createAuthSession(
  userId: string
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await query(
    `insert into auth_sessions (token_hash, user_id, expires_at) values ($1, $2, $3)`,
    [sha256Hex(token), userId, expiresAt]
  );
  return { token, expiresAt };
}

export async function getSessionUser(
  token: string | undefined
): Promise<AuthUser | null> {
  if (!token) return null;
  const row = await one<{ id: string; email: string; role: string }>(
    `select u.id, u.email, u.role
       from auth_sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [sha256Hex(token)]
  );
  return row ? { id: row.id, email: row.email, role: row.role } : null;
}

/**
 * Adds a person to the panel with their own login. Only an admin session may
 * call this; the password is hashed here and never logged or returned.
 */
export async function createUser(input: {
  email: string;
  password: string;
  role?: string;
}): Promise<UserRecord> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error('INVALID_EMAIL: اكتب بريد إلكتروني صحيح.');
  }
  const role = (input.role || 'operator').trim().toLowerCase();
  if (!USER_ROLES.includes(role as UserRole)) {
    throw new Error('INVALID_ROLE: الدور لازم يكون admin أو operator.');
  }
  const floor = minPasswordLength();
  if (input.password.length < floor) {
    throw new Error(`WEAK_PASSWORD: كلمة المرور لازم ${floor} حرف على الأقل.`);
  }
  const existing = await one<{ id: string }>(
    'select id from users where email = $1',
    [email]
  );
  if (existing) {
    throw new Error('EMAIL_TAKEN: فيه حساب بالبريد ده بالفعل.');
  }
  const passwordHash = await hashPassword(input.password);
  const id = `user-${sha256Hex(email).slice(0, 16)}`;
  await query(
    'insert into users (id, email, password_hash, role) values ($1, $2, $3, $4)',
    [id, email, passwordHash, role]
  );
  return { id, email, role };
}

export async function deleteUser(id: string): Promise<void> {
  await query('delete from users where id = $1', [id]);
}

export async function listUsers(): Promise<UserRecord[]> {
  return await many<{ id: string; email: string; role: string }>(
    'select id, email, role from users order by created_at asc'
  );
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return;
  await query('delete from auth_sessions where token_hash = $1', [sha256Hex(token)]);
}

export async function pruneExpiredAuthSessions(): Promise<void> {
  await query('delete from auth_sessions where expires_at <= now()');
}

export function readSessionToken(req: Request): string | undefined {
  const raw = req.cookies?.[AUTH_COOKIE_NAME];
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

function cookieIsSecure(): boolean {
  const appUrl = process.env['APP_URL'] || '';
  return appUrl.startsWith('https://');
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: cookieIsSecure(),
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: cookieIsSecure(),
    sameSite: 'lax',
    path: '/',
  });
}

/** Middleware: every /api route except the Meta webhook and login. */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await getSessionUser(readSessionToken(req));
    if (!user) {
      res.status(401).json({ error: 'يجب تسجيل الدخول للمتابعة.' });
      return;
    }
    (res.locals as { user?: AuthUser }).user = user;
    next();
  } catch (error) {
    console.error('Auth check failed:', error);
    res.status(500).json({ error: 'تعذر التحقق من الجلسة.' });
  }
}

function clientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    typeof forwarded === 'string' && forwarded.length > 0
      ? forwarded.split(',')[0]?.trim()
      : req.ip;
  return ip || 'unknown';
}

function tooManyAttempts(key: string): boolean {
  const entry = loginAttempts.get(key);
  if (!entry) return false;
  if (entry.resetAt <= Date.now()) {
    loginAttempts.delete(key);
    return false;
  }
  return entry.count >= LOGIN_MAX_ATTEMPTS;
}

function recordFailure(key: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export async function handleLogin(req: Request, res: Response): Promise<void> {
  const key = clientKey(req);
  if (tooManyAttempts(key)) {
    res.status(429).json({ error: 'محاولات دخول كثيرة. حاول بعد عشر دقائق.' });
    return;
  }

  const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'أدخل البريد وكلمة المرور.' });
    return;
  }

  const row = await one<{ id: string; password_hash: string }>(
    'select id, password_hash from users where email = $1',
    [email]
  );

  const stored = row?.password_hash ?? (await hashPassword('placeholder-for-timing'));
  const ok = await verifyPassword(password, stored);

  if (!row || !ok) {
    recordFailure(key);
    res.status(401).json({ error: 'بيانات الدخول غير صحيحة.' });
    return;
  }

  loginAttempts.delete(key);
  const session = await createAuthSession(row.id);
  setSessionCookie(res, session.token, session.expiresAt);
  res.json({ ok: true, email });
}

export async function handleLogout(req: Request, res: Response): Promise<void> {
  await destroySession(readSessionToken(req));
  clearSessionCookie(res);
  res.json({ ok: true });
}

export async function handleMe(req: Request, res: Response): Promise<void> {
  const user = await getSessionUser(readSessionToken(req));
  if (!user) {
    res.status(401).json({ error: 'غير مسجل الدخول.' });
    return;
  }
  res.json({ user });
}
