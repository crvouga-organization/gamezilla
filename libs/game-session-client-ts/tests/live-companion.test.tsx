import { afterEach, describe, expect, test } from 'bun:test';
import type { FrameCompanion } from '@libs/game-session-client-ts/game-frame-view-types';
import type { GameSessionFrameModel } from '@libs/game-session-client-ts/use-game-session-screen';
import { useLiveCompanion } from '@libs/game-session-client-ts/use-live-companion';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import type {
  CompanionRemark,
  GameCompanion,
  MoveGrade,
  ReviewRequest,
} from '@pkgs/turn-game-shared-ts/game-companion';
import { boardOnly, fixedPlayers } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, flush } from 'solid-js';

afterEach(cleanup);

const rules: GameRules = {
  id: 'fixture',
  recognizes: () => true,
  initial: () => 'fixture:0',
  play: () => null,
  replay: () => 'fixture:0',
  legal: () => [],
  canWin: () => true,
  moves: (_position, _history, actions) =>
    actions.map((action, index) => ({
      action,
      label: action.toUpperCase(),
      before: `fixture:${index}`,
      after: `fixture:${index + 1}`,
    })),
};

type Opinions = {
  readonly remarks?: Readonly<Record<string, readonly CompanionRemark[]>>;
  readonly dangers?: readonly CompanionRemark[];
  readonly grades?: Readonly<Record<string, MoveGrade>>;
};

function remark(
  line: string,
  over: Partial<CompanionRemark> = {}
): CompanionRemark {
  return {
    topic: line,
    tone: 'guide',
    mood: 'calm',
    minimumTurns: 0,
    lines: [line],
    ...over,
  };
}

function slip(
  line: string,
  over: Partial<CompanionRemark> = {}
): CompanionRemark {
  return remark(line, {
    tone: 'critique',
    mood: 'concerned',
    minimumTurns: 1,
    ...over,
  });
}

function companionFixture(opinions: Opinions) {
  const asked: ReviewRequest[] = [];
  const searched: string[] = [];
  const companion: GameCompanion = {
    review: (request) => {
      asked.push(request);
      let ply = request.from ?? 0;
      return {
        total: request.moves.length,
        think: () => true,
        next: () => {
          const move = request.moves[ply];
          if (move === undefined) return null;
          ply += 1;
          return {
            ply,
            side: ply % 2 === 1 ? 'white' : 'black',
            label: move.label,
            grade: opinions.grades?.[move.label] ?? 'good',
            firstSeatShare: 0.5,
            score: '0.0',
            accuracy: 100,
            better: null,
            message: '',
            mood: 'calm',
            remarks: opinions.remarks?.[move.label] ?? [],
          };
        },
      };
    },
    suggest: (position) => {
      searched.push(position);
      return {
        action: 'best',
        label: 'BEST',
        steps: ['look for it', 'look here', 'play this'],
      };
    },
    greet: () => remark('hello', { mood: 'pleased' }),
    watch: () => opinions.dangers ?? [],
    outlook: () => remark('bring your pieces out'),
    reading: () => ({ message: 'reading', mood: 'thinking' }),
    recap: () => ({ message: 'the story', mood: 'pleased' }),
  };
  return { companion, asked, searched };
}

function presentationWith(
  companion: GameCompanion
): GamePresentation<JSX.Element> {
  return {
    id: 'fixture',
    name: () => 'Fixture',
    companion: async () => companion,
    canFlip: true,
    Board: () => null,
    sideLabel: (side) => side,
    endingDescription: (reason) => reason,
    endingLabel: (reason) => reason,
    cues: () => [],
    frame: {
      drawOffers: false,
      players: fixedPlayers(2),
      options: [],
      seats: {
        stat: () => null,
        facts: () => [],
        out: () => false,
      },
      createBoard: boardOnly(() => null),
      turnStatus: () => null,
      result: () => ({ scoreLabel: null, standings: [] }),
    },
  };
}

function botGame(moves: readonly string[]): GameSession {
  return {
    ...newGameSession({ id: 'g1', creator: 'alice', position: 'fixture:0' }),
    mode: 'vs-bot',
    status: 'active',
    black: { kind: 'bot', person: '' },
    turn: moves.length % 2 === 0 ? 'white' : 'black',
    fen: `fixture:${moves.length}`,
    moves: moves.map((uci) => ({ uci, san: uci.toUpperCase() })),
  };
}

