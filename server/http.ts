import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import { Router as createRouter } from 'express';

/**
 * Async route safety.
 *
 * Express 4 does not catch a rejected promise from an async handler: the
 * rejection escapes as an unhandled rejection and takes the whole process
 * down. One authenticated request with an unknown id was enough to stop the
 * server. Every router here is built through safeRouter(), and server.ts ends
 * with errorHandler, so a database error becomes a JSON error and the next
 * request still gets an answer.
 */

export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown
): RequestHandler {
  return (req, res, next) => {
    void Promise.resolve(handler(req, res, next)).catch(next);
  };
}

const METHODS = ['get', 'post', 'patch', 'put', 'delete', 'all'] as const;

/** A Router whose handlers can throw or reject without killing the process. */
export function safeRouter(): Router {
  const router = createRouter();
  for (const method of METHODS) {
    const original = router[method].bind(router) as (...args: unknown[]) => unknown;
    (router as unknown as Record<string, unknown>)[method] = (path: unknown, ...handlers: unknown[]) =>
      original(
        path,
        ...handlers.map((handler) =>
          typeof handler === 'function' ? asyncHandler(handler as (req: Request, res: Response, next: NextFunction) => Promise<unknown>) : handler
        )
      );
  }
  return router;
}

interface DbErrorShape {
  code?: string;
  constraint?: string;
}

/** Turn a database error into a status the client can act on. */
export function statusForError(error: unknown): number {
  const code = (error as DbErrorShape)?.code;
  if (code === '23503' || code === '23505') return 409; // foreign key / unique
  if (code === '23502' || code === '23514' || code === '22P02') return 400; // not null / check / bad input
  return 500;
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(error);
    return;
  }
  const status = statusForError(error);
  const message = error instanceof Error ? error.message : 'خطأ غير متوقع.';
  console.error(`[api] ${status} ${message}`);
  res.status(status).json({
    error:
      status === 409
        ? 'العنصر مرتبط بحاجة مش موجودة أو مكرر — راجع البيانات.'
        : status === 400
          ? 'بيانات غير صالحة.'
          : 'خطأ في الخادم. جرّب تاني.',
  });
}
