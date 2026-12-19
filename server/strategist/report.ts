import crypto from 'node:crypto';
import { many, one, query } from '../db.ts';
import { computeMetrics } from './metrics.ts';
import type { MetricFact } from './metrics.ts';
import { ASSUMPTIONS, RULE_THRESHOLDS, evaluateRules } from './rules.ts';
import type { Finding } from './rules.ts';
import type { MarketCode } from '../../src/types/luster.ts';

/**
 * The report object (spec §5.1): one stored, comparable thing.
 *
 * Order matters and is deliberate: assumptions and data quality come BEFORE any
 * number, so a reader knows what is measured and what is assumed before reading
 * a figure. Nothing here calls a model — v1 is deterministic end to end.
 */

export const RULES_VERSION = 'r1';
const MAX_UNKNOWNS = 6;

export type ReportMode = 'market_analysis' | 'strategy' | 'marketing';

export interface AssumptionLine {
  id: string;
  text: string;
}

export interface StrategistReport {
  reportId: string;
  generatedAt: string;
  mode: ReportMode;
  market: MarketCode;
  period: { from: string; to: string; compareTo?: { from: string; to: string } };
  dataQuality: { score: number; missing: string[] };
  assumptions: AssumptionLine[];
  verdict: {
    headline: string;
    lines: string[];
    topAction?: { findingId: string; action: string; impact?: { value: number; unit: string } };
  };
  facts: MetricFact[];
  findings: Finding[];
  unknowns: string[];
  /** What each rule needs before it fires, so a quiet report can say why it is quiet. */
  thresholds: Array<{
    ruleId: string;
    label: string;
    comparison: 'above' | 'below';
    threshold: number;
    unit: string;
    text: string;
  }>;
  engine: { rulesVersion: string; model: string | null; factsHash: string };
}

const DAY = 24 * 60 * 60 * 1000;

