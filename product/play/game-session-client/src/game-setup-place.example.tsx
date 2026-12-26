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
  playSeat,
  setup,
  status,
} from './game-frame-story.example';

export function GameSetupPlace(props: {
  readonly title: string;
  readonly gameId: string;
  readonly goal: string;
  readonly setupBoard: JSX.Element;
  readonly complete?: boolean | undefined;
  readonly onRandomSetup: () => Promise<void>;
  readonly onChooseSetup?: (() => Promise<void>) | undefined;
}): JSX.Element {
  return (
    <FrameStory
      mode="vs-bot"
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
          lineup: 'First side: avery. Second side: Bot (medium).',
          description: 'The players are choosing their private setups.',
          plainTurn: false,
          actor: 'viewer',
        }),
        table: {
          shape: 'strip',
          near: playSeat(AVERY, { choosing: true, deciding: true }),
          others: [playSeat(BOT, { committed: true })],
        },
        play: { ...FRAME_NO_PLAY, canCancel: true },
        get playSetup() {
          return {
            showBoard: true,
            choosing: true,
            complete: props.complete ?? true,
            ready: false,
            allReady: false,
            locked: false,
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
