import { afterEach, expect, test } from 'bun:test';
import {
  ContentDailyChallenge,
  LibraryPlayerProvider,
} from '@libs/game-puzzle-client-ts/content-daily-challenge';
import type { ContentPlay } from '@libs/game-puzzle-client-ts/use-content-play';
import type { AttemptLibrary } from '@libs/game-puzzle-shared-ts/attempt-library';
import { platformEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { ContentGameProvider } from '@libs/puzzle-draft-client-ts/game-context';
import { ContentLibraryProvider } from '@libs/puzzle-draft-client-ts/library-context';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { dailyVisibility } from './daily-visibility';
import { packFixture } from './pack-replay-fixture';

afterEach(cleanup);

const game: PuzzleContent = {
  rulesVersion: 1,
  rules: {
    initial: () => ({ accepted: true, state: 'start' }),
    validateDefinition: () => ({ valid: true }),
    validateState: () => ({ valid: true }),
    complete: (_, state) => state === 'done',
    apply: () => ({ accepted: true, state: 'done' }),
  },
};
const gameId = 'puzzle-game';
const editions = platformEditions(gameId, game, [
  {
    id: 'count',
    title: 'Numbers',
    description: '',
    puzzles: ['One', 'Two'].map((title) => ({
      id: title.toLowerCase(),
      title,
      description: '',
      difficulty: 'Easy',
      definition: title,
      witness: [],
    })),
  },
]);

function mountDaily(
  player: ContentPlay,
  play: () => AttemptLibrary,
  visibility?: ReturnType<typeof dailyVisibility>,
  startMs = 86_399_999
) {
  const { clock, timers } = createHarnessClock({ startMs });
  const { data, context } = packFixture(gameId, game, play, () => ({
    ...editions,
    drafts: [],
  }));
  const rules = shippedModerationRules();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} visibility={visibility}>
      <ModerationProvider rules={rules}>
        <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
          <ContentGameProvider value={context}>
            <ContentLibraryProvider value={data}>
              <LibraryPlayerProvider value={player}>
                <ContentDailyChallenge
                  renderPreview={(definition) => (
                    <Observation testId="preview">{definition}</Observation>
                  )}
                />
              </LibraryPlayerProvider>
            </ContentLibraryProvider>
          </ContentGameProvider>
        </TaskContext>
      </ModerationProvider>
    </ClockProvider>
  ));
  flush();
  return clock;
}

test('a standalone daily card rotates its preview and play target at UTC midnight without losing saved credit', () => {
  const [pack, one, two] = editions.revisions;
  if (!pack || !one || !two) throw new Error('missing pack editions');
  const [play, update] = createSignal<AttemptLibrary>({
    attempts: [],
    positions: [],
    completions: [],
  });
  const opened: unknown[] = [];
  const clock = mountDaily(
    {
      allowed: () => true,
      starting: () => null,
      failure: () => null,
      retry: () => undefined,
      play: (edition, source) => opened.push([edition, source]),
    },
    play
  );
  const button = () => screen.getByTestId('content-daily-play');
  const preview = () => screen.getByTestId('preview').textContent;
  expect(preview()).toBe('One');
  update({
    ...play(),
    completions: [
      {
        id: 'completion',
        owner_id: 'me',
        puzzle_id: one.document_id,
        puzzle_revision_id: one.id,
        attempt_id: 'older',
        position_id: 'finish',
        statistics: '{}',
        deleted_at: null,
      },
    ],
  });
  flush();
  expect(button().textContent).toContain('Play again');
  fireEvent.click(button());
  clock.advance(1);
  flush();
  expect(preview()).toBe('Two');
  expect(button().textContent).toContain('Play daily challenge');
  fireEvent.click(button());
  expect(opened).toEqual([
    [one.id, pack.id],
    [two.id, pack.id],
  ]);
  clock.advance(86_400_000);
  flush();
  expect(preview()).toBe('One');
  expect(button().textContent).toContain('Play again');
});

test('after a suspended or closed app skips midnight the pack preview and action use the current UTC date', () => {
  const [pack, one, two] = editions.revisions;
  if (!pack || !one || !two) throw new Error('missing pack editions');
  const visibility = dailyVisibility();
  const opened: unknown[] = [];
  const visit = (now: number) =>
    mountDaily(
      {
        allowed: () => true,
        starting: () => null,
        failure: () => null,
        retry: () => undefined,
        play: (edition, source) => opened.push([edition, source]),
      },
      () => ({ attempts: [], positions: [], completions: [] }),
      visibility,
      now
    );
  const preview = () => screen.getByTestId('preview').textContent;
  const play = () => fireEvent.click(screen.getByTestId('content-daily-play'));
  const clock = visit(86_399_999);
  expect(preview()).toBe('One');
  visibility.set(false);
  clock.reset(86_400_000 * 3 + 1);
  visibility.set(true);
  expect(preview()).toBe('Two');
  play();
  expect(clock.nextDueAt()).toBe(86_400_000 * 4);
  visibility.set(false);
  expect(clock.nextDueAt()).toBeNull();
  cleanup();
  expect(visibility.subscribers()).toBe(0);
  const reopened = visit(86_400_000 * 4);
  expect(reopened.nextDueAt()).toBeNull();
  visibility.set(true);
  expect(preview()).toBe('One');
  play();
  expect(opened).toEqual([
    [two.id, pack.id],
    [one.id, pack.id],
  ]);
});