function sha256(value: string): string {
  return 'sha256:' + crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Assumptions that actually affected a finding in this report. */
function assumptionsFor(findings: Finding[]): AssumptionLine[] {
  const lines: AssumptionLine[] = [];
  const seen = new Set<string>();
  for (const finding of findings) {
    const assumption = finding.expectedImpact?.assumption;
    if (!assumption || seen.has(assumption)) continue;
    seen.add(assumption);
    lines.push({ id: `a_${lines.length + 1}`, text: assumption });
  }
  if (findings.some((finding) => finding.expectedImpact)) {
    lines.push({
      id: `a_${lines.length + 1}`,
      text: `نسب الاسترداد الافتراضية: ${Math.round(ASSUMPTIONS.recoverableLostShare * 100)}٪ من القيمة الخاسرة، ${Math.round(
        ASSUMPTIONS.recoverableRefusalShare * 100
      )}٪ من تكلفة الرفض، ${Math.round(ASSUMPTIONS.marginGapRecovery * 100)}٪ من فارق الهامش — دي افتراضات، مش قياس.`,
    });
  }
  return lines;
}

/** What we could not measure, phrased as a question the merchant can act on. */
function buildUnknowns(facts: Record<string, MetricFact>): string[] {
  const seen = new Set<string>();
  const unknowns: string[] = [];
  for (const fact of Object.values(facts)) {
    if (!fact.available && fact.unavailableReason) {
      const line = `${fact.label}: ${fact.unavailableReason}`;
      // Two facts can share a label and a reason (amount and percentage of the
      // same margin); the merchant should read it once.
      if (seen.has(line)) continue;
      seen.add(line);
      unknowns.push(line);
    }
  }
  return unknowns.slice(0, MAX_UNKNOWNS);
}

function headlineFor(findings: Finding[], market: MarketCode): string {
  if (findings.length === 0) {
    return 'مفيش إشارة قوية في الفترة دي — الأرقام الأساسية سليمة، راجع المقارنة بالفترة اللي قبلها.';
  }
  const top = findings[0];
  if (!top) return 'التقرير جاهز.';
  const withMoney = findings.find((finding) => finding.expectedImpact);
  return withMoney ? top.title : `${top.title} (${market === 'SA' ? 'السعودية' : 'مصر'})`;
}

export interface BuildReportInput {
  market: MarketCode;
  mode?: ReportMode;
  from?: Date;
  to?: Date;
  compare?: boolean;
  createdBy?: string;
}

export async function buildReport(input: BuildReportInput): Promise<StrategistReport> {
  const to = input.to ?? new Date();
  const from = input.from ?? new Date(to.getTime() - 30 * DAY);
  const compareFrom = input.compare ? new Date(from.getTime() - (to.getTime() - from.getTime())) : undefined;

  const metrics = await computeMetrics({
    market: input.market,
    from,
    to,
    ...(compareFrom ? { compareFrom, compareTo: from } : {}),
  });

  // Two facts can share a label with different units (amount and percentage of
  // the same margin); the merchant must never see one label on two numbers.
  const labelCounts = new Map<string, number>();
  for (const fact of Object.values(metrics.facts)) {
    labelCounts.set(fact.label, (labelCounts.get(fact.label) ?? 0) + 1);
  }
  for (const fact of Object.values(metrics.facts)) {
    if ((labelCounts.get(fact.label) ?? 0) > 1) {
      fact.label = fact.unit === 'pct' ? `${fact.label} %` : `${fact.label} (${fact.unit})`;
      labelCounts.set(fact.label, 1);
    }
  }

  const findings = evaluateRules(metrics.facts, input.market);
  const assumptions = assumptionsFor(findings);
  const unknowns = buildUnknowns(metrics.facts);
  const top = findings[0];

  const report: StrategistReport = {
    reportId: newId('rep'),
    generatedAt: new Date().toISOString(),
    mode: input.mode ?? 'market_analysis',
    market: input.market,
    period: {
      from: from.toISOString(),
      to: to.toISOString(),
      ...(compareFrom ? { compareTo: { from: compareFrom.toISOString(), to: from.toISOString() } } : {}),
    },
    dataQuality: metrics.dataQuality,
    assumptions,
    verdict: {
      headline: headlineFor(findings, input.market),
      lines: findings.slice(0, 3).map((finding) => finding.title),
      ...(top
        ? {
            topAction: {
              findingId: top.id,
              action: top.action,
              ...(top.expectedImpact
                ? { impact: { value: top.expectedImpact.value, unit: top.expectedImpact.unit } }
                : {}),
            },
          }
        : {}),
    },
    facts: Object.values(metrics.facts),
    findings,
    unknowns,
    thresholds: RULE_THRESHOLDS.map((rule) => ({
      ruleId: rule.ruleId,
      label: rule.label,
      comparison: rule.comparison,
      threshold: rule.threshold,
      unit: rule.unit,
      text: rule.text,
    })),
    engine: {
      rulesVersion: RULES_VERSION,
      model: null,
      factsHash: sha256(JSON.stringify(metrics.facts)),
    },
  };

  return report;
}

export async function saveReport(report: StrategistReport, createdBy?: string): Promise<void> {
  await query(
    `insert into strategist_reports
       (id, mode, market, period_from, period_to, data_quality_score, facts_hash,
        rules_version, prompt_version, model, report, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, null, null, $9::jsonb, $10)`,
    [
      report.reportId,
      report.mode,
      report.market,
      report.period.from,
      report.period.to,
      report.dataQuality.score,
      report.engine.factsHash,
      report.engine.rulesVersion,
      JSON.stringify(report),
      createdBy ?? null,
    ]
  );
}

export async function listReports(
  market: MarketCode,
  limit = 20
): Promise<Array<{ id: string; market: string; mode: string; createdAt: string; dataQuality: number; headline: string }>> {
  const rows = await many<{
    id: string;
    market: string;
    mode: string;
    created_at: Date;
    data_quality_score: number;
    headline: string | null;
  }>(
    `select id, market, mode, created_at, data_quality_score,
            report -> 'verdict' ->> 'headline' as headline
       from strategist_reports
      where market = $1
      order by created_at desc
      limit $2`,
    [market, limit]
  );
  return rows.map((row) => ({
    id: row.id,
    market: row.market,
    mode: row.mode,
    createdAt: new Date(row.created_at).toISOString(),
    dataQuality: row.data_quality_score,
    headline: row.headline ?? '',
  }));
}

export async function getReport(id: string): Promise<StrategistReport | null> {
  const row = await one<{ report: StrategistReport }>(
    'select report from strategist_reports where id = $1',
    [id]
  );
  return row?.report ?? null;
}

export interface FactDelta {
  id: string;
  label: string;
  current: number | null;
  previous: number | null;
  deltaPct: number | null;
}

/** Period-over-period comparison, computed from the stored report and a fresh run. */
export async function compareReport(report: StrategistReport): Promise<{
  current: StrategistReport;
  previous: FactDelta[];
}> {
  const currentFrom = new Date(report.period.from);
  const currentTo = new Date(report.period.to);
  const span = currentTo.getTime() - currentFrom.getTime();
  const previousTo = new Date(currentFrom.getTime());
  const previousFrom = new Date(previousTo.getTime() - span);

  const previousMetrics = await computeMetrics({
    market: report.market,
    from: previousFrom,
    to: previousTo,
  });

  const previous = report.facts.map((fact) => {
    const before = previousMetrics.facts[fact.id];
    const currentValue = fact.available ? fact.value : null;
    const previousValue = before && before.available ? before.value : null;
    const deltaPct =
      currentValue !== null && previousValue !== null && previousValue !== 0
        ? Math.round(((currentValue - previousValue) / previousValue) * 10000) / 100
        : null;
    return {
      id: fact.id,
      label: fact.label,
      current: currentValue,
      previous: previousValue,
      deltaPct,
    };
  });

  return { current: report, previous };
}
