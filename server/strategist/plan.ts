import { one, query } from '../db.ts';
import type { MarketCode } from '../../src/types/luster.ts';
import type { StrategistReport } from './report.ts';

/**
 * Weekly/monthly plan (spec §6).
 *
 * Generated deterministically from a report's findings: every objective has a
 * baseline from a real fact, a target, how it will be checked, and a deadline.
 * The week starts on Sunday (the merchant's decision).
 */

export type PlanPeriod = 'week' | 'month';
export type ObjectiveStatus = 'pending' | 'done' | 'missed';

export interface PlanObjective {
  id: string;
  title: string;
  metricId: string | null;
  baseline: { value: number | null; unit: string };
  target: { value: number | null; unit: string; change: string };
  checkHow: string;
  deadline: string;
  status: ObjectiveStatus;
  note?: string;
}

export interface StrategistPlan {
  id: string;
  market: MarketCode;
  period: PlanPeriod;
  startsOn: string;
  endsOn: string;
  reportId: string | null;
  objectives: PlanObjective[];
}

const DAY = 24 * 60 * 60 * 1000;

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Cairo wall-clock start of the current week (Sunday) or month. */
export function periodBounds(period: PlanPeriod, now = new Date()): { startsOn: string; endsOn: string } {
  const cairoNow = new Date(now.toLocaleString('en-US', { timeZone: 'Africa/Cairo' }));
  if (period === 'month') {
    const start = new Date(Date.UTC(cairoNow.getUTCFullYear(), cairoNow.getUTCMonth(), 1));
    const end = new Date(Date.UTC(cairoNow.getUTCFullYear(), cairoNow.getUTCMonth() + 1, 0));
    return { startsOn: isoDate(start), endsOn: isoDate(end) };
  }
  const dayOfWeek = cairoNow.getUTCDay(); // 0 = Sunday
  const start = new Date(Date.UTC(cairoNow.getUTCFullYear(), cairoNow.getUTCMonth(), cairoNow.getUTCDate() - dayOfWeek));
  const end = new Date(start.getTime() + 6 * DAY);
  return { startsOn: isoDate(start), endsOn: isoDate(end) };
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function objectiveFromFinding(
  report: StrategistReport,
  findingIndex: number,
  deadline: string
): PlanObjective | null {
  const finding = report.findings[findingIndex];
  if (!finding) return null;
  const evidence = finding.evidenceMetrics
    .map((id) => report.facts.find((fact) => fact.id === id))
    .find((fact) => fact && fact.available && fact.value !== null);

  const baselineValue = evidence?.value ?? null;
  const unit = evidence?.unit ?? 'count';
  const improvement =
    finding.ruleId === 'price_objection_dominant'
      ? 0.2
      : finding.ruleId === 'cod_refusal_spike'
      ? 0.3
      : finding.ruleId === 'margin_leak_shipping'
      ? 1
      : finding.ruleId === 'slow_first_response'
      ? 0.5
      : 0.15;

  const targetValue =
    baselineValue === null
      ? null
      : unit === 'pct' || unit === 'minutes' || unit === 'days'
      ? Math.round(baselineValue * (1 - improvement) * 1000) / 1000
      : Math.round(baselineValue * (1 + improvement));

  return {
    id: newId('obj'),
    title: finding.action,
    metricId: evidence?.id ?? null,
    baseline: { value: baselineValue, unit },
    target: {
      value: targetValue,
      unit,
      change: unit === 'pct' || unit === 'minutes' || unit === 'days' ? 'lower' : 'higher',
    },
    checkHow: `قِس ${evidence?.label ?? 'المؤشر'} في نهاية الفترة وقارنه بـ${baselineValue ?? '—'}`,
    deadline,
    status: 'pending',
  };
}

export async function generatePlan(input: {
  market: MarketCode;
  period: PlanPeriod;
  report: StrategistReport;
  reportId?: string;
}): Promise<StrategistPlan> {
  const bounds = periodBounds(input.period);
  const maxObjectives = input.period === 'week' ? 3 : 5;
  const objectives: PlanObjective[] = [];
  for (let index = 0; index < input.report.findings.length && objectives.length < maxObjectives; index += 1) {
    const objective = objectiveFromFinding(input.report, index, bounds.endsOn);
    if (objective) objectives.push(objective);
  }

  const plan: StrategistPlan = {
    id: newId('plan'),
    market: input.market,
    period: input.period,
    startsOn: bounds.startsOn,
    endsOn: bounds.endsOn,
    reportId: input.reportId ?? input.report.reportId,
    objectives,
  };

  await query(
    `insert into strategist_plans (id, market, period, starts_on, ends_on, report_id, objectives)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [plan.id, plan.market, plan.period, plan.startsOn, plan.endsOn, plan.reportId, JSON.stringify(objectives)]
  );

  return plan;
}

export async function currentPlan(market: MarketCode): Promise<StrategistPlan | null> {
  const row = await one<{
    id: string;
    market: MarketCode;
    period: PlanPeriod;
    starts_on: string;
    ends_on: string;
    report_id: string | null;
    objectives: PlanObjective[];
  }>(
    `select id, market, period, starts_on::text as starts_on, ends_on::text as ends_on, report_id, objectives
       from strategist_plans
      where market = $1
      order by starts_on desc, created_at desc
      limit 1`,
    [market]
  );
  if (!row) return null;
  return {
    id: row.id,
    market: row.market,
    period: row.period,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    reportId: row.report_id,
    objectives: row.objectives ?? [],
  };
}

export async function updateObjective(
  planId: string,
  objectiveId: string,
  patch: { status?: ObjectiveStatus; note?: string }
): Promise<StrategistPlan | null> {
  const row = await one<{ objectives: PlanObjective[] }>(
    'select objectives from strategist_plans where id = $1',
    [planId]
  );
  if (!row) return null;
  const objectives = (row.objectives ?? []).map((objective) =>
    objective.id === objectiveId
      ? {
          ...objective,
          ...(patch.status ? { status: patch.status } : {}),
          ...(patch.note ? { note: patch.note } : {}),
        }
      : objective
  );
  await query('update strategist_plans set objectives = $2::jsonb where id = $1', [
    planId,
    JSON.stringify(objectives),
  ]);
  return currentPlanById(planId);
}

async function currentPlanById(planId: string): Promise<StrategistPlan | null> {
  const row = await one<{
    id: string;
    market: MarketCode;
    period: PlanPeriod;
    starts_on: string;
    ends_on: string;
    report_id: string | null;
    objectives: PlanObjective[];
  }>(
    `select id, market, period, starts_on::text as starts_on, ends_on::text as ends_on, report_id, objectives
       from strategist_plans where id = $1`,
    [planId]
  );
  if (!row) return null;
  return {
    id: row.id,
    market: row.market,
    period: row.period,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    reportId: row.report_id,
    objectives: row.objectives ?? [],
  };
}
