import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type {
  CompanionRemark,
  CompanionSuggestion,
  GameCompanion,
  MoveGrade,
  ReviewRequest,
} from '@platform/turn-game-shared/game-companion';
import { boardOnly, fixedPlayers } from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { useLiveCompanion } from '@product/game-session-client/use-live-companion';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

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
  readonly hint?: CompanionSuggestion | null;
  readonly searchHint?: GameCompanion['searchHint'];
};

export const HINT: CompanionSuggestion = {
  action: 'best',
  label: 'BEST',
  steps: [
    { message: 'look for it', cells: ['a1', 'a2', 'b1', 'b2'] },
    { message: 'look here', cells: ['a1'] },
    { message: 'play this', cells: ['a1', 'c1'] },
  ],
};

export function remark(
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

export function slip(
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
      return opinions.hint === undefined ? HINT : opinions.hint;
    },
    ...(opinions.searchHint ? { searchHint: opinions.searchHint } : {}),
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

export function botGame(moves: readonly string[]): GameSession {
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

export function rewound(revision: number, ...moves: string[]): GameSession {
  return {
    ...botGame(moves),
    rewound: true,
    revision: revision + moves.length,
  };
}

type CompanionLoad =
  | 'loaded'
  | 'still loading'
  | 'failed at first'
  | 'failed to load'
  | 'none';

type Surroundings = {
  readonly load?: CompanionLoad;
  readonly screen?: FramePort;
  readonly hand?: string;
};

export async function paintedScreen(game = botGame(['a', 'b'])) {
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
    live: await accompanied(game, {}, { screen: port }),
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
  if (load === 'failed at first') {
    let tries = 0;
    return {
      ...unaccompanied,
      companion: () => {
        tries += 1;
        return tries === 1
          ? Promise.reject(new Error('offline'))
          : Promise.resolve(companion);
      },
    };
  }
  if (load === 'failed to load')
    return {
      ...unaccompanied,
      companion: () => Promise.reject(new Error('offline')),
    };
  return presentationWith(companion);
}

function companionStorage() {
  const storage = new KvImplInMemory();
  const memory = async () =>
    (await storage.get(asKeyword('companion/memory')))?.[
      asKeyword('companion/value')
    ];
  return { storage, memory };
}

function playing({
  clock,
  shown,
  show,
  deal,
}: {
  readonly clock: ReturnType<typeof createHarnessClock>['clock'];
  readonly shown: ReturnType<typeof useLiveCompanion>['companion'];
  readonly show: (game: GameSession) => void;
  readonly deal: (hand: string | null) => void;
}) {
  const companion = () => present(shown(), 'the companion');
  const to = (game: GameSession) => {
    show(game);
    flush();
  };
  const settle = () => {
    for (const ms of [1000, 10, 10, 10]) clock.advance(ms);
    flush();
  };
  return {
    companion,
    to,
    settle,
    hold: (next: string | null) => {
      deal(next);
      flush();
    },
    ask: () => {
      companion().onHint();
      flush();
    },
    advance: (ms: number) => {
      clock.advance(ms);
      flush();
    },
    line: () => present(companion().line, 'what it says'),
    play: (...moves: readonly string[]) => {
      to(botGame(moves));
      settle();
    },
  };
}

export async function accompanied(
  initial: GameSession,
  opinions: Opinions = {},
  { load = 'loaded', screen, hand }: Surroundings = {}
) {
  const { companion: guide, asked, searched } = companionFixture(opinions);
  const harness = createHarnessClock();
  const { storage, memory } = companionStorage();
  const [current, setCurrent] = createSignal(initial);
  const [ownHand, setHand] = createSignal<string | null>(hand ?? null);
  let live: ReturnType<typeof useLiveCompanion> | undefined;
  function Probe(): JSX.Element {
    live = useLiveCompanion({ current, ownHand, mySide: () => 'white' }, () =>
      rules.moves(
        current().fen,
        '',
        current().moves.map((move) => move.uci)
      )
    );
    return null;
  }
  const games = createTurnGames([{ rules, capabilities: {} }]);
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers} frame={screen}>
      <TurnGamesProvider
        rules={games}
        presentations={[presentationLoading(guide, load)]}
      >
        <KvProvider value={storage}>
          <Probe />
        </KvProvider>
      </TurnGamesProvider>
    </ClockProvider>
  ));
  flush();
  await memory();
  flush();
  const { companion: shown, pointed, marks } = present(live, 'live companion');
  return {
    ...playing({
      clock: harness.clock,
      shown,
      show: (game) => {
        setCurrent(game);
      },
      deal: (next) => {
        setHand(next);
      },
    }),
    memory,
    shown,
    pointed,
    marks,
    asked: () => asked,
    searched: () => searched,
  };
}

export const QUIET = 'bring your pieces out';
