import type { Request, Response } from 'express';
import { createApp } from '../server.ts';

/**
 * Vercel serverless entry point.
 *
 * The whole Express app is built once per instance and reused across
 * invocations. All state lives in Postgres (sessions, Meta OAuth state, webhook
 * events), so nothing depends on the process staying alive between requests.
 */
const appPromise = createApp();

export default async function handler(req: Request, res: Response): Promise<void> {
  const app = await appPromise;
  app(req, res);
}
