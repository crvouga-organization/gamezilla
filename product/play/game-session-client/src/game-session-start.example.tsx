import { GameMenuScreen } from '@product/game-ui-client/game-menu-screen';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';
import { FrameStory } from './game-frame-board.example';
import { FRAME_NO_PLAY } from './game-frame-empty';
import {
  BOT_CHOICES,
  BOT_SEAT,
  FRAME_CONFIGURING,
  HOST_CHOICES,
  HOST_CLOCK_ONLY,
  HOST_SEAT,
  OPEN_SEAT,
} from './game-frame-setup-story.example';
import {
  AVERY,
  FRAME_PLAYING,
  JORDAN,
  playSeat,
  record,
  setup,
  setupSeat,
  status,
} from './game-frame-story.example';
import type { FrameSetupSeat, FrameTable } from './game-frame-view-types';
import type { GameSessionScreenViewProps } from './game-session-screen-view';

export function GameSessionStartExample(props: {
  session: GameSessionScreenViewProps;
}): JSX.Element {
  const [started, setStarted] = createSignal(false);
  const [moves, setMoves] = createSignal<readonly number[]>([]);
  const ownTurn = () => moves().length === 0;
  return (
    <FrameStory
      session={props.session}
      stage={started() ? FRAME_PLAYING : FRAME_CONFIGURING}
      changes={{
        onChoose: async (choice) => {
          await props.session.onChoose(choice);
          if (choice.operation === 'start') setStarted(true);
        },
        get status() {
          return started()
            ? status({
                lineup: 'Red circle: avery. Yellow diamond: jordan_plays.',
                actor: ownTurn() ? 'viewer' : 'none',
                description: ownTurn() ? 'Your turn.' : 'jordan_plays to move.',
              })
            : (FRAME_CONFIGURING.status ?? null);
        },
        get table(): FrameTable {
          return {
            shape: 'strip',
            near: playSeat(AVERY, { deciding: ownTurn() }),
            others: [playSeat(JORDAN, { deciding: !ownTurn() })],
          };
        },
        get record() {
          return record(moves().map((column) => String(column + 1)));
        },
        get board() {
          return (
            <ConnectFourStoryBoard
              moves={moves()}
              interactive={started() && ownTurn()}
              onDrop={(column) => setMoves([column])}
            />
          );
        },
      }}
    />
  );
}

const draft: Partial<GameSessionScreenViewProps> = {
  phase: 'none',
  canCreate: true,
  status: null,
  play: FRAME_NO_PLAY,
  setup: setup([
    { ...HOST_SEAT, ready: false },
    setupSeat(OPEN_SEAT, { choices: HOST_CHOICES }),
  ]),
};

type Page = 'menu' | 'draft' | 'table' | 'play';

function navigationStage(page: Page) {
  if (page === 'draft') return draft;
  if (page === 'play') return FRAME_PLAYING;
  return FRAME_CONFIGURING;
}

const sitting = (
  who: FrameSetupSeat,
  { side, sideLabel, participant }: FrameSetupSeat
): FrameSetupSeat => ({ ...who, side, sideLabel, participant });

export function BotDifficultyExample(props: {
  session: GameSessionScreenViewProps;
}): JSX.Element {
  const [clock, setClock] = createSignal({ minutes: 0, increment: 0 });
  const [difficulty, setDifficulty] = createSignal(BOT_CHOICES.difficulty);
  const [second, setSecond] = createSignal(false);
  const seats = () => {
    const bot = {
      ...BOT_SEAT,
      choices: { ...BOT_CHOICES, difficulty: difficulty() },
    };
    return second()
      ? [sitting(bot, HOST_SEAT), sitting(HOST_SEAT, BOT_SEAT)]
      : [HOST_SEAT, bot];
  };
  const [started, setStarted] = createSignal(false);
  return (
    <FrameStory
      session={props.session}
      mode="vs-bot"
      stage={started() ? FRAME_PLAYING : draft}
      changes={{
        get setup() {
          return setup(seats(), {
            options: { ...HOST_CLOCK_ONLY, clock: clock() },
          });
        },
        onChoose: async (input) => {
          if (input.operation === 'clock')
            setClock({ minutes: input.minutes, increment: input.increment });
          if (input.operation === 'untimed')
            setClock({ minutes: 0, increment: 0 });
          if (input.operation === 'difficulty') setDifficulty(input.difficulty);
          if (input.operation === 'swap') setSecond((before) => !before);
        },
        onStartBots: async () => {
          setStarted(true);
        },
      }}
    />
  );
}

export function FriendsNavigationExample(props: {
  session: GameSessionScreenViewProps;
}): JSX.Element {
  const [page, setPage] = createSignal<Page>('menu');
  return (
    <Show
      when={page() !== 'menu'}
      fallback={
        <GameMenuScreen
          screenId="game-home"
          gameId={games.connectFour}
          title="Connect Four"
          choices={[
            {
              key: 'vs-human',
              title: 'Play with friends',
              caption: 'Invite people in this space',
              destination: 'sharedPlay',
              dataSet: { testid: 'choice-friends' },
              onClick: () => setPage('draft'),
            },
          ]}
        />
      }
    >
      <FrameStory
        session={props.session}
        stage={navigationStage(page())}
        changes={{
          onBack: () => setPage('menu'),
          onChallenge: async (_, settings) => {
            setPage(settings?.local ? 'play' : 'table');
          },
          onChoose: async (choice) => {
            if (choice.operation === 'start') setPage('play');
          },
          record: record([]),
          get board() {
            return (
              <ConnectFourStoryBoard
                moves={[]}
                interactive={false}
                onDrop={() => undefined}
              />
            );
          },
        }}
      />
    </Show>
  );
}
