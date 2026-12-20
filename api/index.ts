import type { Request, Response } from 'express';
import { createApp } from '../server.ts';
import { ensureAdminUser } from '../server/auth.ts';

/**
 * Vercel serverless entry point.
 *
 * The whole Express app is built once per instance and reused across
 * invocations. All state lives in Postgres (sessions, Meta OAuth state, webhook
 * events), so nothing depends on the process staying alive between requests.
 */
const appPromise = createApp();

// The Express entry calls ensureAdminUser() on boot; the serverless entry has
// to do the same or a fresh environment never gets its first login. It is
// idempotent (an existing row is never rewritten) and it must not take the
// app down when the two variables are not set.
void ensureAdminUser().catch((error: unknown) => {
  console.warn(
    '[boot] ensureAdminUser skipped:',
    error instanceof Error ? error.message.split(':')[0] : 'unknown'
  );
});

export default async function handler(req: Request, res: Response): Promise<void> {
  const app = await appPromise;
  app(req, res);
}
