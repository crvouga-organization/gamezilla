import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  GameReplayScreenView,
  type GameReplayScreenViewProps,
} from '@product/game-session-client/game-replay-screen-view';
import { useCompanionReview } from '@product/game-session-client/use-companion-review';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function useFixtureReview(seek: (ply: number) => void) {
  return useCompanionReview(
    () => ({
      total: 3,
      summary: { message: 'Review', mood: 'calm' },
      analysis: {
        viewer: null,
        moves: ['A', 'B', 'C'].map((action, index) => ({
          action,
          label: action,
          before: `fixture:${index}`,
          after: `fixture:${index + 1}`,
        })),
        rules: {
          initial: () => 'fixture:0',
          legal: () => [],
          play: () => null,
        },
        game: {
          canFlip: true,
          Board: (props) => (
            <>
              <Narrative purpose="metadata">{props.position}</Narrative>
              <Narrative purpose="metadata">
                {props.orientation} perspective
              </Narrative>
            </>
          ),
          sideLabel: (side) => side,
          endingDescription: (reason) => reason,
        },
        suggest: () => null,
      },
      verdicts: [
        {
          ply: 1,
          side: 'white',
          label: 'A',
          grade: 'mistake',
          firstSeatShare: 0.25,
          score: '-1',
          accuracy: 60,
          message: 'Try B.',
          mood: 'calm',
          remarks: [],
          better: { action: 'B', label: 'B', reason: 'Block the threat.' },
        },
      ],
    }),
    () => 'fixture',
    () => [
      { side: 'white', name: 'Alice', you: true },
      { side: 'black', name: 'Bob', you: false },
    ],
    seek
  );
}

export function mountScreen(
  options: {
    withReview?: boolean;
    onExplore?: () => void;
    players?: GameReplayScreenViewProps['players'];
    seatStat?: GameReplayScreenViewProps['seatStat'];
  } = {}
) {
  const [bookmark, setBookmark] =
    createSignal<GameReplayScreenViewProps['bookmark']>(undefined);
  const [time, replaceClock] = createSignal(createHarnessClock());
  const [endedAt, end] = createSignal<string | null>(null);
  const [ply, seek] = createSignal(0);
  renderWithI18n(() => {
    const companion = useFixtureReview(seek);
    return (
      <ClockProvider clock={time().clock} timers={time().timers}>
        <TaskContext scope="task" viewport={{ width: 375, height: 667 }}>
          <GameReplayScreenView
            bookmark={bookmark()}
            onExplore={options.onExplore}
            reportOpen={false}
            review={options.withReview ? companion.review() : null}
            players={options.players ?? []}
            seatStat={options.seatStat}
            outcome={null}
            endedAt={endedAt()}
            ply={ply()}
            moves={[{ label: 'A' }, { label: 'B' }, { label: 'C' }]}
            moveHeading=""
            position={`fixture:${ply()}`}
            board={null}
            onSeek={companion.seek}
            onBack={() => undefined}
          />
        </TaskContext>
      </ClockProvider>
    );
  });
  const click = (id: string) => {
    fireEvent.click(screen.getByTestId(id));
    flush();
  };
  const tick = () => {
    time().clock.advance(1200);
    flush();
  };
  return { click, tick, ply, replaceClock, end, setBookmark };
}
