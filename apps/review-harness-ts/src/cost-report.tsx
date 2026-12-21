// @io-wall-ok network

import { Card } from '@heroui/react';
import { useEffect, useState } from 'react';
import { Badge } from './controls';

type CostSloRow = {
  readonly id: string;
  readonly name: string;
  readonly category: 'financial' | 'resource' | 'invariant';
  readonly target: number;
  readonly actual: number;
  readonly unit: string;
  readonly passed: boolean;
};

type WaterfallRow = {
  readonly id: string;
  readonly label: string;
  readonly category: 'resource-reduction' | 'pricing-model-correction';
  readonly beforeUsdPerMau: number;
  readonly afterUsdPerMau: number;
  readonly sharePct: number;
};

type CostFloorRow = {
  readonly id: string;
  readonly operation: string;
  readonly floorLabel: string;
  readonly currentLabel: string;
  readonly limitingFactor: string;
};

type CostForecastRow = {
  readonly mau: number;
  readonly planetScaleTier: string;
  readonly fixedCostUsd: number;
  readonly variableOverageUsd: number;
  readonly totalMonthlyUsd: number;
  readonly costPerMauUsd: number;
  readonly grossMarginPct: number;
  readonly primaryBottleneck: string;
};

type CostReportPayload = {
  readonly version: string;
  readonly beforeMauUsd: number;
  readonly afterMauUsd: number;
  readonly resourceReductionSharePct: number;
  readonly pricingCorrectionSharePct: number;
  readonly slos: readonly CostSloRow[];
  readonly waterfall: readonly WaterfallRow[];
  readonly floor: readonly CostFloorRow[];
  readonly forecast: readonly CostForecastRow[];
};

