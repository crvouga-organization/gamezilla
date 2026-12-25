import type { P10RuleId } from './p10-rules';

export type P10Exception = {
  readonly rule: P10RuleId;
  readonly path: string;
  readonly count: number;
  readonly reason: string;
};

const DOM_STUB =
  'a DOM test replaces one host method on the shared prototype for its duration and restores it; the DOM has no per-instance seam';

function exception(
  rule: P10RuleId,
  path: string,
  count: number,
  reason: string
): P10Exception {
  return { rule, path, count, reason };
}

export const P10_EXCEPTIONS: readonly P10Exception[] = [
  exception(
    'P10-8-PROTOTYPE-MUTATION',
    'platform/build/dev-owner-server/src/dev-owner-hook.cjs',
    1,
    'the owned-command gate wraps the one Node method that spawns a child process, so no spawned process escapes ownership'
  ),
  exception(
    'P10-1-DYNAMIC-CODE',
    'platform/build/dev-owner-server/tests/dev-owner-worker-fixture.cjs',
    1,
    'the fixture worker loads the hook under test from the path its parent passes in workerData'
  ),
  exception(
    'P10-7-ANY',
    'platform/sql/sql-client-postgres-shared/src/pg-types.ts',
    2,
    'mirrors the overloaded node-postgres query signatures, which the isomorphic package cannot import and no single signature expresses'
  ),
  exception(
    'P10-8-PROTOTYPE-MUTATION',
    'product/play/game-puzzle-client/tests/puzzle-move-strip-scroll.test.tsx',
    2,
    DOM_STUB
  ),
  exception(
    'P10-8-PROTOTYPE-MUTATION',
    'product/games/chess/chess-board-client/tests/promotion-reveal.test.tsx',
    2,
    DOM_STUB
  ),
  exception(
    'P10-8-PROTOTYPE-MUTATION',
    'product/play/game-ui-client/tests/chess-viewport-stage.test.tsx',
    2,
    DOM_STUB
  ),
  exception(
    'P10-8-PROTOTYPE-MUTATION',
    'product/play/game-ui-client/tests/game-board-stage-actions-fit.test.tsx',
    4,
    DOM_STUB
  ),
  exception(
    'P10-1-DYNAMIC-CODE',
    'platform/sync-engine/sync-engine-harness/src/scenario-dispose-hook.ts',
    1,
    'bun:test exists only under the test runner and a static import would break the browser harness bundle, so the dispose hook loads it when a kit registers'
  ),
  exception(
    'P10-8-PROTOTYPE-MUTATION',
    'product/games/light-cycles/light-cycles-harness/src/light-cycles-resource-probes.ts',
    1,
    'the resource probe counts live tick subscriptions by wrapping the one method that creates them'
  ),
];

export type LintSuppression = {
  readonly path: string;
  readonly rule: string;
  readonly reason: string;
};

const NATIVE_ROLE =
  'a native-feeling control that the design system renders as a non-interactive element with a keyboard handler attached to its host';

export const LINT_SUPPRESSIONS: readonly LintSuppression[] = [
  {
    path: 'product/play/game-board-ui-client/src/trail-arena-input.tsx',
    rule: 'jsx-a11y/no-noninteractive-element-interactions',
    reason: NATIVE_ROLE,
  },
  {
    path: 'product/play/game-board-ui-client/src/trail-arena-input.tsx',
    rule: 'jsx-a11y/no-noninteractive-tabindex',
    reason: NATIVE_ROLE,
  },
  {
    path: 'product/play/game-board-ui-client/src/direction-pad/index.tsx',
    rule: 'solid/reactivity',
    reason: 'the handler reads the prop at event time, not at setup',
  },
  {
    path: 'product/play/game-board-ui-client/src/tile-board/index.tsx',
    rule: 'jsx-a11y/no-noninteractive-element-interactions',
    reason: NATIVE_ROLE,
  },
  {
    path: 'product/play/game-board-ui-client/src/tile-board/index.tsx',
    rule: 'jsx-a11y/no-noninteractive-tabindex',
    reason: NATIVE_ROLE,
  },
  {
    path: 'platform/ui/ui-client/src/arrow-key-group/index.tsx',
    rule: 'jsx-a11y/no-noninteractive-element-interactions',
    reason: NATIVE_ROLE,
  },
  {
    path: 'platform/ui/ui-client/src/arrow-key-group/index.tsx',
    rule: 'jsx-a11y/no-noninteractive-tabindex',
    reason: NATIVE_ROLE,
  },
  {
    path: 'product/games/chess/chess-board-client/src/chess-board-view/index.tsx',
    rule: 'jsx-a11y/no-noninteractive-element-interactions',
    reason: NATIVE_ROLE,
  },
  {
    path: 'product/games/chess/chess-board-client/src/chess-board-view/index.tsx',
    rule: 'jsx-a11y/no-noninteractive-tabindex',
    reason: NATIVE_ROLE,
  },
  {
    path: 'product/feedback/feedback-client/src/wall-browser.ts',
    rule: 'typescript/no-deprecated',
    reason: 'reads the one browser API the feedback wall still needs',
  },
  {
    path: 'product/games/chess/chess-board-harness/src/entry.tsx',
    rule: 'typescript/consistent-type-definitions',
    reason: 'module augmentation requires an interface',
  },
];

export function isRegisteredLintSuppression(
  path: string,
  comment: string
): boolean {
  const rule = /^\/\/ oxlint-disable-next-line (\S+)$/.exec(comment)?.[1];
  return LINT_SUPPRESSIONS.some(
    (entry) => entry.path === path && entry.rule === rule
  );
}
