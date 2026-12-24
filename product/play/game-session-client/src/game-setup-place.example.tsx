import type { JSX } from '@solidjs/web';
import { fn } from 'storybook/test';
import { FrameStory } from './game-frame-board.example';
import { FRAME_NO_PLAY } from './game-frame-empty';
import {
  AVERY,
  BOT,
  frameArgs,
  playSeat,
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
