import { beforeAll, describe, expect, test } from 'bun:test';
import { closureProblems } from '@platform/conformance-shared/closure';
import { EVIDENCE_MAP } from '../conformance/evidence-map';
import { requiredEvidence } from '../conformance/required-evidence';
import {
  type ConformanceWorld,
  readConformanceWorld,
} from '../conformance/world';

describe('conformance evidence', () => {
  let evidence: ConformanceWorld;
  beforeAll(() => {
    evidence = readConformanceWorld();
  });

  test('semantic decisions remain bound without inventing an access capability', () => {
    // regression: conformance-semantic-decision-capability
    const { world, specs } = evidence;
    if (world === null) throw new Error('conformance manifest did not parse');
    expect(
      world.decisions.some(
        (decision) => decision.id === 'assistant-observation'
      )
    ).toBe(false);
    expect(
      specs.find(
        (spec) =>
          spec.path === 'product/games/chess/specs/assistant-observation.dmn'
      )
    ).toMatchObject({
      kind: 'decisions',
      bound: true,
      harness: true,
    });
  });

  test('every declared environment and public contract has evidence mappings', () => {
    // regression: conformance-evidence-map-missing-promises
    const { manifest } = evidence;
    if (manifest === null)
      throw new Error('conformance manifest did not parse');
    expect(Object.keys(EVIDENCE_MAP.environments).sort()).toEqual(
      manifest.environments.map((environment) => environment.id).sort()
    );
    expect(Object.keys(EVIDENCE_MAP['public contracts']).sort()).toEqual(
      manifest.product['public contracts'].map((contract) => contract.id).sort()
    );
  });

  test('appearance decisions require evidence from each observable layer', async () => {
    for (const [context, id, serverOutputs] of [
      ['profile', 'profile-appearance', ['answer', 'reason']],
      ['spaces', 'space-theme', ['answer']],
    ] as const) {
      const source = await Bun.file(
        `${import.meta.dir}/../../../${context}/specs/${id}.dmn`
      ).text();
      const required = requiredEvidence(
        { kind: 'decisions', live: false },
        source,
        []
      );
      const outputs = (observer: string) =>
        required.find((item) => item.id === `agree:${id}:${observer}`)?.outputs;
      expect(outputs('application decision')).toEqual(['answer', 'reason']);
      expect(outputs('client gating')).toEqual(['answer', 'reason']);
      expect(outputs('server enforcement')).toEqual(serverOutputs);
    }
  });

  test('Pong retains gated specification coverage', () => {
    // regression: pong-missing-release-conformance
    const { world, specs, problems } = evidence;
    if (world === null) throw new Error('conformance manifest did not parse');
    expect(problems).toEqual([]);
    expect(closureProblems(world)).toEqual([]);
    expect(world.specDirectories).toContain('pong');
    expect(
      specs.find(
        (spec) =>
          spec.path === 'product/games/pong/specs/pong-local-play.feature'
      )
    ).toMatchObject({ kind: 'behavior', bound: true, harness: true });
  });
});
