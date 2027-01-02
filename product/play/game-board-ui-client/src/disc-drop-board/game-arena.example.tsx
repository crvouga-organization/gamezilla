import { useClock } from '@platform/clock-client/solid';
import { Badge } from '@platform/ui-client/badge';
import { Button } from '@platform/ui-client/button';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { ScreenIntro } from '@platform/ui-client/screen-intro';
import { StackVertical } from '@platform/ui-client/stack';
import { CellGridBoard } from '@product/game-board-ui-client/cell-grid-board';
import { GameDisclosure } from '@product/game-board-ui-client/game-disclosure';
import { GameBoardStage } from '@product/game-ui-client/game-board-stage';
import { GameChoiceGrid } from '@product/game-ui-client/game-choice-grid';
import { GameClock } from '@product/game-ui-client/game-clock';
import { GameCommand, MoveRecord } from '@product/game-ui-client/game-command';
import { GameCountdown } from '@product/game-ui-client/game-countdown';
import {
  GamePlayerChip,
  GamePlayerRail,
} from '@product/game-ui-client/game-player-rail';
import { GameLayout, GameScreen } from '@product/game-ui-client/game-screen';
import { GameSearchStage } from '@product/game-ui-client/game-search-stage';
import { GameActions, GameSection } from '@product/game-ui-client/game-section';
import {
  GameBoardSurface,
  GameBoardTemplate,
} from '@product/game-ui-client/game-session-layout';
import { GameStat } from '@product/game-ui-client/game-stat';
import { GameTurnPill } from '@product/game-ui-client/game-turn-pill';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { DiscDropBoardExample } from '../../storybook/fixtures/disc-drop-board-example';

const PACES = [
  { value: 'short', title: '2 min', detail: 'Quick round' },
  { value: 'medium', title: '5 min', detail: 'Find your rhythm' },
  { value: 'long', title: '10 min', detail: 'Take your time' },
];

function ArenaOpponent(): JSX.Element {
  return (
    <GamePlayerChip
      name="Atlas"
      tags={<Badge intent="neutral" label="Rival" />}
      trailing={<GameClock label="Atlas" value="5:00" />}
    />
  );
}

function ArenaPlayers(): JSX.Element {
  return (
    <GamePlayerRail aria-label="Players">
      <ArenaOwnPlayer />
      <ArenaOpponent />
    </GamePlayerRail>
  );
}

function PaceChooser(props: {
  pace: string;
  onPace: (pace: string) => void;
  onFind: () => void;
  onStart: () => void;
}): JSX.Element {
  return (
    <GameSection
      title="Choose your pace"
      description="Fast and focused or time to explore."
    >
      <GameChoiceGrid
        label="Round length"
        choices={PACES}
        value={props.pace}
        onChange={props.onPace}
      />
      <GameActions>
        <GameCommand
          intent="find-rival"
          label="Find a rival"
          run={() => {
            props.onFind();
            return Promise.resolve();
          }}
        />
        <GameCommand
          intent="start"
          label="Start round"
          run={() => {
            props.onStart();
            return Promise.resolve();
          }}
        />
      </GameActions>
      <GameDisclosure title="Round options">
        <p>Extra choices stay here, without opening a dialog.</p>
      </GameDisclosure>
    </GameSection>
  );
}

function SearchingState(props: { onStop: () => void }): JSX.Element {
  return (
    <StackVertical gap="md">
      <GameSearchStage
        motif="discs"
        title="Finding a rival"
        description="Looking for a round at your chosen pace."
        elapsed="0 seconds"
      />
      <GameActions>
        <Button
          title="Stop searching"
          variant="outline"
          onClick={props.onStop}
        />
      </GameActions>
    </StackVertical>
  );
}

function ArenaOwnPlayer(): JSX.Element {
  return (
    <GamePlayerChip
      name="Nova"
      active
      nameTag={<Badge intent="neutral" label="You" />}
      tags={<Badge intent="success" label="Ready" />}
      trailing={<GameClock label="Nova" value="5:00" active />}
    />
  );
}

type GameArenaExampleProps = {
  boardInteractive?: boolean;
  searching?: boolean;
  onSearchingChange?: (searching: boolean) => void;
  transitions?: 'square' | 'rectangular';
};

function ArenaStage(props: GameArenaExampleProps): JSX.Element {
  const clock = useClock();
  const [pace, setPace] = createSignal('medium');
  const [localSearching, setLocalSearching] = createSignal(false);
  const searching = (): boolean => props.searching ?? localSearching();
  const setSearching = (value: boolean): void => {
    setLocalSearching(value);
    props.onSearchingChange?.(value);
  };
  const [deadline, setDeadline] = createSignal<number | null>(null);
  return (
    <ExampleRoot>
      <ScreenIntro title="Orbit Rally" subtitle="Play a round together." />
      <GameLayout
        aside={
          <GameSection title="Your progress">
            <GameStat label="Rating" value="1,240" detail="12 rounds played" />
          </GameSection>
        }
      >
        <GameBoardStage
          players={<ArenaPlayers />}
          information={
            <GameTurnPill
              emphasis="yours"
              title="Your turn."
              trailing={
                <GameCountdown
                  label="Make your first move"
                  deadline={deadline()}
                />
              }
            />
          }
        >
          <DiscDropBoardExample interactive={props.boardInteractive ?? true} />
        </GameBoardStage>
        <Show
          when={searching()}
          fallback={
            <PaceChooser
              pace={pace()}
              onPace={setPace}
              onFind={() => setSearching(true)}
              onStart={() => setDeadline(clock.now() + 30_000)}
            />
          }
        >
          <SearchingState onStop={() => setSearching(false)} />
        </Show>
      </GameLayout>
    </ExampleRoot>
  );
}

