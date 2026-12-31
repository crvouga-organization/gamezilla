import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
  AudioPlayerStatus,
} from '@platform/sounds-shared/ports';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import type { ChessBoardLayer } from '@product/chess-board-core-shared/probe';
import {
  chessBoardLayerTestId,
  parseChessBoardPaint,
} from '@product/chess-board-core-shared/probe';
import type { Square } from '@product/chess-board-core-shared/types';
import type { BoardMotionEnvironment } from '@product/chess-board-shared/board-motion';
import type { ChessBoardProps } from '@product/chess-board-shared/chess-board-types';
import {
  type GameCuePort,
  GameCuePortProvider,
} from '@product/turn-game-client/game-cue-port';
import { type Accessor, createSignal, flush, merge } from 'solid-js';
import { BoardMotionProvider } from '../src/board-motion-context';
import { ChessBoard } from '../src/chess-board';

export const BOARD_PX = 320;
const CELL = BOARD_PX / 8;
const TEST_ID = 'fixture-board';

const IDLE: AudioPlayerStatus = {
  playing: false,
  isLoaded: true,
  duration: 1,
  currentTime: 0,
  didJustFinish: false,
};

const ignore = (): void => undefined;
const ignoreAsync = (): Promise<void> => Promise.resolve();

export function noopAudio(): AudioPlaybackPort {
  return {
    createPlayer() {
      const player: AudioPlayerHandle = {
        volume: 1,
        play: ignore,
        pause: ignore,
        seekTo: ignoreAsync,
        replace: ignore,
        remove: ignore,
      };
      return player;
    },
    getStatus() {
      return IDLE;
    },
    subscribeStatus(_player, listener) {
      listener(IDLE);
      return ignore;
    },
    setAudioModeAsync: ignoreAsync,
  };
}

function staticMotion(): BoardMotionEnvironment {
  return {
    animate: () => ({ cancel: ignore, onFinish: ignore }),
    prefersReducedMotion: () => false,
    lowEnd: false,
    hidden: () => false,
    paintedTransform: (el) => el.style.transform,
  };
}

type PointerInit = {
  readonly square?: Square;
  readonly at?: { readonly x: number; readonly y: number };
  readonly button?: number;
  readonly buttons?: number;
  readonly pointerId?: number;
  readonly pointerType?: 'mouse' | 'touch' | 'pen';
};

export function centerOf(square: Square): { x: number; y: number } {
  const file = square.charCodeAt(0) - 97;
  const rank = square.charCodeAt(1) - 49;
  return { x: (file + 0.5) * CELL, y: (7.5 - rank) * CELL };
}

type FixtureProps = Partial<ChessBoardProps> & { matchInput?: boolean };
type Harness = ReturnType<typeof createHarnessClock>;
type EmittedCue = Parameters<GameCuePort['play']>[0];

function renderBoard(args: {
  readonly props: FixtureProps;
  readonly harness: Harness;
  readonly orientation: Accessor<'white' | 'black'>;
  readonly moves: string[];
  readonly cues: EmittedCue[];
}) {
  const { clock, timers } = args.harness;
  return renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>
        <AudioPlaybackProvider value={noopAudio()}>
          <BoardMotionProvider value={staticMotion()}>
            <GameCuePortProvider
              port={{
                play: (cue) => {
                  args.cues.push(cue);
                },
                feel: (cue) => {
                  args.cues.push(cue);
                },
              }}
            >
              <ChessBoard
                {...args.props}
                size={BOARD_PX}
                orientation={args.orientation()}
                dataSet={{ testid: TEST_ID }}
                onMove={(m) => args.moves.push(`${m.from}${m.to}`)}
              />
            </GameCuePortProvider>
          </BoardMotionProvider>
        </AudioPlaybackProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
}

function pointerApi(host: HTMLElement) {
  const pointer = (type: string, init: PointerInit): PointerEvent => {
    const at = init.at ?? centerOf(init.square ?? 'a1');
    const event = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: init.pointerId ?? 1,
      pointerType: init.pointerType ?? 'mouse',
      button: init.button ?? (type === 'pointermove' ? -1 : 0),
      buttons: init.buttons ?? (type === 'pointerup' ? 0 : 1),
      clientX: at.x,
      clientY: at.y,
    });
    host.dispatchEvent(event);
    return event;
  };
  return {
    down: (init: PointerInit) => pointer('pointerdown', init),
    move: (init: PointerInit) => pointer('pointermove', init),
    up: (init: PointerInit) => pointer('pointerup', init),
    contextMenu: (square: Square) => {
      const at = centerOf(square);
      host.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: at.x,
          clientY: at.y,
        })
      );
    },
  };
}

function boardQueries(host: HTMLElement) {
  return {
    avatar: (): HTMLElement => {
      const el = document.querySelector<HTMLElement>('[data-drag-avatar]');
      if (el === null) throw new Error('no drag avatar');
      return el;
    },
    piece: (square: Square): HTMLElement => {
      const el = host.querySelector<HTMLElement>(
        `[data-piece-square="${square}"]`
      );
      if (el === null) throw new Error(`no piece on ${square}`);
      return el;
    },
    layer: (layer: ChessBoardLayer): readonly string[] => {
      const node = host.querySelector(
        `[data-testid="${chessBoardLayerTestId(TEST_ID, layer)}"]`
      );
      return parseChessBoardPaint(node?.textContent ?? '');
    },
  };
}

export function mountBoard(props: FixtureProps = {}) {
  const harness = createHarnessClock();
  const [orientation, setOrientation] = createSignal<'white' | 'black'>(
    props.orientation ?? 'white'
  );
  const [browse, setBrowse] = createSignal<ChessBoardProps['onBrowse']>(
    () => props.onBrowse
  );
  const moves: string[] = [];
  const cues: EmittedCue[] = [];
  const browsable = merge(props, {
    get onBrowse() {
      return browse();
    },
  });
  const result = renderBoard({
    props: browsable,
    harness,
    orientation,
    moves,
    cues,
  });
  const host = result.container.querySelector<HTMLElement>(
    `[data-testid="${TEST_ID}"]`
  );
  if (host === null) throw new Error('board did not mount');
  const rect = new DOMRect(0, 0, BOARD_PX, BOARD_PX);
  host.getBoundingClientRect = () => rect;

  return {
    host,
    container: result.container,
    clock: harness.clock,
    moves,
    cues,
    setOrientation(next: 'white' | 'black'): void {
      setOrientation(next);
      flush();
    },
    setBrowse(next: ChessBoardProps['onBrowse']): void {
      setBrowse(() => next);
      flush();
    },
    unmount: result.unmount,
    ...pointerApi(host),
    ...boardQueries(host),
  };
}

export type MountedBoard = ReturnType<typeof mountBoard>;

export function mutationsDuring(
  root: Node,
  run: () => void
): readonly MutationRecord[] {
  const observer = new MutationObserver(ignore);
  observer.observe(root, {
    subtree: true,
    attributes: true,
    childList: true,
    characterData: true,
  });
  run();
  const records = observer.takeRecords();
  observer.disconnect();
  return records;
}
