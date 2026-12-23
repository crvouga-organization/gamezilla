export type Probe = {
  readonly path: string;
  readonly source: string;
  readonly message: string | null;
};

export const LAYER_PROBES: readonly Probe[] = [
  {
    path: 'product/game-session-shared/src/concrete.ts',
    source: "import { rules } from '@product/chess-rules-shared/chess-rules';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/game-session-client/src/concrete.ts',
    source: "export { Board } from '@product/connect-four-client/board';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/game-session-shared/src/hearts.ts',
    source: "import { rules } from '@product/hearts-shared/rules';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/spaces-client/src/sokoban.ts',
    source: "import { Board } from '@platform/sokoban-board-client/board';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/game-matchmaking-shared/src/concrete.ts',
    source: "const game = import('chess.js');",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'platform/turn-game-client/src/concrete.ts',
    source: "const rules = require('@product/game-catalog-shared/turn-games');",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/synthetic-population-shared/src/concrete.ts',
    source: "import { Chess } from 'chess.js';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/game-session-harness/src/concrete.ts',
    source:
      "import { probe } from '@product/chess-harness/chess-game-session-board';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/game-matchmaking-harness/src/concrete.ts',
    source:
      "import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';",
    message:
      'Shared game components receive rules and presentation through ports',
  },
  {
    path: 'product/synthetic-population-shared/src/port.ts',
    source:
      "import type { GameAutomation } from '@platform/turn-game-shared/game-automation';",
    message: null,
  },
  {
    path: 'product/game-session-client/src/port.ts',
    source:
      "import { useGamePresentation } from '@platform/turn-game-client/turn-games-context';",
    message: null,
  },
  {
    path: 'product/chess-harness/tests/concrete.test.ts',
    source: "import { rules } from '@product/chess-rules-shared/chess-rules';",
    message: null,
  },
  {
    path: 'product/zz/src/verify-token.ts',
    source:
      "const url = 'https://api.cloudflare.com/client/v4/user/tokens/verify';",
    message: null,
  },
  {
    path: 'product/zz/src/observability-raw.ts',
    source: "span.setAttribute('app.mutation.id', id);",
    message: 'raw observability attribute strings',
  },
  {
    path: 'product/zz/src/observability-attr.ts',
    source: 'span.setAttribute(ATTR.APP_MUTATION_ID, id);',
    message: null,
  },
  {
    path: 'product/zz/src/stamp-user.ts',
    source: 'span.setAttribute(ATTR.USER_ID, id);',
    message: 'Bind identity with bindIdentity()',
  },
  {
    path: 'product/zz/src/stamp-device.ts',
    source: 'activeSpan()?.setAttribute(ATTR.APP_DEVICE_ID, id);',
    message: 'Bind identity with bindIdentity()',
  },
  {
    path: 'product/zz/src/bind-user.ts',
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
    path: 'platform/observability-shared/src/sdk.ts',
    source:
      "import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';",
    message: 'core and query are runtime-agnostic',
  },
  {
    path: 'platform/observability-shared/src/api.ts',
    source: "import { trace } from '@opentelemetry/api';",
    message: null,
  },
  {
    path: 'product/app-server/src/request-telemetry.ts',
    source:
      "import { withSpan } from '@platform/observability-shared/span';",
    message: null,
  },
  {
    path: 'product/zz-client/src/observability-feature.ts',
    source:
      "import { withSpan } from '@platform/observability-shared/span';",
    message: 'confined to the ADR boundary-file inventory',
  },
  {
    path: 'product/zz-client/src/reproducible-error.ts',
    source:
      "import { ReproducibleError } from '@platform/observability-shared/reproducible-error';",
    message: null,
  },
  {
    path: 'product/game-simulation-shared/src/simulation-failure.ts',
    source:
      "import { recordException } from '@platform/observability-shared/span';",
    message: 'confined to the ADR boundary-file inventory',
  },
  {
    path: 'apps/product-client/src/main.tsx',
    source:
      "import { createNodeTelemetry } from '@platform/observability-server/node-node';",
    message: 'Node observability runtime is restricted',
  },
  {
    path: 'apps/product-api/src/room.ts',
    source:
      "import { createBrowserTelemetry } from '@platform/observability-client/browser';",
    message: 'browser observability runtime is restricted',
  },
  {
    path: 'product/app-client/src/browser-boundaries.ts',
    source:
      "import { createWorkerTelemetry } from '@platform/observability-server/worker-worker';",
    message: 'Worker observability runtime is restricted',
  },
  {
    path: 'product/zz/src/bad-span.ts',
    source: "startSpan('request');",
    message: 'Span names must match domain.action',
  },
  {
    path: 'product/zz/src/good-span.ts',
    source: "startSpan('request.handle');",
    message: null,
  },
  {
    path: 'product/zz/src/using-io.ts',
    source:
      "async function run() { using span = startSpan('request.handle'); await http.fetch('/api'); }",
    message: 'using startSpan scope',
  },
  {
    path: 'product/zz/src/with-span-io.ts',
    source:
      "async function run() { await withSpan('request.handle', () => http.fetch('/api')); }",
    message: null,
  },
  {
    path: 'platform/equal-shared/src/view.ts',
    source: "import { createSignal } from 'solid-js';",
    message: 'Framework-agnostic core must not import solid-js',
  },
  {
    path: 'platform/equal-client/src/solid.ts',
    source: "import { createSignal } from 'solid-js';",
    message: null,
  },
  {
    path: 'platform/equal-shared/src/plain.ts',
    source: "import { x } from './x';",
    message: null,
  },
  {
    path: 'product/zz/src/prod.ts',
    source: "import { h } from '../tests/helper';",
    message: 'Production code must not import test code',
  },
  {
    path: 'product/zz/src/uses-fixtures.ts',
    source: "import { s } from './fixture-tests/run';",
    message: null,
  },
  {
    path: 'platform/zz-shared/src/leaf.ts',
    source: "import { a } from '@product/auth-shared/x';",
    message: 'platform/ must not import product/ or apps/',
  },
  {
    path: 'platform/zz/src/relative.ts',
    source: "import { a } from '../../../product/auth/src/x';",
    message: 'platform/ must not import product/ or apps/',
  },
  {
    path: 'product/zz/src/app.ts',
    source: "import { a } from '@apps/product-client/x';",
    message: 'product/ must not import apps/',
  },
  {
    path: 'product/zz-shared/src/net.ts',
    source: "import { a } from '@platform/http-client-shared/http-client';",
    message: 'Shared game/domain logic must not import networking',
  },
  {
    path: 'product/zz-shared/src/transport.ts',
    source:
      "export { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';",
    message: 'Shared game/domain logic must not import networking',
  },
  {
    path: 'product/zz-client/src/harness-user.ts',
    source:
      "import { defineSystem } from '@platform/harness-shared/define-system';",
    message: '@platform/harness-shared is harness-only',
  },
  {
    path: 'product/zz-client/src/report-user.ts',
    source: "import { r } from '@platform/harness-console-client/app';",
    message: null,
  },
  {
    path: 'platform/harness-shared/src/core.ts',
    source: "import fc from 'fast-check';",
    message:
      '@platform/harness-shared core (except src/fast-check/ and tests)',
  },
  {
    path: 'product/zz-server/src/route.ts',
    source:
      "import { PaddleMembershipBilling } from '@platform/billing-paddle-shared/paddle-membership';",
    message:
      'Product code knows billing only through the @platform/billing-shared',
  },
];
