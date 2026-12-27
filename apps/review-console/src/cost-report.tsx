import { Card } from '@heroui/react';
import { Badge } from './controls';
import report from './cost-report.json';

function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  if (amount < 0.001) return `$${amount.toFixed(6)}`;
  if (amount < 1) return `$${amount.toFixed(4)}`;
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatAmount(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function SloSection({ slos }: { readonly slos: typeof report.slos }) {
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

function WaterfallSection({
  waterfall,
}: {
  readonly waterfall: typeof report.waterfall;
}) {
  return (
    <Card>
      <Card.Header>
        <Card.Title>
          Cost attribution waterfall (
          {waterfall.resourceReductionSharePct.toFixed(2)}% resource cuts vs{' '}
          {waterfall.pricingCorrectionSharePct.toFixed(2)}% pricing correction)
        </Card.Title>
      </Card.Header>
      <Card.Content>
        <section className="table">
          {waterfall.steps.map((step) => (
            <article key={step.id}>
              <Badge
                value={
                  step.category === 'resource-reduction' ? 'verified' : 'stale'
                }
              />
              <strong>{step.label}</strong>
              <span>
                {formatUsd(step.beforeUsdPerMau)} &rarr;{' '}
                {formatUsd(step.afterUsdPerMau)} (
                {step.shareOfTotalSavingsPct.toFixed(2)}% of total savings)
              </span>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

function FloorSection({ floor }: { readonly floor: typeof report.floor }) {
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
                Floor: {formatUsd(row.floorUsd)} · Current:{' '}
                {formatUsd(row.currentUsd)}
              </span>
              <p>{row.limitingFactor}</p>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

function ProjectionSection({
  ranges,
}: {
  readonly ranges: typeof report.ranges;
}) {
  return (
    <Card>
      <Card.Header>
        <Card.Title>Projected monthly cost (1k &rarr; 10M people)</Card.Title>
      </Card.Header>
      <Card.Content>
        <p>
          Estimates. Eight in ten draws of the assumptions fall in the likely
          range.
        </p>
        <section className="table">
          {ranges.map((range) => (
            <article key={range.mau}>
              <strong>
                {range.mau.toLocaleString('en-US')} people:{' '}
                {formatUsd(range.middleUsd)}
              </strong>
              <span>
                Likely {formatUsd(range.likelyLowUsd)} to{' '}
                {formatUsd(range.likelyHighUsd)} · Every guess at its best{' '}
                {formatUsd(range.bestUsd)}, at its worst{' '}
                {formatUsd(range.worstUsd)}
                {range.databaseFits
                  ? null
                  : ' · Too low: needs a larger database than any plan priced here'}
              </span>
              <p>
                {range.lines
                  .map((line) => `${line.name} ${formatUsd(line.usd)}`)
                  .join(' · ')}
              </p>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

function AssumptionSection() {
  const measured = report.assumptions.filter(
    (row) => row.basis === 'measured'
  ).length;
  return (
    <Card>
      <Card.Header>
        <Card.Title>
          What the projection rests on ({measured} of{' '}
          {report.assumptions.length} measured in production)
        </Card.Title>
      </Card.Header>
      <Card.Content>
        <p>
          Ordered by how far each one alone moves the likeliest bill for{' '}
          {report.plannedPeople.toLocaleString('en-US')} people.
        </p>
        <section className="table">
          {report.assumptions.map((row) => (
            <article key={row.id}>
              <Badge value={row.basis === 'assumed' ? 'stale' : 'verified'} />
              <strong>
                {row.label}: {formatAmount(row.expected)}
              </strong>
              <span>
                {row.basis} · {formatAmount(row.low)} to{' '}
                {formatAmount(row.high)} · bill {formatUsd(row.lowUsd)} to{' '}
                {formatUsd(row.highUsd)}
              </span>
              <p>{row.source}</p>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

export function CostReport() {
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
          Variable cost of play per person:{' '}
          {formatUsd(report.waterfall.baselineUsdPerMau)} &rarr;{' '}
          {formatUsd(report.waterfall.finalUsdPerMau)}
        </span>
      </div>
      <ProjectionSection ranges={report.ranges} />
      <AssumptionSection />
      <SloSection slos={report.slos} />
      <WaterfallSection waterfall={report.waterfall} />
      <FloorSection floor={report.floor} />
    </>
  );
}
