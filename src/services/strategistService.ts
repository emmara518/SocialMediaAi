import type { MarketCode } from '../types/luster';

/**
 * Strategist v2 client: reports, plans and strategy templates.
 * All numbers come from the server's deterministic engine — this file only
 * moves them and never computes a metric.
 */

export interface StrategistFact {
  id: string;
  label: string;
  value: number | null;
  unit: 'EGP' | 'SAR' | 'pct' | 'count' | 'ratio' | 'minutes' | 'days';
  available: boolean;
  coverage: number;
  unavailableReason?: string;
  sampleSize?: number;
  inputs: string[];
  source: string;
  deltaPct?: number;
}

export interface StrategistFinding {
  id: string;
  ruleId: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  action: string;
  expectedImpact?: { formulaId: string; value: number; unit: string; inputs: Record<string, number>; assumption?: string };
  confidence: 'high' | 'medium' | 'low';
  evidenceMetrics: string[];
}

export interface StrategistReport {
  reportId: string;
  generatedAt: string;
  mode: string;
  market: MarketCode;
  period: { from: string; to: string };
  dataQuality: { score: number; missing: string[] };
  assumptions: Array<{ id: string; text: string }>;
  verdict: {
    headline: string;
    lines: string[];
    topAction?: { findingId: string; action: string; impact?: { value: number; unit: string } };
  };
  facts: StrategistFact[];
  findings: StrategistFinding[];
  unknowns: string[];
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

export interface PlanObjective {
  id: string;
  title: string;
  metricId: string | null;
  baseline: { value: number | null; unit: string };
  target: { value: number | null; unit: string; change: string };
  checkHow: string;
  deadline: string;
  status: 'pending' | 'done' | 'missed';
  note?: string;
}

export interface StrategistPlan {
  id: string;
  market: MarketCode;
  period: 'week' | 'month';
  startsOn: string;
  endsOn: string;
  reportId: string | null;
  objectives: PlanObjective[];
}

export interface StrategyResult {
  template: 'pricing_ladder' | 'bundle' | 'threshold_offer';
  ok: boolean;
  currency: string;
  steps: Array<{ label: string; value: number; unit: 'money' | 'pct'; note?: string }>;
  impact?: { formulaId: string; value: number; unit: string; inputs: Record<string, number> };
  warnings: string[];
  rejectedReason?: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || 'تعذر إتمام الطلب.');
  return data as T;
}

export const strategistApi = {
  generate: (market: MarketCode) =>
    request<{ report: StrategistReport }>('/api/strategist/report', {
      method: 'POST',
      body: JSON.stringify({ market, mode: 'market_analysis', compare: true }),
    }).then((data) => data.report),

  latest: async (market: MarketCode): Promise<StrategistReport | null> => {
    const list = await request<{ reports: Array<{ id: string }> }>(
      `/api/strategist/reports?market=${market}&limit=1`
    );
    const first = list.reports[0];
    if (!first) return null;
    const report = await request<{ report: StrategistReport }>(
      `/api/strategist/reports/${encodeURIComponent(first.id)}`
    );
    return report.report;
  },

  plan: (market: MarketCode, period: 'week' | 'month', reportId?: string) =>
    request<{ plan: StrategistPlan }>('/api/strategist/plan', {
      method: 'POST',
      body: JSON.stringify({ market, period, ...(reportId ? { reportId } : {}) }),
    }).then((data) => data.plan),

  strategy: (template: string, body: Record<string, unknown>) =>
    request<{ result: StrategyResult }>(`/api/strategist/strategy/${template}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((data) => data.result),
};

export function formatFactValue(fact: StrategistFact, market: MarketCode): string {
  if (!fact.available || fact.value === null) return '—';
  const currency = fact.unit === 'SAR' ? 'ر.س' : fact.unit === 'EGP' ? 'ج.م' : '';
  if (fact.unit === 'pct') return `${Math.round(fact.value * 100)}٪`;
  if (fact.unit === 'minutes') return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(fact.value)} د`;
  if (fact.unit === 'days') return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(fact.value)} يوم`;
  if (fact.unit === 'count') return new Intl.NumberFormat('en-US').format(fact.value);
  if (fact.unit === 'ratio') return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(fact.value);
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(fact.value)} ${currency || (market === 'SA' ? 'ر.س' : 'ج.م')}`;
}
