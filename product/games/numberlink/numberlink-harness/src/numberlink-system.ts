import { present } from '@platform/assert-shared/present';
import type { SystemDefinition } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { applyNumberlinkAction } from '@product/numberlink-shared/numberlink-state';
import type {
  NumberlinkAction,
  NumberlinkDefinition,
  NumberlinkState,
} from '@product/numberlink-shared/numberlink-types';
import { checkDrawing } from './drawing-model';
import {
  NUMBERLINK_EXAMPLES,
  numberedCells,
  numberlinkFixture,
} from './numberlink-fixtures';
import { numberlinkStatus } from './numberlink-observations';

export type NumberlinkHarness = {
  definition: NumberlinkDefinition;
  state: NumberlinkState;
  original: string;
  prior: NumberlinkState;
  stroke: NumberlinkAction | null;
  refusal: string | null;
};

export const openNumberlink = defineAction({
  name: 'openNumberlink',
  sample: () => (rng) =>
    present(
      NUMBERLINK_EXAMPLES[Math.floor(rng.next() * NUMBERLINK_EXAMPLES.length)],
      'a Numberlink fixture'
    ),
  act: (s: NumberlinkHarness, name: string) => {
    s.definition = numberlinkFixture(name);
    s.original = JSON.stringify(s.definition);
    s.state = { paths: [] };
    s.prior = s.state;
    s.stroke = null;
    s.refusal = null;
  },
});

function draw(s: NumberlinkHarness, label: string, text: string): void {
  s.prior = structuredClone(s.state);
  const pairId =
    s.definition.pairs.find((pair) => pair.label === label)?.id ?? 'missing';
  s.stroke = {
    pairId,
    cells: numberedCells(text),
  };
  const result = applyNumberlinkAction(s.definition, s.state, s.stroke);
  s.refusal = result.valid
    ? null
    : present(result.issues[0], 'result.issues[0]').code;
  if (result.valid) s.state = result.value;
}

export const drawNumberlinkPath = defineAction<
  NumberlinkHarness,
  [string, string]
>({
  name: 'drawNumberlinkPath',
  weight: 5,
  sample: () => (rng) => {
    const paths = [
      'A1 B1 C1',
      'C1 B1',
      'A1 B1 A1',
      'A2 B2 C2',
      'B1 B2 B3',
      'A2 B2 C2 D2 E2',
      'C1 C2 C3',
      'A1 C1',
    ];
    return [
      rng.next() < 0.5 ? '1' : '2',
      present(paths[Math.floor(rng.next() * paths.length)], 'a stroke'),
    ];
  },
  act: draw,
});

export const removeNumberlinkPath = defineAction<NumberlinkHarness, [string]>({
  name: 'removeNumberlinkPath',
  sample: () => (rng) => (rng.next() < 0.5 ? '1' : '2'),
  act: (s: NumberlinkHarness, label: string) => draw(s, label, ''),
});

export const clearNumberlink = defineAction({
  name: 'clearNumberlink',
  act: (s: NumberlinkHarness) => {
    s.prior = s.state;
    s.stroke = null;
    s.state = { paths: [] };
    s.refusal = null;
  },
});

const numberlinkSystem = defineSystem<NumberlinkHarness>({
  name: 'numberlink',
  create: () => {
    const definition = numberlinkFixture('Two rows');
    return {
      definition,
      state: { paths: [] },
      original: JSON.stringify(definition),
      prior: { paths: [] },
      stroke: null,
      refusal: null,
    };
  },
  runtimes: [
    defineRuntime({
      name: 'virtual',
      default: true,
      create: () => virtualTimeRuntime(),
    }),
  ],
  actions: [
    openNumberlink,
    drawNumberlinkPath,
    removeNumberlinkPath,
    clearNumberlink,
  ],
});

export const NUMBERLINK: SystemDefinition<NumberlinkHarness> = {
  id: 'games/numberlink/drawing',
  title: 'Numberlink path editing and full-board coverage',
  domain: 'gameplay',
  sources: [
    'product/games/numberlink/numberlink-harness',
    'product/games/numberlink/numberlink-shared',
  ],
  mechanisms: ['invariant', 'model-based'],
  simulation:
    'Draws on the example boards with the shipped rules. Pointer handling, storage and pack selection are outside this target.',
  system: numberlinkSystem,
  invariants: [
    {
      id: 'numberlink.drawing-preserves-the-board',
      contract:
        'Drawing respects endpoints and coverage, cuts only crossed paths, and leaves refused strokes unapplied.',
      basis:
        'product/games/numberlink/specs/draw-paths.feature and product/games/numberlink/specs/complete-and-edit.feature',
      evidence: 'the stroke, its refusal and the paths before and after it',
      scope: 'the current drawing on a rectangular example board',
      domain: 'gameplay',
      timing: 'step',
      guarantee: 'safety',
      trust: 'proven',
      needs: [],
      severity: 'high',
      check: ({ surface }) => checkDrawing(surface),
    },
  ],
  observe: (s) => ({
    ...numberlinkStatus(s),
    refusal: s.refusal,
    paths: s.state.paths.length,
  }),
  maxSteps: 16,
};
export const NUMBERLINK_TARGET = systemTarget(NUMBERLINK);
