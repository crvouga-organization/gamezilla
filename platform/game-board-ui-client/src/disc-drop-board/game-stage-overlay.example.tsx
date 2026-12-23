import { GameBoardStage } from '@platform/game-ui-client/game-board-stage';
import {
  GamePlayerChip,
  GamePlayerRail,
} from '@platform/game-ui-client/game-player-rail';
import {
  GameResultOverlay,
  type GameResultOverlayProps,
} from '@platform/game-ui-client/game-stage-overlay';
import { Button } from '@platform/ui-client/button';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import type { JSX } from '@solidjs/web';
import { DiscDropBoardExample } from '../../storybook/fixtures/disc-drop-board-example';

export type GameStageOverlayExampleProps = {
  tone?: GameResultOverlayProps['tone'];
  onDismiss?: () => void;
  onRematch?: () => void;
};

const WORDS = {
  won: { eyebrow: 'Victory', title: 'You won', caption: 'Four in a row.' },
  lost: { eyebrow: 'Defeat', title: 'Atlas won', caption: 'Four in a row.' },
  drawn: {
    eyebrow: 'Draw',
    title: 'Nobody won',
    caption: 'The board is full.',
  },
  neutral: {
    eyebrow: 'Game over',
    title: 'Atlas won',
    caption: 'By resignation.',
  },
} as const;

function Result(props: GameStageOverlayExampleProps): JSX.Element {
  const tone = () => props.tone ?? 'won';
  return (
    <GameResultOverlay
      tone={tone()}
      {...WORDS[tone()]}
      live
      dismissLabel="Show the board"
      onDismiss={() => props.onDismiss?.()}
      dataSet={{ testid: 'example-result' }}
      actions={
        <Button
          title="Rematch"
          variant="solid"
          size="sm"
          onClick={() => props.onRematch?.()}
        />
      }
    />
  );
}

export default function GameStageOverlayExample(
  props: GameStageOverlayExampleProps
): JSX.Element {
  return (
    <ExampleRoot>
      <GameBoardStage
        players={
          <GamePlayerRail aria-label="Players">
            <GamePlayerChip name="River" />
            <GamePlayerChip name="Atlas" />
          </GamePlayerRail>
        }
        overlay={<Result {...props} />}
      >
        <DiscDropBoardExample interactive={false} />
      </GameBoardStage>
    </ExampleRoot>
  );
}
