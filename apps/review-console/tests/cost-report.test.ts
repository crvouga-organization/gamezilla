import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import report from '../src/cost-report.json';
import { MatchTarget } from '../src/match-target';

const namedEntities: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  quot: '"',
};

function decodeEntity(body: string): string | undefined {
  if (body.startsWith('#x') || body.startsWith('#X')) {
    const code = Number.parseInt(body.slice(2), 16);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : undefined;
  }
  if (body.startsWith('#')) {
    const code = Number.parseInt(body.slice(1), 10);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : undefined;
  }
  return namedEntities[body];
}

function tagStep(
  quote: string | undefined,
  char: string
): { quote: string | undefined; closed: boolean } {
  if (quote !== undefined)
    return { quote: char === quote ? undefined : quote, closed: false };
  if (char === '"' || char === "'") return { quote: char, closed: false };
  if (char === '>') return { quote: undefined, closed: true };
  return { quote: undefined, closed: false };
}

function stripTags(markup: string): string {
  const text: string[] = [];
  let inTag = false;
  let quote: string | undefined;
  for (let index = 0; index < markup.length; index++) {
    const char = markup.charAt(index);
    if (inTag) {
      const step = tagStep(quote, char);
      quote = step.quote;
      inTag = !step.closed;
      continue;
    }
    if (char === '<') {
      inTag = true;
      continue;
    }
    text.push(char);
  }
  return text.join('');
}

function decodeEntities(text: string): string {
  const decoded: string[] = [];
  let entity: string | undefined;
  for (let index = 0; index < text.length; index++) {
    const char = text.charAt(index);
    if (entity === undefined && char === '&') {
      entity = '';
      continue;
    }
    if (entity !== undefined) {
      if (char === ';') {
        decoded.push(decodeEntity(entity) ?? `&${entity};`);
        entity = undefined;
      } else if (entity.length >= 10) {
        decoded.push(`&${entity}`);
        entity = undefined;
        decoded.push(char);
      } else {
        entity += char;
      }
      continue;
    }
    decoded.push(char);
  }
  if (entity !== undefined) decoded.push(`&${entity}`);
  return decoded.join('');
}

function textContent(markup: string): string {
  return decodeEntities(stripTags(markup));
}

test('the match target compares the full player population at public rates', () => {
  const forecast = report.ranges.find((row) => row.mau === 4_000_000);
  if (!forecast || forecast.matchCost.matches !== 100_000_000)
    throw new Error('Expected the full benchmark workload');
  const text = textContent(renderToStaticMarkup(createElement(MatchTarget)));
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

test('textContent drops tags and decodes entities without reassembling markup', () => {
  if (textContent('<p title="a > b">hi</p>') !== 'hi')
    throw new Error('A > inside a quoted attribute must not leak into text');
  if (
    textContent('<scr<script>ipt>alert(1)</scr</script>ipt>') !==
    'ipt>alert(1)ipt>'
  )
    throw new Error('Nested tag-like input must not reassemble into markup');
  if (textContent('a &amp; b &lt;x&gt; &#39; &#x27;') !== "a & b <x> ' '")
    throw new Error('Entities must decode to their characters');
  if (textContent('<p>unterminated <') !== 'unterminated ')
    throw new Error('An unterminated tag must drop the rest as markup');
});
