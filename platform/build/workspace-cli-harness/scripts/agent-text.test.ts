import { expect, test } from 'bun:test';
import {
  ALLOWED_MARKDOWN_BYTES,
  agentTextErrors,
  byteBudgetErrors,
  danglingDocReferenceErrors,
  forbiddenPath,
  inlineInstructionErrors,
  skillsLockErrors,
} from './agent-text';

const FORBIDDEN_SAMPLE_PATHS = [
  'CONTRIBUTING.md',
  'SECURITY.md',
  'THIRD_PARTY_NOTICES.md',
  'product/play/README.md',
  'platform/std/README.md',
  'product/games/race/track-shared/docs/a.json',
  'platform/std/time-shared/docs/a.json',
  'product/play/a/AGENTS.md',
  'AGENTS',
  'CLAUDE',
  'GEMINI',
  'COPILOT',
  '.windsurf/rules/AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
  '.agents/skills/poteto-mode/SKILL.md',
  '.agents/anything.json',
  '.claude/skills/graphify',
  '.claude/settings.json',
  '.agents/commands/git-sync.md',
  '.codex/skills/x/SKILL.md',
  '.codex/prompts/review.md',
  '.serena/memories/a.yml',
  '.github/prompts/git-sync.prompt.md',
  '.github/instructions/a.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.cursor/rules/style.mdc',
  '.cursorrules',
  '.windsurfrules',
  '.clinerules',
  '.clinerules/AGENTS.md',
  'skills-lock.json',
  'specs/README.md',
  'docs/POWER_OF_10.md',
  'docs/SELF_SERVICE_READINESS.md',
  'docs/NEW_GUIDE.md',
  'docs/notes.txt',
  'docs/competitive-intelligence/notes.md',
  'docs/competitive-intelligence/images/ours.png',
  'docs/ui-inspo/board.png',
  'docs/social-review/round-seventeen/tile.png',
  'product/game-catalog/game-plugins-shared/docs/ADDING_A_GAME.md',
  'product/game-catalog/game-plugins-shared/docs/screenshot.png',
  'platform/observability/observability-shared/configs/production-error-alert.txt',
  'platform/ui/ui-client/README.md',
  'product/developer-tools/storybook-harness/storybook/introduction.mdx',
  'platform/db/a/NOTES.txt',
  'platform/db/a/DESIGN.rst',
  'platform/db/a/SPEC.adoc',
] as const;

const ALLOWED_SAMPLE_PATHS = [
  'AGENTS.md',
  'docs/AGENT.md',
  'docs/ROOT_CLEANUP_PLAN.md',
  '.agents/skills/workspace-change/SKILL.md',
  '.agents/skills/workspace-review/SKILL.md',
  'README.md',
  'docs/CONTRIBUTING.md',
  'docs/SECURITY.md',
  'docs/THIRD_PARTY_NOTICES.md',
  'LICENSE',
  '.codex/config.toml',
  '.serena/project.yml',
  '.gemini/settings.json',
  'opencode.json',
  'product/games/sokoban/sokoban-shared/src/catalog/boxoban-levels-license.txt',
  'platform/ui/ui-client/src/social-sign-in-button/license.txt',
  'platform/sync-engine/sync-engine-harness/api-reports/shared.txt',
  'docs/competitive-intelligence/INDEX.md',
  'docs/competitive-intelligence/rivals/CHESS_COM.md',
  'docs/competitive-intelligence/images/ours-0123456789abcdef.webp',
  'docs/competitive-intelligence/images/chess-com-0123456789abcdef.mp4',
  'platform/db/a/src/index.ts',
  'product/app-shell/specs/open.feature',
] as const;

test('unstructured text, docs, skills and instruction files are forbidden by default', () => {
  for (const path of FORBIDDEN_SAMPLE_PATHS)
    expect(forbiddenPath(path), path).toBe(true);
  for (const path of ALLOWED_SAMPLE_PATHS)
    expect(forbiddenPath(path), path).toBe(false);
});

test('project documents retain their byte budgets', () => {
  expect(ALLOWED_MARKDOWN_BYTES['docs/CONTRIBUTING.md']).toBe(1536);
  expect(ALLOWED_MARKDOWN_BYTES['docs/SECURITY.md']).toBe(2048);
  expect(ALLOWED_MARKDOWN_BYTES['docs/THIRD_PARTY_NOTICES.md']).toBe(4096);
  expect(ALLOWED_MARKDOWN_BYTES['README.md']).toBe(512);
  expect(
    byteBudgetErrors(
      new Map([['README.md', ALLOWED_MARKDOWN_BYTES['README.md'] ?? 0]])
    )
  ).toEqual([]);
  expect(byteBudgetErrors(new Map([['README.md', 513]]))).toEqual([
    'unstructured text exceeds budget: README.md is 513 bytes (max 512)',
  ]);
});

test('the skills lock stays empty and errors combine cleanly', () => {
  expect(skillsLockErrors('{"version":2,"skills":{}}')).toEqual([]);
  expect(skillsLockErrors('')).toEqual([]);
  expect(skillsLockErrors('{"version":2,"skills":{"ast-grep":{}}}')).toEqual([
    'skills-lock.json lists 1 skills',
  ]);
  expect(
    agentTextErrors(['platform/db/a/src/index.ts'], '{"skills":{}}')
  ).toEqual([]);
  expect(
    agentTextErrors(
      ['product/play/a/AGENTS.md', 'platform/db/a/README.md'],
      '{"skills":{}}'
    )
  ).toEqual([
    'unstructured text is forbidden: product/play/a/AGENTS.md',
    'unstructured text is forbidden: platform/db/a/README.md',
  ]);
});

