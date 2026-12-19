import { Router } from 'express';
import { safeRouter } from '../http.ts';
import type { Request, Response } from 'express';
import type { MarketCode } from '../../src/types/luster.ts';
import { buildReport, compareReport, getReport, listReports, saveReport } from './report.ts';
import type { ReportMode } from './report.ts';
import { currentPlan, generatePlan, updateObjective } from './plan.ts';
import type { ObjectiveStatus, PlanPeriod } from './plan.ts';
import { computeMetrics } from './metrics.ts';
import { runTemplate } from './strategies.ts';
import type { StrategyTemplate } from './strategies.ts';

/**
 * Strategist v2 HTTP surface (spec §11). Every route sits behind the admin
 * session middleware mounted in server.ts, and the account comes from that
 * session — never from the request body.
 */

const MARKETS: MarketCode[] = ['EG', 'SA'];

function marketOf(value: unknown): MarketCode | null {
  const market = typeof value === 'string' ? value : '';
  return MARKETS.includes(market as MarketCode) ? (market as MarketCode) : null;
}

function asDate(value: unknown): Date | undefined {
  if (typeof value !== 'string') return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function createStrategistRouter(): Router {
  const router = safeRouter();

  router.post('/report', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const market = marketOf(body['market']);
    if (!market) {
      res.status(400).json({ error: 'حدد السوق: EG أو SA.' });
      return;
    }
    const mode = (typeof body['mode'] === 'string' ? body['mode'] : 'market_analysis') as ReportMode;
    const report = await buildReport({
      market,
      mode,
      from: asDate(body['from']),
      to: asDate(body['to']),
      compare: body['compare'] !== false,
      createdBy: (res.locals as { user?: { email?: string } }).user?.email,
    });
    await saveReport(report, (res.locals as { user?: { email?: string } }).user?.email);
    res.json({ report });
  });

  router.get('/reports', async (req: Request, res: Response) => {
    const market = marketOf(req.query['market']);
    if (!market) {
      res.status(400).json({ error: 'حدد السوق: EG أو SA.' });
      return;
    }
    const limit = Math.min(Number(req.query['limit']) || 20, 50);
    res.json({ reports: await listReports(market, limit) });
  });

  router.get('/reports/:id', async (req: Request, res: Response) => {
    const report = await getReport(req.params['id'] as string);
    if (!report) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }
    res.json({ report });
  });

  router.get('/reports/:id/compare', async (req: Request, res: Response) => {
    const report = await getReport(req.params['id'] as string);
    if (!report) {
      res.status(404).json({ error: 'التقرير غير موجود.' });
      return;
    }
    const comparison = await compareReport(report);
    res.json(comparison);
  });

  router.post('/plan', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const market = marketOf(body['market']);
    if (!market) {
      res.status(400).json({ error: 'حدد السوق: EG أو SA.' });
      return;
    }
    const period: PlanPeriod = body['period'] === 'week' ? 'week' : 'month';
    const reportId = typeof body['reportId'] === 'string' ? body['reportId'] : undefined;
    const report = reportId ? await getReport(reportId) : null;
    const source = report ?? (await buildReport({ market, compare: false }));
    if (!report) {
      await saveReport(source, (res.locals as { user?: { email?: string } }).user?.email);
    }
    const plan = await generatePlan({ market, period, report: source, reportId: source.reportId });
    res.json({ plan });
  });

  router.get('/plan/current', async (req: Request, res: Response) => {
    const market = marketOf(req.query['market']);
    if (!market) {
      res.status(400).json({ error: 'حدد السوق: EG أو SA.' });
      return;
    }
    res.json({ plan: await currentPlan(market) });
  });

  router.patch('/plan/:id/objectives/:oid', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = body['status'];
    if (status !== undefined && !['pending', 'done', 'missed'].includes(String(status))) {
      res.status(400).json({ error: 'حالة غير صالحة.' });
      return;
    }
    const plan = await updateObjective(
      req.params['id'] as string,
      req.params['oid'] as string,
      {
        ...(status ? { status: status as ObjectiveStatus } : {}),
        ...(typeof body['note'] === 'string' ? { note: body['note'] } : {}),
      }
    );
    if (!plan) {
      res.status(404).json({ error: 'الخطة غير موجودة.' });
      return;
    }
    res.json({ plan });
  });

  router.post('/strategy/:template', async (req: Request, res: Response) => {
    const template = req.params['template'] as StrategyTemplate;
    if (!['pricing_ladder', 'bundle', 'threshold_offer'].includes(template)) {
      res.status(404).json({ error: 'قالب غير معروف.' });
      return;
    }
    const result = await runTemplate(template, (req.body ?? {}) as Record<string, unknown>);
    res.json({ result });
  });

  router.post('/metrics', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const market = marketOf(body['market']);
    if (!market) {
      res.status(400).json({ error: 'حدد السوق: EG أو SA.' });
      return;
    }
    const from = asDate(body['from']) ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = asDate(body['to']) ?? new Date();
    const metrics = await computeMetrics({ market, from, to });
    const keys = Array.isArray(body['keys']) ? body['keys'].map(String) : null;
    const facts = Object.values(metrics.facts).filter((fact) => !keys || keys.includes(fact.id));
    res.json({ facts, dataQuality: metrics.dataQuality, period: metrics.period });
  });

  return router;
}
