import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';

import {
  isSpecFile,
  mergeStagedViolations,
  ownershipViolations,
  stagedViolations,
} from './verify-spec-ownership';

describe('spec ownership', () => {
  // regression: spec-ownership-package-audit-docs
  test('spec authors may keep Markdown audit evidence in the owning package docs', () => {
    const commit = {
      sha: 'e0d7afbda3',
      subject: 'spec(games): allow puzzles without opponents',
      files: [
        'product/play/specs/puzzle-attempt.qnt',
        'product/play/specs/puzzle-opponent.feature',
        'product/play/specs/puzzle-refusals.feature',
        'product/play/specs/puzzle-review.feature',
        'product/play/specs/puzzle-sound.feature',
        'product/play/specs/puzzle-sound.qnt',
        'product/play/specs/solve-flow.feature',
        'product/play/specs/solve-move-rules.feature',
        'product/play/specs/solve-show-solution.feature',
        'product/play/specs/ubiquitous-language.yml',
        'product/game-catalog/game-plugins-shared/docs/PUZZLE_LAYOUT_SPEC_AUDIT.md',
      ],
    };
    expect(ownershipViolations([commit])).toEqual([]);
    expect(stagedViolations(commit.files)).toEqual([]);
    for (const file of [
      'platform/turn-game/turn-game-shared/docs/CONTRACT_AUDIT.md',
      'apps/client/docs/BUILD_AUDIT.md',
    ])
      expect(stagedViolations([...commit.files, file])).toEqual([]);
    for (const file of [
      'product/game-catalog/game-plugins-shared/src/docs/CONTRACT_AUDIT.md',
      'product/game-catalog/game-plugins-shared/docs/runtime.ts',
      'product/game-catalog/game-plugins-shared/docs/CONTRACT_AUDIT.md.ts',
    ])
      expect(stagedViolations([...commit.files, file])).toHaveLength(1);
  });
});

describe('spec ownership: historical and combined specs', () => {
  test('historical spec commits may include generated step catalogs', () => {
    // regression: spec-ownership-generated-step-catalogs
    const commit = {
      sha: 'fc45ac91e07b3ce9c146d0390efc71099057da7b',
      subject: 'spec: define multiplayer matchmaking',
      files: [
        'specs/README.md',
        'docs/STEPS_CATALOG.md',
        'apps/stack/STEPS_CATALOG.md',
        'product/games/chess/chess-root-harness/STEPS_CATALOG.md',
        'product/app-shell/app-shell-harness/STEPS_CATALOG.md',
        'platform/matchmaking/matchmaking-harness/STEPS_CATALOG.md',
      ],
    };
    expect(ownershipViolations([commit])).toEqual([]);
    expect(stagedViolations(commit.files)).toEqual([]);
    for (const file of [
      'product/games/chess/chess-root-harness/README.md',
      'product/games/chess/chess-root-harness/STEPS_CATALOG.md.ts',
      'product/games/chess/chess-root-harness/src/index.ts',
    ]) {
      expect(
        ownershipViolations([{ ...commit, files: [...commit.files, file] }])
      ).toHaveLength(1);
      expect(stagedViolations([...commit.files, file])).toHaveLength(1);
    }
  });

  test('automatically combined parent specs retain their original ownership', () => {
    // regression: spec-ownership-resolved-merge
    const staged = [
      'specs/README.md',
      'product/games/chess/specs/ubiquitous-language.yml',
      'product/developer-tools/specs/conformance.yaml',
      'product/games/chess/chess-root-harness/package.json',
    ];
    expect(mergeStagedViolations(staged, staged, [])).toEqual([]);
    assertProperty(
      'authored spec resolutions remain refused beside code',
      fc.property(fc.constantFrom(...staged.slice(0, 3)), (spec) => {
        expect(mergeStagedViolations(staged, staged, [spec])).toHaveLength(1);
      })
    );
  });
});

