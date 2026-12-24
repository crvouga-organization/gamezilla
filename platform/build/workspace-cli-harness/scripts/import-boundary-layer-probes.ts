export type Probe = {
  readonly path: string;
  readonly source: string;
  readonly message: string | null;
};

export const LAYER_PROBES: readonly Probe[] = [
  {
    path: 'product/play/game-session-shared/src/concrete.ts',
    source: "import { rules } from '@product/chess-match-shared/chess-rules';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/play/game-session-client/src/concrete.ts',
    source: "export { Board } from '@product/connect-four-client/board';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/play/game-session-shared/src/hearts.ts',
    source: "import { rules } from '@product/hearts-shared/rules';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/spaces/spaces-client/src/sokoban.ts',
    source: "import { Board } from '@product/sokoban-board-client/board';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/play/game-matchmaking-shared/src/concrete.ts',
    source: "const game = import('chess.js');",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/play/turn-game-client/src/concrete.ts',
    source: "const rules = require('@product/game-catalog-shared/turn-games');",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/synthetic-population/synthetic-population-shared/src/concrete.ts',
    source: "import { Chess } from 'chess.js';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/play/game-session-harness/src/concrete.ts',
    source:
      "import { probe } from '@product/chess-root-harness/chess-game-session-board';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/play/game-matchmaking-harness/src/concrete.ts',
    source:
      "import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/synthetic-population/synthetic-population-shared/src/port.ts',
    source:
      "import type { GameAutomation } from '@platform/turn-game-shared/game-automation';",
    message: null,
  },
  {
    path: 'product/play/game-session-client/src/port.ts',
    source:
      "import { useGamePresentation } from '@product/turn-game-client/turn-games-context';",
    message: null,
  },
  {
    path: 'product/games/chess/chess-root-harness/tests/concrete.test.ts',
    source: "import { rules } from '@product/chess-match-shared/chess-rules';",
    message: null,
  },
  {
    path: 'libs/zz/src/verify-token.ts',
    source:
      "const url = 'https://api.cloudflare.com/client/v4/user/tokens/verify';",
    message: null,
  },
  {
    path: 'libs/zz/src/observability-raw.ts',
    source: "span.setAttribute('app.mutation.id', id);",
    message: 'raw observability attribute strings',
  },
  {
    path: 'libs/zz/src/observability-attr.ts',
    source: 'span.setAttribute(ATTR.APP_MUTATION_ID, id);',
    message: null,
  },
  {
    path: 'libs/zz/src/stamp-user.ts',
    source: 'span.setAttribute(ATTR.USER_ID, id);',
    message: 'Bind identity with bindIdentity()',
  },
  {
    path: 'libs/zz/src/stamp-device.ts',
    source: 'activeSpan()?.setAttribute(ATTR.APP_DEVICE_ID, id);',
    message: 'Bind identity with bindIdentity()',
  },
  {
    path: 'libs/zz/src/bind-user.ts',
    source: 'bindIdentity({ userId: id });',
    message: null,
  },
  {
    path: 'apps/zz/src/console.ts',
    source: "console.log('temporary debug');",
    message: 'structured observability instead of console.log',
  },
  {
    path: 'apps/zz/src/console-error.ts',
    source: "console.error('terminal error surface');",
    message: null,
  },
  {
    path: 'platform/observability/observability-shared/src/sdk.ts',
    source:
      "import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';",
    message: 'core and query are runtime-agnostic',
  },
  {
    path: 'platform/observability/observability-shared/src/api.ts',
    source: "import { trace } from '@opentelemetry/api';",
    message: null,
  },
  {
    path: 'product/app-shell/app-root-server/src/request-telemetry.ts',
    source:
      "import { withSpan } from '@platform/observability-shared/span';",
    message: null,
  },
  {
    path: 'libs/zz-client-ts/src/observability-feature.ts',
    source:
      "import { withSpan } from '@platform/observability-shared/span';",
    message: 'confined to the ADR boundary-file inventory',
  },
  {
    path: 'libs/zz-client-ts/src/reproducible-error.ts',
    source:
      "import { ReproducibleError } from '@platform/observability-shared/reproducible-error';",
    message: null,
  },
  {
    path: 'product/play/game-simulation-shared/src/simulation-failure.ts',
    source:
      "import { recordException } from '@platform/observability-shared/span';",
    message: 'confined to the ADR boundary-file inventory',
  },
  {
    path: 'apps/client/src/main.tsx',
    source:
      "import { createNodeTelemetry } from '@platform/observability-server/node-node';",
    message: 'Node observability runtime is restricted',
  },
  {
    path: 'apps/api/src/room.ts',
    source:
      "import { createBrowserTelemetry } from '@platform/observability-client/browser';",
    message: 'browser observability runtime is restricted',
  },
  {
    path: 'product/app-shell/app-root-client/src/browser-boundaries.ts',
    source:
      "import { createWorkerTelemetry } from '@platform/observability-server/worker-worker';",
    message: 'Worker observability runtime is restricted',
  },
  {
    path: 'libs/zz/src/bad-span.ts',
    source: "startSpan('request');",
    message: 'Span names must match domain.action',
  },
  {
    path: 'libs/zz/src/good-span.ts',
    source: "startSpan('request.handle');",
    message: null,
  },
  {
    path: 'libs/zz/src/using-io.ts',
    source:
      "async function run() { using span = startSpan('request.handle'); await http.fetch('/api'); }",
    message: 'using startSpan scope',
  },
  {
    path: 'libs/zz/src/with-span-io.ts',
    source:
      "async function run() { await withSpan('request.handle', () => http.fetch('/api')); }",
    message: null,
  },
  {
    path: 'platform/std/equal-shared/src/view.ts',
    source: "import { createSignal } from 'solid-js';",
    message: 'Framework-agnostic core must not import solid-js',
  },
  {
    path: 'pkgs/equal-client/src/solid.ts',
    source: "import { createSignal } from 'solid-js';",
    message: null,
  },
  {
    path: 'platform/std/equal-shared/src/plain.ts',
    source: "import { x } from './x';",
    message: null,
  },
  {
    path: 'libs/zz/src/prod.ts',
    source: "import { h } from '../tests/helper';",
    message: 'Production code must not import test code',
  },
  {
    path: 'libs/zz/src/uses-fixtures.ts',
    source: "import { s } from './fixture-tests/run';",
    message: null,
  },
  {
    path: 'pkgs/zz-shared-ts/src/leaf.ts',
    source: "import { a } from '@product/auth-shared/x';",
    message: 'pkgs/ must not import libs/ or apps/',
  },
  {
    path: 'pkgs/zz/src/relative.ts',
    source: "import { a } from '../../../libs/auth/src/x';",
    message: 'pkgs/ must not import libs/ or apps/',
  },
  {
    path: 'libs/zz/src/app.ts',
    source: "import { a } from '@apps/client/x';",
    message: 'libs/ must not import apps/',
  },
  {
    path: 'libs/zz-shared-ts/src/net.ts',
    source: "import { a } from '@platform/http-client-shared/http-client';",
    message: 'Shared game/domain logic must not import networking',
  },
  {
    path: 'libs/zz-shared-ts/src/transport.ts',
    source:
      "export { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';",
    message: 'Shared game/domain logic must not import networking',
  },
  {
    path: 'libs/zz-client-ts/src/harness-user.ts',
    source:
      "import { defineSystem } from '@platform/test-runtime-shared/define-system';",
    message: '@platform/test-runtime-shared is harness-only',
  },
  {
    path: 'libs/zz-client-ts/src/report-user.ts',
    source: "import { r } from '@product/test-console-client/app';",
    message: null,
  },
  {
    path: 'platform/testing/test-runtime-shared/src/core.ts',
    source: "import fc from 'fast-check';",
    message:
      '@platform/test-runtime-shared core (except src/fast-check/ and tests)',
  },
  {
    path: 'libs/zz-server-ts/src/route.ts',
    source:
      "import { PaddleMembershipBilling } from '@platform/payments-paddle-shared/paddle-membership';",
    message:
      'Product code knows billing only through the @platform/payments-shared',
  },
];