type CompanionLoad = 'loaded' | 'still loading' | 'failed to load' | 'none';

function paintedScreen() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

function presentationLoading(
  companion: GameCompanion,
  load: CompanionLoad
): GamePresentation<JSX.Element> {
  const { companion: _unused, ...unaccompanied } = presentationWith(companion);
  if (load === 'none') return unaccompanied;
  if (load === 'still loading')
    return {
      ...unaccompanied,
      companion: () => new Promise<GameCompanion>(() => undefined),
    };
  if (load === 'failed to load')
    return {
      ...unaccompanied,
      companion: () => Promise.reject(new Error('offline')),
    };
  return presentationWith(companion);
}

async function accompanied(
  initial: GameSession,
  opinions: Opinions = {},
  load: CompanionLoad = 'loaded',
  screen?: FramePort
) {
  const { companion, asked, searched } = companionFixture(opinions);
  const harness = createHarnessClock();
  const [current, setCurrent] = createSignal(initial);
  const model: Pick<GameSessionFrameModel, 'current' | 'mySide'> = {
    current,
    mySide: () => 'white',
  };
  let shown: Accessor<FrameCompanion | null> = () => null;
  let pointed = (): string | null => null;
  function Probe(): JSX.Element {
    const live = useLiveCompanion(model);
    shown = live.companion;
    pointed = live.pointed;
    return null;
  }
  const games = createTurnGames([{ rules, capabilities: {} }]);
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers} frame={screen}>
      <TurnGamesProvider
        rules={games}
        presentations={[presentationLoading(companion, load)]}
      >
        <Probe />
      </TurnGamesProvider>
    </ClockProvider>
  ));
  flush();
  for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  flush();
  return {
    asked: () => asked,
    searched: () => searched,
    line: () => present(present(shown(), 'the companion').line, 'what it says'),
    companion: () => present(shown(), 'the companion'),
    shown: () => shown(),
    pointed: () => pointed(),
    play: (...moves: readonly string[]) => {
      setCurrent(botGame(moves));
      flush();
      for (const ms of [1000, 10, 10, 10]) harness.clock.advance(ms);
      flush();
    },
    to: (game: GameSession) => {
      setCurrent(game);
      flush();
    },
    settle: () => {
      for (const ms of [1000, 10, 10, 10]) harness.clock.advance(ms);
      flush();
    },
  };
}

const QUIET = 'bring your pieces out';

describe('the companion in a game against a bot', () => {
  test('greets, then settles into what to aim for, shown without being announced', async () => {
    const live = await accompanied(botGame([]));
    expect(live.line()).toMatchObject({ message: 'hello', mood: 'pleased' });
    live.to(botGame(['a']));
    expect(live.line().message).toBe('hello');
    live.settle();
    expect(live.line()).toMatchObject({
      message: QUIET,
      hushed: true,
      prompt: { query: { concept: 'observing' } },
    });
    expect(live.line().move).toBeUndefined();
  });

  test('speaks up for a move that matters, until the next move is made', async () => {
    const live = await accompanied(botGame([]), {
      remarks: { C: [slip('that loses the knight', { tone: 'guide' })] },
      grades: { C: 'mistake' },
    });
    live.play('a', 'b', 'c');
    expect(live.line()).toMatchObject({
      message: 'that loses the knight',
      mood: 'concerned',
      move: { label: 'C', grade: 'mistake' },
    });
    live.play('a', 'b', 'c', 'd');
    expect(live.line().message).toBe('that loses the knight');
    live.play('a', 'b', 'c', 'd', 'e', 'f', 'g');
    expect(live.line().message).toBe(QUIET);
  });

  test('has something kind to say about the answer to a slip, once a game', async () => {
    const live = await accompanied(botGame([]), {
      remarks: { A: [slip('one')], E: [slip('two')] },
      grades: { A: 'mistake', E: 'mistake' },
    });
    live.play('a');
    live.play('a', 'b', 'c');
    expect(live.line()).toMatchObject({ mood: 'pleased' });
    expect(live.line().message).toContain(
      'Nice recovery. Back on steady ground.'
    );
    live.play('a', 'b', 'c', 'd', 'e');
    expect(live.line().message).toBe('two');
    live.play('a', 'b', 'c', 'd', 'e', 'f', 'g');
    expect(live.line().message).toBe(QUIET);
  });

  test('a danger on the board is said before anything else', async () => {
    const live = await accompanied(botGame(['a']), {
      dangers: [remark('mind your queen', { mood: 'alarmed' })],
      remarks: { B: [remark('they slipped', { minimumTurns: 1 })] },
    });
    live.play('a', 'b');
    expect(live.line()).toMatchObject({
      message: 'mind your queen',
      mood: 'alarmed',
    });
  });
});

