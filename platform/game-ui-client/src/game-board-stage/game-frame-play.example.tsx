import { GameActionBar } from '@platform/game-ui-client/game-action-bar';
import { GameBoardStage } from '@platform/game-ui-client/game-board-stage';
import type { GamePlayerState } from '@platform/game-ui-client/game-player-parts';
import {
  GAME_PLAYER_CHIP_AVATAR_SIZE,
  GamePlayerChip,
  GamePlayerRail,
} from '@platform/game-ui-client/game-player-rail';
import { GameTurnPill } from '@platform/game-ui-client/game-turn-pill';
import {
  GameWatcherCount,
  GameWatchingFooter,
} from '@platform/game-ui-client/game-watching';
import { Avatar } from '@platform/ui-client/avatar';
import { Badge } from '@platform/ui-client/badge';
import { Button } from '@platform/ui-client/button';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { ExampleSection } from '@platform/ui-client/fixtures/example-section';
import { StackHorizontal, StackVertical } from '@platform/ui-client/stack';
import type { JSX } from '@solidjs/web';
import { createSignal, For } from 'solid-js';
import {
  type ExampleSeat,
  exampleAvatar,
  exampleSeats,
} from '../../storybook/fixtures/game-frame-example-data';

import { ScreenExampleBoard } from '../../storybook/fixtures/screen-example-game';

const OUT: GamePlayerState = { kind: 'out', label: 'Out' };
const RECONNECTING: GamePlayerState = {
  kind: 'reconnecting',
  label: 'Reconnecting',
};

function stateOf(index: number): GamePlayerState | null {
  if (index === 2) return OUT;
  if (index === 3) return RECONNECTING;
  return null;
}

function Rail(props: { seats: readonly ExampleSeat[] }): JSX.Element {
  return (
    <div class="box w-full" style={{ container: 'game-column / inline-size' }}>
      <GamePlayerRail aria-label="Players">
        <GamePlayerChip
          name="You"
          avatar={<Avatar you size={GAME_PLAYER_CHIP_AVATAR_SIZE} />}
          swatch={{ color: 'player1', mark: '●' }}
          stat={{ label: 'Score', value: '18' }}
        />
        <For each={props.seats}>
          {(seat, index) => (
            <GamePlayerChip
              name={seat.name}
              avatar={exampleAvatar(seat, GAME_PLAYER_CHIP_AVATAR_SIZE)}
              swatch={seat.look}
              stat={{ label: 'Score', value: seat.score }}
              state={stateOf(index())}
              tags={index() === 0 ? <Badge label="Passed" /> : undefined}
              active={index() === 1}
              onPress={() => undefined}
            />
          )}
        </For>
      </GamePlayerRail>
    </div>
  );
}

function Layouts(): JSX.Element {
  return (
    <>
      <ExampleSection title="Two players">
        <GameBoardStage
          information={<GameTurnPill emphasis="yours" title="Your turn." />}
          players={<Rail seats={exampleSeats(1)} />}
        >
          <ScreenExampleBoard />
        </GameBoardStage>
      </ExampleSection>
      <ExampleSection title="Four players: active, Out">
        <Rail seats={exampleSeats(3)} />
      </ExampleSection>
      <ExampleSection title="Eight players: active, Out, Reconnecting, long names">
        <GameBoardStage
          information={<GameTurnPill title="Stockfish to move." />}
          players={<Rail seats={exampleSeats(7)} />}
        >
          <ScreenExampleBoard />
        </GameBoardStage>
      </ExampleSection>
      <ExampleSection title="Solo: the board and the turn only">
        <GameBoardStage information={<GameTurnPill title="12 moves left." />}>
          <ScreenExampleBoard />
        </GameBoardStage>
      </ExampleSection>
    </>
  );
}

function Pills(): JSX.Element {
  return (
    <ExampleSection title="Turn pill: yours, neutral, outcome tones">
      <StackVertical gap="sm">
        <GameTurnPill
          emphasis="yours"
          title="Your turn."
          detail="Place a wall or move."
        />
        <GameTurnPill title="Erin to move." />
        <GameTurnPill tone="success" title="Ready to start." />
        <GameTurnPill
          tone="warning"
          title="Your clock is low."
          emphasis="yours"
        />
      </StackVertical>
    </ExampleSection>
  );
}

function Actions(): JSX.Element {
  const [tool, setTool] = createSignal('move');
  const toolItem = (id: string, label: string) => ({
    id,
    label,
    testId: `example-mode-${id}`,
    onPress: () => setTool(id),
    pressed: tool() === id,
  });
  return (
    <ExampleSection title="Action bar: tools with one pressed, a primary step">
      <GameActionBar
        aria-label="Actions"
        items={[
          toolItem('move', 'Move'),
          toolItem('h', 'Horizontal wall'),
          toolItem('v', 'Vertical wall'),
          {
            id: 'pass',
            label: 'Pass',
            testId: 'example-pass',
            onPress: () => undefined,
            emphasis: 'primary',
          },
        ]}
      >
        <Button title="Resign" intent="neutral" variant="outline" />
      </GameActionBar>
    </ExampleSection>
  );
}

function Watching(): JSX.Element {
  return (
    <ExampleSection title="Watching: the footer and the watcher count">
      <StackHorizontal gap="sm" align="center">
        <GameWatcherCount value={12_400} label="12,400 watching" />
      </StackHorizontal>
      <GameWatchingFooter
        title="You're watching"
        detail="Moves appear as they are played."
        action={<Button title="Sit here" size="sm" />}
      />
    </ExampleSection>
  );
}

export default function GameFramePlayExample(): JSX.Element {
  return (
    <ExampleRoot>
      <Layouts />
      <Pills />
      <Actions />
      <Watching />
    </ExampleRoot>
  );
}