describe('spec ownership: merges', () => {
  test('merging committed specs does not count them as newly authored changes', () => {
    // regression: spec-ownership-resolved-merge
    expect(
      mergeStagedViolations(
        [
          'product/profile/specs/account-deletion.feature',
          'platform/build/workspace-cli-harness/scripts/verify-profile.ts',
        ],
        ['platform/build/workspace-cli-harness/scripts/verify-profile.ts']
      )
    ).toEqual([]);
  });

  test('merge resolutions still reject newly changed specs mixed with code', () => {
    assertProperty(
      'merge resolutions preserve spec ownership',
      fc.property(
        fc.constantFrom(
          'specs/README.md',
          'product/profile/specs/account-deletion.feature'
        ),
        fc.constantFrom(
          'platform/build/workspace-cli-harness/scripts/verify-profile.ts',
          'platform/spec-languages/quint-server/src/verify.ts'
        ),
        (spec, implementation) => {
          expect(
            mergeStagedViolations(
              [spec, implementation],
              [spec, implementation]
            )
          ).toHaveLength(1);
          expect(mergeStagedViolations([spec], [spec])).toEqual([]);
        }
      )
    );
  });

  // regression: trunk-sync-incoming-spec-ownership
});

describe('spec ownership: trunk sync and conflict resolution', () => {
  test('trunk sync accepts unchanged incoming specs but rejects mixed spec resolutions', () => {
    const staged = [
      'specs/README.md',
      'product/spaces/specs/space-start.feature',
      'product/developer-tools/release-gate-harness/goal/known-bugs/bug-1.json',
    ];
    expect(
      mergeStagedViolations(staged, [
        'product/developer-tools/release-gate-harness/goal/known-bugs/bug-1.json',
      ])
    ).toEqual([]);
    expect(
      mergeStagedViolations(staged, [
        'product/spaces/specs/space-start.feature',
        'product/developer-tools/release-gate-harness/goal/known-bugs/bug-1.json',
      ])
    ).toHaveLength(1);
    expect(mergeStagedViolations(staged, ['specs/README.md'])).toEqual([]);
  });

  test('merging never hides spec edits introduced by conflict resolution', () => {
    assertProperty(
      'resolved spec edits retain the ownership guard',
      fc.property(
        fc.constantFrom(
          'specs/README.md',
          'product/spaces/specs/space-start.feature'
        ),
        (spec) => {
          expect(
            mergeStagedViolations(
              [
                spec,
                'product/developer-tools/release-gate-harness/goal/known-bugs/bug-1.json',
              ],
              [
                spec,
                'product/developer-tools/release-gate-harness/goal/known-bugs/bug-1.json',
              ]
            )
          ).toHaveLength(1);
        }
      )
    );
  });
});

describe('spec ownership: rulebook and labels', () => {
  test('rulebook changes require spec subjects even when labeled documentation', () => {
    // regression: spec-rulebook-commit-subject
    expect(
      ownershipViolations([
        {
          sha: '5b99004138',
          subject: 'docs(specs): define canonical spec locations',
          files: ['specs/README.md'],
        },
      ])
    ).toHaveLength(1);
  });

  // regression: conventional-spec-commit-rejected
  test('recognizes the Conventional Commit used for database safety contracts', () => {
    expect(
      ownershipViolations([
        {
          sha: '3ad37c5344',
          subject: 'docs(specs): add database safety contracts',
          files: ['specs/db-schema/server-reconciliation.feature'],
        },
      ])
    ).toEqual([]);
  });
});

describe('spec ownership: spec commit forms', () => {
  test('both spec commit forms require specs and forbid implementation files', () => {
    assertProperty(
      'spec commit ownership remains isolated',
      fc.property(
        fc.constantFrom('spec:', 'spec(db):', 'docs(specs):', 'docs(specs)!:'),
        fc.constantFrom(
          'product/play/db/src/index.ts',
          'platform/db/db-schema/package.json'
        ),
        (prefix, implementation) => {
          const commit = {
            sha: '1234567890',
            subject: `${prefix} add safety contracts`,
          };
          expect(
            ownershipViolations([{ ...commit, files: [implementation] }])
          ).toHaveLength(1);
          expect(
            ownershipViolations([
              {
                ...commit,
                files: [
                  'specs/db-schema/server-reconciliation.feature',
                  implementation,
                ],
              },
            ])
          ).toHaveLength(1);
          expect(
            ownershipViolations([
              {
                ...commit,
                files: [
                  'specs/db-schema/server-reconciliation.feature',
                  'docs/SPEC_NOTES.md',
                ],
              },
            ])
          ).toEqual([]);
        }
      )
    );
  });
});

