import report from './cost-report.json';

export function formatUsd(amount: number): string {
  if (amount === 0) return '$0.00';
  if (amount < 0.001) return `$${amount.toFixed(6)}`;
  if (amount < 1) return `$${amount.toFixed(4)}`;
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatAmount(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function MatchTarget() {
  const range = report.ranges.find(({ mau }) => mau === 4_000_000);
  if (!range) throw new Error('Missing four-million-player forecast');
  const { matchCost: cost } = range;
  const budget = cost.targetUsd * (cost.matches / 1_000_000);
  const gap = Math.round((cost.publicUsd - budget) * 100) / 100;
  const comparison =
    gap === 0
      ? 'equal to'
      : `${formatUsd(Math.abs(gap))} ${gap > 0 ? 'over' : 'under'}`;
  return (
    <>
      <p>
        <strong>{formatUsd(cost.expectedUsdPerMillion)}</strong> projected
        against a {formatUsd(cost.targetUsd)} target. The middle 80% of
        simulations range from {formatUsd(cost.likelyLowUsdPerMillion)} to{' '}
        {formatUsd(cost.likelyHighUsdPerMillion)} per million.
      </p>
      <p>
        At {formatAmount(range.mau)} monthly players and{' '}
        {formatAmount(cost.matches)} matches, the estimate is{' '}
        {formatUsd(cost.publicUsd)} per month, {comparison} the{' '}
        {formatUsd(budget)} budget.
      </p>
      <p>
        This comparison uses public usage rates without free allowances or guest
        traffic. The monthly bills below include plans and allowances.
      </p>
    </>
  );
}
