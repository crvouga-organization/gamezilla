import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { boardThemePreset } from '@product/chess-board-shared/board-theme';
import type { ComponentProps } from '@solidjs/web';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  BoardMotionProvider,
  createWallMotionEnvironment,
} from '../board-motion-context';
import { ChessBoard } from './index';

function BoardFixture(props: ComponentProps<typeof ChessBoard>) {
  const audio = createInMemoryAudioPlaybackPort();
  const motion = createWallMotionEnvironment();
  return (
    <AudioPlaybackProvider value={audio}>
      <BoardMotionProvider value={motion}>
        <ChessBoard {...props} />
      </BoardMotionProvider>
    </AudioPlaybackProvider>
  );
}
const meta = {
  id: 'product-chessboard',
  title: 'Organisms/Games/Chess/Board',
  render: (args) => <BoardFixture {...args} />,
  component: ChessBoard,
  tags: ['autodocs'],
  args: { size: 320, sound: false, animations: false, showCoordinates: true },
} satisfies Meta<typeof ChessBoard>;
export default meta;
export const Initial: StoryObj<typeof meta> = { tags: ['viewport-responsive'] };
export const BlackOrientation: StoryObj<typeof meta> = {
  args: { orientation: 'black' },
};
export const ReadOnly: StoryObj<typeof meta> = { args: { interactive: false } };
export const Endgame: StoryObj<typeof meta> = {
  args: { fen: '8/8/4k3/8/4K3/8/8/8 w - - 0 1' },
};
export const Promotion: StoryObj<typeof meta> = {
  args: { fen: '7k/P7/8/8/8/8/8/7K w - - 0 1' },
};

export const GesturePlay: StoryObj<typeof meta> = {
  args: { animations: true },
};

export const EmeraldNeoPremoves: StoryObj<typeof meta> = {
  args: {
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 4 4',
    theme: boardThemePreset('emerald'),
    pieceSet: 'neo',
    coordinatePlacement: 'outside-start',
    premoves: true,
    enableUserArrows: true,
    animations: true,
  },
};

export const WalnutClassicArrows: StoryObj<typeof meta> = {
  args: {
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 5',
    theme: boardThemePreset('walnut'),
    pieceSet: 'classic',
    coordinatePlacement: 'inside',
    enableUserArrows: true,
    arrows: [
      { from: 'c4', to: 'f7', color: 'primary' },
      { from: 'f3', to: 'g5', color: 'secondary' },
    ],
  },
};

export const PlanBlackReply: StoryObj<typeof meta> = {
  args: {
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    orientation: 'black',
    premoves: 'black',
    enableUserArrows: true,
    showGuidance: true,
  },
};

export const KeyboardGame: StoryObj<typeof meta> = {
  args: { showGuidance: true, matchInput: true },
};
