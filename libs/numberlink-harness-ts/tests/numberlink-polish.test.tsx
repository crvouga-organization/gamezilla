import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initialNumberlinkDefinition } from '@libs/numberlink-client-ts/numberlink-editor-actions';
import {
  type NumberlinkCueListener,
  NumberlinkCueProvider,
  NumberlinkPlayer,
} from '@libs/numberlink-client-ts/numberlink-player';
import {
  FIVE_BY_FIVE,
  SOLUTION,
} from '@libs/numberlink-client-ts/numberlink-player.example';
import {
  decodeNumberlinkDefinition,
  encodeNumberlinkDefinition,
} from '@libs/numberlink-shared-ts/numberlink-definition';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { pointerOn, stubBoardGeometry } from './numberlink-client-fixture';

type PlayedCue = {
  readonly cue: Parameters<NumberlinkCueListener>[0];
  readonly rate: number | undefined;
};

function renderPlayerWithCues(definitionText: string, size = 240) {
  const definition = definitionText;
  const initial = numberlinkPuzzleContent.rules.initial(definition);
  if (!initial.accepted) throw new Error('Invalid definition');
  const [state, setState] = createSignal(initial.state);
  const played: PlayedCue[] = [];
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <NumberlinkCueProvider
        onCue={(cue, rate) => {
          played.push({ cue, rate });
        }}
      >
        <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
          <NumberlinkPlayer
            definition={definition}
            state={state()}
            disabled={false}
            onAction={(action) => {
              const next = numberlinkPuzzleContent.rules.apply(
                definition,
                state(),
                action
              );
              if (!next.accepted) throw new Error('Refused action');
              setState(next.state);
            }}
          />
        </ThemeProvider>
      </NumberlinkCueProvider>
    </ClockProvider>
  ));
  const board = view.getByRole('group', { name: 'Numberlink board' });
  stubBoardGeometry(board, size);
  const pointerAt = pointerOn(board);
  const decoded = decodeNumberlinkDefinition(definition);
  if (!decoded.valid) throw new Error('Invalid definition');
  const cols = decoded.value.width;
  const step = size / cols;
  const pointer = (type: string, index: number) =>
    pointerAt(
      type,
      (index % cols) * step + step / 2,
      Math.floor(index / cols) * step + step / 2
    );
  return { view, board, played, pointer, state, setState };
}

test('path-extend ascends pitch across segments and retraction/clear emit clear cues', () => {
  const f = renderPlayerWithCues(encodeNumberlinkDefinition(FIVE_BY_FIVE), 250);
  try {
    f.pointer('pointerdown', 0);
    for (const cell of [1, 2, 3, 8, 13]) f.pointer('pointermove', cell);
    const extendsPlayed = f.played.filter(
      (entry) => entry.cue === 'path-extend'
    );
    expect(extendsPlayed.length).toBe(5);
    const rates = extendsPlayed.map((entry) => entry.rate ?? 0);
    expect(rates[0]).toBeCloseTo(0.95, 5);
    for (let i = 1; i < rates.length; i += 1) {
      expect(rates[i]).toBeGreaterThan(rates[i - 1] ?? 0);
      expect(rates[i]).toBeLessThanOrEqual(1.3);
    }

    f.pointer('pointermove', 8);
    expect(f.played.at(-1)).toEqual({ cue: 'select', rate: 0.85 });
    f.pointer('pointerup', 8);

    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 0);
    expect(f.played.at(-1)).toEqual({ cue: 'card-deal', rate: 0.9 });
  } finally {
    f.view.unmount();
  }
});

test('target endpoint drag beacon pulses only destination endpoint during drag', () => {
  const f = renderPlayerWithCues(initialNumberlinkDefinition(), 240);
  try {
    expect(f.board.querySelectorAll('[data-target="true"]')).toHaveLength(0);
    f.pointer('pointerdown', 0);
    const targets = f.board.querySelectorAll('[data-target="true"]');
    expect(targets).toHaveLength(1);
    const cell0 = f.view.getByTestId('numberlink-board-cell-0');
    const cell2 = f.view.getByTestId('numberlink-board-cell-2');
    expect(cell0.querySelector('[data-target="true"]')).toBeNull();
    expect(cell2.querySelector('[data-target="true"]')).not.toBeNull();
    f.pointer('pointermove', 1);
    f.pointer('pointerup', 1);
    expect(f.board.querySelectorAll('[data-target="true"]')).toHaveLength(0);
  } finally {
    f.view.unmount();
  }
});

test('blocked pair warning appears live inside board, clears on erase, and honors solved glow', () => {
  const f = renderPlayerWithCues(initialNumberlinkDefinition(), 240);
  try {
    f.pointer('pointerdown', 0);
    for (const cell of [1, 4, 7]) f.pointer('pointermove', cell);
    const warning = f.view.getByTestId('numberlink-topology-warning');
    expect(warning.getAttribute('data-kind')).toBe('blocked');
    f.pointer('pointercancel', 7);
    expect(f.view.queryByTestId('numberlink-topology-warning')).toBeNull();
  } finally {
    f.view.unmount();
  }

  const solved = renderPlayerWithCues(
    encodeNumberlinkDefinition(FIVE_BY_FIVE),
    250
  );
  try {
    solved.setState(JSON.stringify({ paths: SOLUTION }));
    flush();
    expect(solved.board.getAttribute('data-solved')).toBe('true');
    expect(solved.view.queryByTestId('numberlink-topology-warning')).toBeNull();
  } finally {
    solved.view.unmount();
  }
});

test('external stepwise hint highlights newly suggested cell and clears on pointer draw', () => {
  const definition = encodeNumberlinkDefinition(FIVE_BY_FIVE);
  const f = renderPlayerWithCues(definition, 250);
  try {
    const hintAction = numberlinkPuzzleContent.hint?.(definition, f.state());
    expect(hintAction).not.toBeNull();
    const applied = numberlinkPuzzleContent.rules.apply(
      definition,
      f.state(),
      hintAction ?? ''
    );
    if (!applied.accepted) throw new Error('Hint action refused');
    f.setState(applied.state);
    flush();
    expect(f.board.querySelectorAll('[data-hinted="true"]')).toHaveLength(1);
    expect(f.board.querySelectorAll('[data-target="true"]')).toHaveLength(1);
    fireEvent.pointerDown(f.view.getByTestId('numberlink-board-cell-0'), {
      button: 0,
      pointerId: 1,
      isPrimary: true,
    });
    expect(f.board.querySelectorAll('[data-hinted="true"]')).toHaveLength(0);
  } finally {
    f.view.unmount();
  }
});

test('path-grid-board CSS disables data-rejected animations for reduced motion', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../../../pkgs/game-board-ui-client-ts/src/path-grid-board/path-grid-board.module.css'
    ),
    'utf8'
  );
  expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  expect(css).toContain(
    ':global([data-reduced-motion="true"]) .cell[data-rejected="0"]'
  );
  expect(css).toContain(
    ':global([data-reduced-motion="true"]) .cell[data-rejected="1"]'
  );
});