const DEFAULT_COST_REPORT: CostReportPayload = {
  version: '2026-12-v2',
  beforeMauUsd: 0.058467,
  afterMauUsd: 0.000347,
  resourceReductionSharePct: 99.88,
  pricingCorrectionSharePct: 0.12,
  slos: [
    {
      id: 'fin-mau-variable',
      name: 'Variable infrastructure cost per MAU (pure overage floor)',
      category: 'financial',
      target: 0.0004,
      actual: 0.000347,
      unit: 'USD/MAU',
      passed: true,
    },
    {
      id: 'fin-mp-game-variable',
      name: 'Variable cost per completed ordinary multiplayer game',
      category: 'financial',
      target: 0.00005,
      actual: 0.000044,
      unit: 'USD/game',
      passed: true,
    },
    {
      id: 'fin-idle-fg-hour',
      name: 'Variable cost per foreground idle connected player-hour',
      category: 'financial',
      target: 0.000005,
      actual: 0.0000016,
      unit: 'USD/hour',
      passed: true,
    },
    {
      id: 'inv-live-move-zero-db',
      name: 'Zero PlanetScale queries per ordinary live multiplayer move',
      category: 'invariant',
      target: 0,
      actual: 0,
      unit: 'queries/move',
      passed: true,
    },
    {
      id: 'inv-local-gameplay-zero',
      name: 'Zero marginal server cost for purely local gameplay',
      category: 'invariant',
      target: 0,
      actual: 0,
      unit: 'USD/game',
      passed: true,
    },
    {
      id: 'inv-pubsub-zero-kv',
      name: 'Zero DO storage ops for ephemeral PubSub subscriptions',
      category: 'invariant',
      target: 0,
      actual: 0,
      unit: 'DO ops',
      passed: true,
    },
    {
      id: 'inv-idle-bg-zero-requests',
      name: 'Zero Worker invocations during background tab inactivity',
      category: 'invariant',
      target: 0,
      actual: 0,
      unit: 'invocations/hr',
      passed: true,
    },
  ],
  waterfall: [
    {
      id: 'do-hibernation-and-idle-storm',
      label: 'Remove PubSubHub 120s residency timer & background idle storms',
      category: 'resource-reduction',
      beforeUsdPerMau: 0.058467,
      afterUsdPerMau: 0.00512,
      sharePct: 91.79,
    },
    {
      id: 'pubsub-zero-kv-and-sampling-pass1',
      label: 'Zero PubSub DO storage ops, bearer cache & 5% trace sampling',
      category: 'resource-reduction',
      beforeUsdPerMau: 0.00512,
      afterUsdPerMau: 0.000651,
      sharePct: 7.69,
    },
    {
      id: 'idle-30m-backoff-and-1pct-tracing',
      label:
        '30m push-covered idle backoff, 30m auth revalidation & 1% tracing',
      category: 'resource-reduction',
      beforeUsdPerMau: 0.000651,
      afterUsdPerMau: 0.000592,
      sharePct: 0.1,
    },
    {
      id: 'sqlite-do-pricing-correction',
      label: 'Pricing-model correction: legacy KV to deployed SQLite DOs',
      category: 'pricing-model-correction',
      beforeUsdPerMau: 0.000592,
      afterUsdPerMau: 0.000524,
      sharePct: 0.12,
    },
    {
      id: 'authoritative-do-multiplayer-and-single-row-commit',
      label:
        'Authoritative Room DO multiplayer & single-row inline-dedup commits',
      category: 'resource-reduction',
      beforeUsdPerMau: 0.000524,
      afterUsdPerMau: 0.000347,
      sharePct: 0.3,
    },
  ],
  floor: [
    {
      id: 'submit-live-action',
      operation: 'Submit & persist live multiplayer move',
      floorLabel: '1 DO SQLite write, 0 DB queries',
      currentLabel: '1 DO SQLite write, 0 DB queries (AT FLOOR)',
      limitingFactor: 'Cloudflare SQLite DO durability ($1.00/M rows written)',
    },
    {
      id: 'complete-game',
      operation: 'Complete game & update Glicko-2 ratings',
      floorLabel: '1 Worker, O(1) Postgres flush',
      currentLabel: '1 Worker, 6 queries / 4 writes',
      limitingFactor: 'Durable relational history + exactly-once rating update',
    },
    {
      id: 'local-game',
      operation: 'Purely local / single-player game',
      floorLabel: '$0.00 / 0 requests',
      currentLabel: '$0.00 / 0 requests (AT FLOOR)',
      limitingFactor: '100% client-side execution in local SQLite room runtime',
    },
  ],
  forecast: [
    {
      mau: 1_000,
      planetScaleTier: 'PS_DEV_AWS_ARM',
      fixedCostUsd: 10,
      variableOverageUsd: 0,
      totalMonthlyUsd: 10,
      costPerMauUsd: 0.01,
      grossMarginPct: 98.0,
      primaryBottleneck: 'Fixed base plans (within included allowances)',
    },
    {
      mau: 10_000,
      planetScaleTier: 'PS_DEV_AWS_ARM',
      fixedCostUsd: 10,
      variableOverageUsd: 0,
      totalMonthlyUsd: 10,
      costPerMauUsd: 0.001,
      grossMarginPct: 99.8,
      primaryBottleneck: 'Fixed base plans (within included allowances)',
    },
    {
      mau: 100_000,
      planetScaleTier: 'PS_DEV_AWS_ARM',
      fixedCostUsd: 10,
      variableOverageUsd: 1.59,
      totalMonthlyUsd: 11.59,
      costPerMauUsd: 0.000116,
      grossMarginPct: 99.98,
      primaryBottleneck: 'Fixed base plans (46.9 peak QPS on PS_DEV_AWS_ARM)',
    },
    {
      mau: 1_000_000,
      planetScaleTier: 'PS_10',
      fixedCostUsd: 44,
      variableOverageUsd: 290.9,
      totalMonthlyUsd: 334.9,
      costPerMauUsd: 0.000335,
      grossMarginPct: 99.93,
      primaryBottleneck: 'Cloudflare DO SQLite row writes ($1.00/M overage)',
    },
    {
      mau: 10_000_000,
      planetScaleTier: 'PS_80',
      fixedCostUsd: 324,
      variableOverageUsd: 3_511.12,
      totalMonthlyUsd: 3_835.12,
      costPerMauUsd: 0.000384,
      grossMarginPct: 99.92,
      primaryBottleneck: 'Cloudflare DO SQLite row writes ($1.00/M overage)',
    },
  ],
};