test('inline harness config instruction fields are rejected', () => {
  expect(
    inlineInstructionErrors(
      new Map([
        ['.codex/config.toml', '[mcp_servers.serena]\ncommand = "mise"\n'],
        [
          '.serena/project.yml',
          'project_name: "product"\ninitial_prompt: ""\n',
        ],
        ['opencode.json', '{"mcp":{},"instructions":[]}'],
        ['.gemini/settings.json', '{"mcpServers":{}}'],
      ])
    )
  ).toEqual([]);

  expect(
    inlineInstructionErrors(
      new Map([
        [
          '.codex/config.toml',
          'developer_instructions = "always do X"\nmodel_instructions_file = "AGENTS.md"\nproject_doc_fallback_filenames = ["CUSTOM.md"]\n',
        ],
        ['.serena/project.yml', 'initial_prompt: "Read docs"\n'],
        ['opencode.json', '{"instructions":["AGENTS.md"]}'],
        [
          '.gemini/settings.json',
          '{"contextFileName":"GEMINI.md","context":{"fileName":"GEMINI.md"}}',
        ],
      ])
    )
  ).toEqual([
    'harness config .codex/config.toml must not set inline instruction field "developer_instructions"',
    'harness config .codex/config.toml must not set inline instruction field "model_instructions_file"',
    'harness config .codex/config.toml must not set inline instruction field "project_doc_fallback_filenames"',
    'harness config .serena/project.yml must not set inline instruction field "initial_prompt"',
    'harness config opencode.json must not set inline instruction field "instructions"',
    'harness config .gemini/settings.json must not set inline instruction field "contextFileName"',
    'harness config .gemini/settings.json must not set inline instruction field "context"',
  ]);

  expect(
    inlineInstructionErrors(new Map([['opencode.json', '{invalid']]))
  ).toHaveLength(1);
});

test('dangling references to removed docs are detected in non-test sources', () => {
  expect(
    danglingDocReferenceErrors([
      {
        path: 'product/play/a/src/a.ts',
        text: "const x = 'docs/STEPS_CATALOG.md';",
      },
      { path: 'product/play/a/src/b.ts', text: "const x = 'README.md';" },
      {
        path: 'product/play/a/tests/a.test.ts',
        text: "const x = 'docs/POLYGLOT.md';",
      },
      {
        path: 'product/developer-tools/release-gate-harness/goal/known-bugs/example.json',
        text: '{"note": "docs/CI_REQUIREMENTS.md"}',
      },
      {
        path: 'platform/build/workspace-cli-harness/scripts/spec-ownership.ts',
        text: "const x = 'specs/README.md';",
      },
      {
        path: 'product/developer-tools/specs/product.machine.json',
        text: '"specs/README.md"',
      },
    ])
  ).toEqual([]);

  expect(
    danglingDocReferenceErrors([
      {
        path: 'product/play/a/src/a.ts',
        text: [
          'docs/DETERMINISM.md',
          'platform/sync-engine/sync-engine-server/README.md',
          'product/play/foo/docs/BAR.md',
          'specs/README.md',
          'formal/README.md',
          'README.md#laptop',
          'CLAUDE.md',
          'See README.md.',
        ].join('\n'),
      },
    ])
  ).toEqual([
    'product/play/a/src/a.ts:1: dangling reference to removed doc "docs/DETERMINISM.md"',
    'product/play/a/src/a.ts:2: dangling reference to removed doc "platform/sync-engine/sync-engine-server/README.md"',
    'product/play/a/src/a.ts:3: dangling reference to removed doc "product/play/foo/docs/BAR.md"',
    'product/play/a/src/a.ts:4: dangling reference to removed doc "specs/README.md"',
    'product/play/a/src/a.ts:5: dangling reference to removed doc "formal/README.md"',
    'product/play/a/src/a.ts:6: dangling reference to removed doc "README.md#laptop"',
    'product/play/a/src/a.ts:7: dangling reference to removed doc "CLAUDE.md"',
    'product/play/a/src/a.ts:8: dangling reference to removed doc "See README.md"',
  ]);
});

test('the BDD publication has a finite file list and budgets', () => {
  expect(forbiddenPath('docs/audits/bdd/summary.md')).toBe(false);
  expect(forbiddenPath('docs/audits/player-parity.json')).toBe(false);
  expect(forbiddenPath('docs/audits/other.json')).toBe(true);
  expect(forbiddenPath('docs/audits/bdd/evidence/clauses.tsv')).toBe(false);
  for (const suffix of [
    'AGENTS.md',
    'draft.md',
    'evidence/private.tsv',
    'evidence/notes.md',
  ])
    expect(forbiddenPath('docs/audits/bdd/' + suffix)).toBe(true);
  expect(byteBudgetErrors(new Map([['docs/BDD.md', 12289]]))).toHaveLength(1);
  expect(
    danglingDocReferenceErrors([
      { path: 'product/play/a/src/a.ts', text: 'docs/BDD.md' },
    ])
  ).toEqual([]);
});
