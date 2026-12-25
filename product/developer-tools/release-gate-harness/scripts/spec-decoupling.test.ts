import { describe, expect, test } from 'bun:test';
import { decouplingProblems } from './spec-decoupling';

function problems(path: string, text: string): readonly string[] {
  return decouplingProblems([{ path, text }]);
}

describe('decouplingProblems (D1)', () => {
  test('composition provenance allows only specification domains', () => {
    expect(
      problems(
        'specs/system/whole-system.qnt',
        '// Sources: product/friends/specs, product/profile/specs'
      )
    ).toEqual([]);
    expect(
      problems(
        'specs/system/whole-system.qnt',
        '// Sources: product/friends/specs, apps/stack'
      )
    ).toHaveLength(2);
  });
  test('product words, traceability tags, usernames and Quint imports are clean', () => {
    expect(
      problems(
        'product/friends/specs/friend-remove.feature',
        [
          '@domain:friends',
          'Feature: Removing a friend',
          '  @regression:friend-request-offline-queued',
          '  Scenario: Alice removes Bob',
          "    Given Alice's username is @alice_guest",
          '    When Alice removes Bob, e.g. from 3.7.5.1 of the rules',
          '    Then Bob is no longer on the friends list',
        ].join('\n')
      )
    ).toEqual([]);
    expect(
      problems(
        'product/friends/specs/friendship.qnt',
        'import events.* from "./events"\nimport spaces.* from "../spaces/events"'
      )
    ).toEqual([]);
  });

  test('a host or runner tag is reported, on the feature or a scenario', () => {
    const errors = problems(
      'product/billing/specs/payments.feature',
      '@domain:billing @production\nFeature: Payments\n  @oauth-relay\n  Scenario: x'
    ).join('\n');
    expect(errors).toContain('payments.feature:1: D1 tag @production');
    expect(errors).toContain('payments.feature:3: D1 tag @oauth-relay');
    expect(errors).not.toContain('@domain:billing');
  });
});

describe('decouplingProblems (D1): tags', () => {
  test('@synthetic is an exact tag', () => {
    expect(
      problems(
        'product/billing/specs/payments.feature',
        '@domain:billing @synthetic\nFeature: Payments\n  Scenario: x'
      )
    ).toEqual([]);
    const errors = problems(
      'product/billing/specs/payments.feature',
      '@domain:billing @synthetic-production\nFeature: Payments\n  Scenario: x'
    ).join('\n');
    expect(errors).toContain('D1 tag @synthetic-production');
    expect(errors).not.toContain('D1 tag @synthetic ');
  });

  test('tags are only read from tag lines, and not in Quint or glossaries', () => {
    expect(
      problems('specs/a/b.qnt', '  /// @browser is not a Quint tag')
    ).toEqual([]);
  });

  test('a file path in a Quint comment is reported once', () => {
    const errors = problems(
      'platform/sync-engine/specs/note-replication.qnt',
      '// sees after a quiet moment. The binding is\n// `platform/sync-engine/sync-engine-harness/tests/quint/note-replication.binding.ts`.'
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(
      'note-replication.qnt:2: D1 names a repo directory'
    );
  });
});

describe('decouplingProblems (D1): paths', () => {
  test('workspace packages, doc paths and source file names are reported', () => {
    const errors = problems(
      'platform/room/specs/ubiquitous-language.yml',
      [
        '# bound in @platform/room-harness',
        '# see specs/README.md',
        '# the kernel is ubiquitous-language.yml',
        '# written in room.steps.ts',
      ].join('\n')
    ).join('\n');
    expect(errors).toContain(
      ':1: D1 names a workspace package "@platform/room-harness"'
    );
    expect(errors).toContain(':2: D1 names a repo directory "specs/README.md"');
    expect(errors).toContain(
      ':3: D1 names a source file "ubiquitous-language.yml"'
    );
    expect(errors).toContain(':4: D1 names a source file "room.steps.ts"');
  });
});

describe('decouplingProblems (D1): kinds and product map', () => {
  test('every spec kind and the manifest are held to D1', () => {
    for (const path of [
      'product/billing/specs/access.dmn',
      'product/spaces/specs/spaces.als',
      'product/app-shell/specs/availability.openslo.yaml',
      'product/developer-tools/specs/conformance.yaml',
    ]) {
      expect(
        problems(path, '# bound in product/billing/billing-harness/tests/dmn')
      ).toHaveLength(1);
    }
    expect(
      problems(
        'product/billing/specs/refunds.qnt',
        '// see access.dmn and spaces.als'
      )
    ).toHaveLength(2);
    expect(
      problems('specs/README.md', 'bound in @product/billing-harness')
    ).toHaveLength(1);
  });

  test('product-map traceability may point to its owning specs', () => {
    expect(
      problems(
        'product/developer-tools/specs/product.machine.json',
        [
          '{',
          '  "meta": {',
          '    "source": [',
          '      "product/games/chess/specs/puzzles.feature",',
          '      "docs/statecharts/SPEC_CONFLICTS.md"',
          '    ],',
          '    "description": "A person explores puzzles"',
          '  }',
          '}',
        ].join('\n')
      )
    ).toEqual([]);
    expect(
      problems(
        'product/developer-tools/specs/product.machine.json',
        '{\n  "source": ["product/games/chess/specs/puzzles.feature"]\n}'
      )
    ).toEqual([]);
    expect(
      problems(
        'product/journeys/specs/journeys.yaml',
        'gherkin:\n- product/games/chess/specs/puzzles.feature\ndescription: A person explores puzzles'
      )
    ).toEqual([]);
    expect(
      problems(
        'product/developer-tools/specs/product.machine.json',
        '{ "description": "implemented in product/play/chess/src/puzzles.ts" }'
      )
    ).toHaveLength(1);
  });
});