const turns = Array.from({ length: 60 }, (_, index) => ({
  ply: index + 1,
  label: String((index % 4) + 1),
  accessibleName: `Move ${index + 1}`,
}));

function SquarePosition() {
  const labels = ['1', '2', '3', '4', '5'];
  return (
    <CellGridBoard
      fill
      testId="arena-square"
      label="Square grid"
      columnLabels={labels}
      rowLabels={labels}
      boardTheme="checkered"
      cells={Array.from({ length: 25 }, (_, index) => ({
        id: String(index),
        label: `Square ${index + 1}`,
        enabled: false,
        tone: 'open' as const,
        glyph: index === 2 ? '◆' : index === 22 ? '●' : '',
      }))}
    />
  );
}

const steps = [
  'Change turn',
  'Show error',
  'Clear status',
  'Review',
  'Return to game',
  'Finish game',
  'Play again',
] as const;

function changingStatus(step: number, ply: number) {
  if (step === 3) return null;
  if (step === 4) return `Reviewing move ${ply}`;
  if (step === 6) return 'You won';
  if (step === 2)
    return 'Your move could not be saved. Check your connection before trying again. Your clock is paused and your opponent has been notified.';
  return step === 1 ? 'Atlas to move' : 'Your turn';
}

function TransitionSurface(props: {
  square: boolean;
  step: number;
  reviewing: boolean;
  finished: boolean;
  previous: () => void;
}): JSX.Element {
  return (
    <GameBoardSurface
      viewportFit={props.square ? 'square' : undefined}
      players={
        <GamePlayerRail aria-label="Players">
          <GamePlayerChip
            name="You"
            active={props.step === 0}
            trailing={
              <GameClock
                label="You"
                value={props.step === 0 ? '10:00' : '9:59'}
              />
            }
          />
          <GamePlayerChip
            name={props.step === 1 ? 'Atlas the patient strategist' : 'Atlas'}
            active={props.step === 1}
            trailing={
              <Show when={props.step > 0}>
                <GameClock label="Atlas" low value="0:08" />
              </Show>
            }
          />
        </GamePlayerRail>
      }
      tools={
        <Show when={props.reviewing}>
          <Button title="Previous move" onClick={props.previous} />
        </Show>
      }
    >
      <Show
        when={props.square}
        fallback={
          <DiscDropBoardExample
            interactive={!props.reviewing && !props.finished}
          />
        }
      >
        <SquarePosition />
      </Show>
    </GameBoardSurface>
  );
}

function BoardTransitions(props: { square: boolean }): JSX.Element {
  const [step, setStep] = createSignal(0);
  const [ply, setPly] = createSignal(30);
  const reviewing = () => step() === 4;
  const finished = () => step() === 6;
  return (
    <ExampleRoot bounded>
      <GameScreen
        screenId={
          reviewing() ? 'game-session-stage-moves' : 'board-transitions'
        }
        title={
          reviewing() ? 'Moves' : props.square ? 'Square grid' : 'Drop four'
        }
        facts={reviewing() ? undefined : 'Practice'}
      >
        <GameBoardTemplate
          activity="play"
          seatCount={2}
          status={changingStatus(step(), ply())}
          notices={
            <Show when={step() === 2}>
              <p role="alert">Connection lost</p>
            </Show>
          }
          history={
            <Show when={reviewing()}>
              <MoveRecord
                source="session"
                moves={turns}
                current={ply()}
                onSelect={setPly}
              />
            </Show>
          }
          sheet={
            <Show when={finished()}>
              <h2>You won</h2>
            </Show>
          }
          actions={
            <Button
              title={steps[step()] ?? 'Next'}
              dataSet={{ testid: 'advance-stage' }}
              onClick={() => {
                setStep((value) => (value + 1) % steps.length);
                if (step() === 0) setPly(30);
              }}
            />
          }
        >
          <TransitionSurface
            square={props.square}
            step={step()}
            reviewing={reviewing()}
            finished={finished()}
            previous={() => setPly((value) => Math.max(0, value - 1))}
          />
        </GameBoardTemplate>
      </GameScreen>
    </ExampleRoot>
  );
}

export default function GameArenaExample(
  props: GameArenaExampleProps = {}
): JSX.Element {
  return (
    <Show when={props.transitions} fallback={<ArenaStage {...props} />}>
      {(mode) => <BoardTransitions square={mode() === 'square'} />}
    </Show>
  );
}
