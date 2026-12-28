import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { GameSetupModeContext } from '@product/spaces-client/game-setup-mode';
import type { JSX } from '@solidjs/web';
import { fn } from 'storybook/test';
import { FrameStory } from './game-frame-board.example';
import { FRAME_NO_PLAY } from './game-frame-empty';
import {
  AVERY,
  BOT,
  frameArgs,
  JORDAN,
  playSeat,
  setup,
  status,
} from './game-frame-story.example';

type SetupPlaceProps = {
  readonly title: string;
  readonly gameId: string;
  readonly goal: string;
  readonly sideLabel: (side: GameSide) => string;
  readonly bot: boolean;
  readonly locked: boolean;
  readonly setupBoard: JSX.Element;
  readonly complete?: boolean | undefined;
  readonly onRandomSetup: () => Promise<void>;
  readonly onChooseSetup?: (() => Promise<void>) | undefined;
};

function setupTable(props: SetupPlaceProps) {
  const player = (seat: typeof AVERY) => ({
    ...seat,
    privateSetup: true,
    participant: { gameId: props.gameId, side: seat.side },
    sideLabel: props.sideLabel(seat.side),
  });
  return {
    shape: 'strip' as const,
    near: playSeat(player(AVERY), {
      choosing: !props.locked,
      deciding: !props.locked,
      committed: props.locked,
    }),
    others: [
      playSeat(player(props.bot ? BOT : JORDAN), {
        committed: props.bot,
        choosing: !props.bot,
      }),
    ],
  };
}

export function GameSetupPlace(props: SetupPlaceProps): JSX.Element {
  return (
    <FrameStory
      mode={props.bot ? 'vs-bot' : 'vs-human'}
      gameId={props.gameId}
      session={frameArgs()}
      changes={{
        get title() {
          return props.title;
        },
        get goal() {
          return props.goal;
        },
        phase: 'active',
        viewerSide: 'white',
        status: status({
          lineup: props.bot
            ? 'First side: avery. Second side: Bot (medium).'
            : 'First side: avery. Second side: jordan_plays.',
          description: 'The players are choosing their private setups.',
          plainTurn: false,
          actor: 'viewer',
        }),
        get table() {
          return setupTable(props);
        },
        play: { ...FRAME_NO_PLAY, canCancel: true },
        get playSetup() {
          return {
            showBoard: true,
            choosing: !props.locked,
            complete: props.complete ?? true,
            ready: props.locked,
            allReady: false,
            locked: props.locked,
            manyPlayers: false,
          };
        },
        get setupBoard() {
          return props.setupBoard;
        },
        onRandomSetup: props.onRandomSetup,
        onChooseSetup: props.onChooseSetup ?? fn(() => Promise.resolve()),
      }}
    />
  );
}

type ArenaSetupProps = {
  gameId: string;
  title: string;
  goal: string;
  options: readonly GameOptionGroup<JSX.Element>[];
  position: string;
  choose: (choice: string) => void;
  variants?: {
    segments: readonly { key: string; label: string; players: number }[];
    sides: readonly GameSide[];
    local: boolean;
    onSelect: (key: string) => void;
  };
};

export function ArenaSetup(props: ArenaSetupProps) {
  const session = frameArgs();
  return (
    <GameSetupModeContext
      value={{
        gameName: props.title,
        get segments() {
          return props.variants?.segments ?? [];
        },
        get selected() {
          return props.gameId;
        },
        get onSelect() {
          return props.variants?.onSelect;
        },
      }}
    >
      <FrameStory
        gameId={props.gameId}
        session={session}
        changes={{
          title: props.title,
          get goal() {
            return props.goal;
          },
          get sides() {
            return props.variants?.sides ?? session.sides;
          },
          get entry() {
            return {
              clock: false,
              local: props.variants?.local ?? true,
              levels: [],
            };
          },
          get setup() {
            return setup([], {
              options: {
                groups: props.options,
                players: null,
                clock: null,
                position: props.position,
                editable: true,
              },
            });
          },
          onChoose: async (input) => {
            if (input.operation === 'rules') props.choose(input.choice);
          },
        }}
      />
    </GameSetupModeContext>
  );
}
