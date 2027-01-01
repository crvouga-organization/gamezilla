import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import report from '../src/cost-report.json';
import { MatchTarget } from '../src/match-target';

test('the match target compares the full player population at public rates', () => {
  const forecast = report.ranges.find((row) => row.mau === 4_000_000);
  if (!forecast || forecast.matchCost.matches !== 100_000_000)
    throw new Error('Expected the full benchmark workload');
  const text = renderToStaticMarkup(createElement(MatchTarget)).replaceAll(
    /<[^>]+>/g,
    ''
  );
  const publicRate = forecast.matchCost.publicUsd / 100;
  for (const phrase of [
    '4,000,000 monthly players',
    '100,000,000 matches',
    `$${publicRate.toFixed(2)} projected`,
    '$5.60 target',
    '$560.00 budget',
  ]) {
    if (!text.includes(phrase)) throw new Error(`Missing ${phrase}`);
  }
});