describe('spec ownership: docs commits', () => {
  test('ordinary docs commits cannot change specs', () => {
    for (const subject of [
      'docs: add contracts',
      'docs(db): add contracts',
      'docs(specs-extra): add contracts',
    ]) {
      expect(
        ownershipViolations([
          {
            sha: '1234567890',
            subject,
            files: ['specs/db-schema/server-reconciliation.feature'],
          },
        ])
      ).toHaveLength(1);
    }
  });

  test('recognizes every Gherkin file, wherever it is, and every file under specs/', () => {
    expect(isSpecFile('product/friends/specs/friend-remove.feature')).toBe(
      true
    );
    expect(
      isSpecFile('product/friends/friends-harness/features/remove.feature')
    ).toBe(true);
    expect(isSpecFile('product/spaces/specs/space-hosting.qnt')).toBe(true);
    expect(
      isSpecFile('platform/spec-languages/quint-server/tests/fixtures/door.qnt')
    ).toBe(false);
    expect(isSpecFile('specs/README.md')).toBe(true);
    expect(isSpecFile('product/developer-tools/specs/conformance.yaml')).toBe(
      true
    );
    expect(isSpecFile('product/billing/specs/access.dmn')).toBe(true);
    expect(isSpecFile('product/spaces/specs/spaces.als')).toBe(true);
    expect(
      isSpecFile('product/app-shell/specs/availability.openslo.yaml')
    ).toBe(true);
    expect(
      isSpecFile('platform/spec-languages/dmn-server/tests/fixtures/access.dmn')
    ).toBe(false);
    expect(
      isSpecFile('product/billing/billing-harness/tests/dmn/access.binding.ts')
    ).toBe(false);
    expect(
      isSpecFile('product/shared-kernel/specs/ubiquitous-language.yml')
    ).toBe(true);
    expect(isSpecFile('product/billing/specs/ubiquitous-language.yml')).toBe(
      true
    );
    expect(isSpecFile('product/billing/specs/glossary.yaml')).toBe(true);
    expect(isSpecFile('product/billing/specs/events.qnt')).toBe(true);
    expect(
      isSpecFile('product/billing/billing-harness/ubiquitous-language.yml')
    ).toBe(false);
  });
});

describe('spec ownership: feature-only commits', () => {
  test('requires feature-only spec commits', () => {
    expect(
      ownershipViolations([
        {
          files: ['product/friends/specs/friend-remove.feature'],
          sha: '1234567890abcdef',
          subject: 'feat: remove friends',
        },
      ])
    ).toHaveLength(1);
    expect(
      ownershipViolations([
        {
          files: [
            'product/friends/specs/friend-remove.feature',
            'specs/README.md',
          ],
          sha: '1234567890abcdef',
          subject: 'spec(friends): remove friends',
        },
      ])
    ).toEqual([]);
  });

  test('rejects a staged mixture of feature and implementation files', () => {
    expect(
      stagedViolations([
        'product/friends/specs/friend-remove.feature',
        'product/friends/friends-harness/src/friends.steps.ts',
      ])
    ).toHaveLength(1);
    expect(
      stagedViolations(['product/friends/specs/friend-remove.feature'])
    ).toEqual([]);
    expect(
      stagedViolations([
        'product/developer-tools/specs/conformance.yaml',
        'product/billing/billing-harness/tests/dmn/access.binding.ts',
      ])
    ).toHaveLength(1);
    expect(
      stagedViolations([
        'specs/README.md',
        'product/billing/specs/access.dmn',
        'specs/README.md',
      ])
    ).toEqual([]);
  });
});
