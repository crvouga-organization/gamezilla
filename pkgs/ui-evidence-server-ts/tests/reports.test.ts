import { expect, test } from 'bun:test';
import { renderFaultEvidence } from '../src/faults';
import { renderPackageGraph } from '../src/graph';
import { renderProofBundleHtml } from '../src/proof';

test('reports encode evidence labels, paths and collection status', () => {
  const proof = renderProofBundleHtml({
    specs: {
      baseRef: '<main>',
      counts: { feature: 0, dmn: 0, openSlo: 0 },
      changed: ['<script>'],
      report: null,
    },
    formal: [],
    guardrails: null,
    visual: {
      screenshots: ['.cache/evidence/empty screen.png'],
      videos: [],
      accessibility: [],
      missing: [],
    },
    architecture: { graphs: [], unused: null, infraMap: null },
  });
  expect(proof).toContain('&lt;script&gt;');
  expect(proof).toContain('empty%20screen.png');
  expect(proof).toContain('Conformance report unavailable.');
  expect(proof).not.toContain('<main><main>');
  const chart = renderFaultEvidence([
    { profile: '<bad&seed>', runs: 3, moves: 5, failingSeeds: [3] },
  ]);
  expect(chart).toContain('&lt;bad&amp;seed&gt;');
  expect(chart).toContain('2/3 runs pass');
});

test('dependency maps identify reachable packages and count the omitted ones', () => {
  const { html, omitted } = renderPackageGraph(
    new Map([
      ['@apps/client', ['@libs/model']],
      ['@libs/model', []],
      ['@pkgs/outside', []],
    ])
  );
  expect(omitted).toBe(1);
  expect(html).toContain('@apps/client');
  expect(html).toContain('@libs/model');
  expect(html).not.toContain('@pkgs/outside');
});
