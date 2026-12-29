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

function LimitSection({ limits }: { readonly limits: typeof report.limits }) {
  const passing = limits.filter((limit) => limit.passed).length;
  return (
    <Card>
      <Card.Header>
        <Card.Title>
          Cost limits ({passing}/{limits.length} kept)
        </Card.Title>
      </Card.Header>
      <Card.Content>
        <section className="table">
          {limits.map((limit) => (
            <article key={limit.id}>
              <Badge value={limit.passed ? 'verified' : 'failed'} />
              <strong>{limit.name}</strong>
              <span>
                {formatUsd(limit.actual)} of at most {formatUsd(limit.limit)} ·{' '}
                {limit.unit}
              </span>
            </article>
          ))}
        </section>
      </Card.Content>
    </Card>
  );
}

function ActionSection({
  actions,
}: {
  readonly actions: typeof report.actions;
}) {
  return (
    <Card>
      <Card.Header>
        <Card.Title>What a million of each action costs</Card.Title>
      </Card.Header>
      <Card.Content>
        <p>
          Measured in the test world, before and after the local-first work of
          December 2026, with a year of storage and nothing included for free.
        </p>
        <section className="table">
          {actions.map((action) => (
            <article key={action.id}>
              <strong>{action.name}</strong>
              <span>
                {formatUsd(action.beforeUsd)} &rarr; {formatUsd(action.nowUsd)}
              </span>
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
        <Card.Title>Projected monthly cost</Card.Title>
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
                {formatUsd(range.plannedUsd)}
              </strong>
              <span>
                Likely {formatUsd(range.likelyLowUsd)} to{' '}
                {formatUsd(range.likelyHighUsd)} · Every guess at its best{' '}
                {formatUsd(range.bestUsd)}, at its worst{' '}
                {formatUsd(range.worstUsd)}
                {' · '}Three database machines instead of one{' '}
                {formatUsd(range.threeNodesExtraUsd)} more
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
          <h1>Cost and its limits</h1>
        </div>
      </div>
      <ProjectionSection ranges={report.ranges} />
      <AssumptionSection />
      <LimitSection limits={report.limits} />
      <ActionSection actions={report.actions} />
    </>
  );
}