function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  if (amount < 0.001) return `$${amount.toFixed(6)}`;
  if (amount < 1) return `$${amount.toFixed(4)}`;
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function SloSection({ slos }: { readonly slos: readonly CostSloRow[] }) {
  const passing = slos.filter((s) => s.passed).length;
  return (
    <Card>
      <Card.Header>
        <Card.Title>
          Cost-efficiency SLOs &amp; ratchet ({passing}/{slos.length} passing)
        </Card.Title>
      </Card.Header>
      <Card.Content>
        <section className="table">
          {slos.map((slo) => (
            <article key={slo.id}>
              <Badge value={slo.passed ? 'verified' : 'failed'} />
              <strong>{slo.name}</strong>
              <span>
                Actual:{' '}
                {slo.unit.startsWith('USD')
                  ? formatUsd(slo.actual)
                  : slo.actual}{' '}
                {slo.unit} · Target &le;{' '}
                {slo.unit.startsWith('USD')
                  ? formatUsd(slo.target)
                  : slo.target}{' '}
                {slo.unit}
              </span>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

function WaterfallSection({ report }: { readonly report: CostReportPayload }) {
  return (
    <Card>
      <Card.Header>
        <Card.Title>
          Cost attribution waterfall (
          {report.resourceReductionSharePct.toFixed(2)}% resource cuts vs{' '}
          {report.pricingCorrectionSharePct.toFixed(2)}% pricing correction)
        </Card.Title>
      </Card.Header>
      <Card.Content>
        <section className="table">
          {report.waterfall.map((step) => (
            <article key={step.id}>
              <Badge
                value={
                  step.category === 'resource-reduction' ? 'verified' : 'stale'
                }
              />
              <strong>{step.label}</strong>
              <span>
                {formatUsd(step.beforeUsdPerMau)} &rarr;{' '}
                {formatUsd(step.afterUsdPerMau)} ({step.sharePct.toFixed(2)}% of
                total savings)
              </span>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

function FloorSection({ floor }: { readonly floor: readonly CostFloorRow[] }) {
  return (
    <Card>
      <Card.Header>
        <Card.Title>
          Irreducible cost floor vs current implementation
        </Card.Title>
      </Card.Header>
      <Card.Content>
        <section className="table">
          {floor.map((row) => (
            <article key={row.id}>
              <strong>{row.operation}</strong>
              <span>
                Floor: {row.floorLabel} · Current: {row.currentLabel}
              </span>
              <p>{row.limitingFactor}</p>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

function ForecastSection({
  forecast,
}: {
  readonly forecast: readonly CostForecastRow[];
}) {
  return (
    <Card>
      <Card.Header>
        <Card.Title>
          Capacity &amp; cost scaling forecast (1k &rarr; 10M MAU)
        </Card.Title>
      </Card.Header>
      <Card.Content>
        <section className="table">
          {forecast.map((row) => (
            <article key={row.mau}>
              <strong>{row.mau.toLocaleString('en-US')} MAU</strong>
              <span>
                Total: {formatUsd(row.totalMonthlyUsd)}/mo (Fixed{' '}
                {formatUsd(row.fixedCostUsd)} + Variable{' '}
                {formatUsd(row.variableOverageUsd)}) ·{' '}
                {formatUsd(row.costPerMauUsd)}/MAU · {row.planetScaleTier} ·
                Margin {row.grossMarginPct.toFixed(2)}%
              </span>
              <p>{row.primaryBottleneck}</p>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

export function CostReport() {
  const [report, setReport] = useState<CostReportPayload>(DEFAULT_COST_REPORT);
  useEffect(() => {
    fetch('/cost-report')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CostReportPayload | null) => {
        if (data && Array.isArray(data.slos)) setReport(data);
      })
      .catch(() => undefined);
  }, []);

  const reductionPct =
    report.beforeMauUsd > 0
      ? ((report.beforeMauUsd - report.afterMauUsd) / report.beforeMauUsd) * 100
      : 0;
  return (
    <>
      <div className="heading">
        <div>
          <div className="eyebrow">
            Infrastructure economics &nbsp; / &nbsp; Model {report.version}
          </div>
          <h1>Cost efficiency &amp; SLOs</h1>
        </div>
        <span>
          Variable MAU cost: {formatUsd(report.beforeMauUsd)} &rarr;{' '}
          {formatUsd(report.afterMauUsd)} (-{reductionPct.toFixed(2)}%)
        </span>
      </div>
      <SloSection slos={report.slos} />
      <WaterfallSection report={report} />
      <FloorSection floor={report.floor} />
      <ForecastSection forecast={report.forecast} />
    </>
  );
}
