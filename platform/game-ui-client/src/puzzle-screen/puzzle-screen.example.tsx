import { GameActions } from '@platform/game-ui-client/game-section';
import { GameTurnPill } from '@platform/game-ui-client/game-turn-pill';
import { PuzzleScreen } from '@platform/game-ui-client/puzzle-screen';
import { Button } from '@platform/ui-client/button';
import { ScreenExampleFrame } from '@platform/ui-client/fixtures/screen-example-frame';
import { SegmentedControl } from '@platform/ui-client/segmented-control';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { ScreenExampleBoard } from '../../storybook/fixtures/screen-example-game';

export default function PuzzleScreenExample(): JSX.Element {
  const [step, setStep] = createSignal('1');
  const [message, setMessage] = createSignal('Find the next move');
  return (
    <ScreenExampleFrame>
      <PuzzleScreen
        screenId="example-puzzle"
        header={
          <GameTurnPill
            title={message()}
            detail="Puzzle 128, intermediate"
            live
          />
        }
        timeline={
          <SegmentedControl
            segments={['1', '2', '3'].map((key) => ({
              key,
              label: `Move ${key}`,
            }))}
            selected={step()}
            onSelect={setStep}
          />
        }
        actions={
          <GameActions>
            <Button
              title="Hint"
              variant="outline"
              onClick={() => setMessage('Look at the middle position')}
            />
            <Button
              title="Show solution"
              variant="outline"
              onClick={() => setMessage('Solution shown')}
            />
            <Button
              title="Next puzzle"
              onClick={() => {
                setStep('1');
                setMessage('Find the next move');
              }}
            />
          </GameActions>
        }
      >
        <ScreenExampleBoard />
      </PuzzleScreen>
    </ScreenExampleFrame>
  );
}