describe('a game against a bot whose game has no companion of its own', () => {
  test('leaves public guidance to the board and never offers private hints', async () => {
    const live = await accompanied(botGame([]), {}, 'none');
    expect(live.shown()).toBeNull();
    live.to({ ...botGame(['a']), turn: 'black' });
    expect(live.shown()).toBeNull();
    expect(live.asked()).toHaveLength(0);
  });

  test('is absent between people', async () => {
    const live = await accompanied(
      {
        ...botGame([]),
        mode: 'vs-human',
        black: { kind: 'person', person: 'bob' },
      },
      {},
      'none'
    );
    expect(live.shown()).toBeNull();
  });
});

describe('asking the companion in a game against a bot', () => {
  test('a hint leads up to the move a step at a time, and is gone with the position', async () => {
    const live = await accompanied(botGame(['a', 'b']));
    const steps: string[] = [];
    for (const _step of [1, 2, 3]) {
      expect(live.pointed()).toBeNull();
      expect(live.companion().canHint).toBe(true);
      live.companion().onHint();
      flush();
      steps.push(live.line().message);
    }
    expect(steps).toEqual(['look for it', 'look here', 'play this']);
    expect(live.pointed()).toBe('best');
    expect(live.companion().canHint).toBe(false);
    live.to(botGame(['a', 'b', 'c']));
    expect(live.pointed()).toBeNull();
  });

  test('finding the move from a hint is noticed', async () => {
    const live = await accompanied(botGame(['a', 'b']));
    live.settle();
    live.companion().onHint();
    flush();
    live.play('a', 'b', 'best');
    expect(live.line().message).toContain("That's the one. Nicely spotted.");
  });

  test('a game between people has no companion', async () => {
    const live = await accompanied({
      ...botGame(['a']),
      mode: 'vs-human',
      black: { kind: 'person', person: 'bob' },
    });
    expect(live.shown()).toBeNull();
  });
});

describe('the first tap on the hint', () => {
  // regression: hint-searched-before-the-tap-showed
  test('a tap on the hint is shown before the move is searched for', async () => {
    const screen = paintedScreen();
    const live = await accompanied(
      botGame(['a', 'b']),
      {},
      'loaded',
      screen.port
    );
    live.settle();
    live.companion().onHint();
    flush();
    expect(live.line()).toMatchObject({ message: QUIET, mood: 'thinking' });
    live.companion().onHint();
    flush();
    expect(live.searched()).toEqual([]);
    screen.paint();
    live.settle();
    expect(live.searched()).toEqual(['fixture:2']);
    expect(live.line().message).toBe('look for it');
  });

  test('gives up a search when the position moves on before it starts', async () => {
    const screen = paintedScreen();
    const live = await accompanied(
      botGame(['a', 'b']),
      {},
      'loaded',
      screen.port
    );
    live.companion().onHint();
    flush();
    live.to(botGame(['a', 'b', 'c']));
    screen.paint();
    live.settle();
    expect(live.searched()).toEqual([]);
    expect(live.pointed()).toBeNull();
  });
});

describe('a companion that is not ready yet', () => {
  // regression: game-actions-shift-when-companion-arrives
  test('holds the hint in its place, unable to be asked, while it loads', async () => {
    const live = await accompanied(botGame([]), {}, 'still loading');
    expect(live.shown()).toMatchObject({ line: null, canHint: false });
    live.to(botGame(['a']));
    live.settle();
    expect(live.shown()).toMatchObject({ line: null, canHint: false });
  });

  test('gives the place up when it cannot be loaded', async () => {
    const live = await accompanied(botGame([]), {}, 'failed to load');
    expect(live.shown()).toBeNull();
  });
});
