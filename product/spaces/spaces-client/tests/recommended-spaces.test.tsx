import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  FeedbackRecorder,
  TaskContext,
  type UiCue,
} from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { writtenText } from '@product/moderation-shared/user-written';
import {
  RecommendedSpaceEntry,
  RecommendedSpacesView,
} from '@product/spaces-client/recommended-spaces-section';
import type { RecommendedSpace } from '@product/spaces-shared/recommended-spaces-query';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function suggestion(
  spaceId: string,
  reason: RecommendedSpace['reason'],
  count: number,
  friends = 0
): RecommendedSpace {
  return {
    spaceId,
    title: writtenText('spaceTitle', spaceId),
    hostId: `host-${spaceId}`,
    hostUsername: writtenText('username', 'morgan'),
    hostAvatarConfig: null,
    participantCount: count,
    friendsInsideCount: friends,
    hostLocationLabel: writtenText('placeName', 'Austin'),
    reason,
    score: 1,
  };
}

const open = suggestion('Library', 'active_now', 0);
const hosted = suggestion('Cafe', 'hosted_by_friend', 1);
const nearby = suggestion('Park', 'nearby_host', 4);
const joined = suggestion('Club', 'friends_inside', 3, 2);
const all = [open, hosted, nearby, joined];

function mount(initial: readonly RecommendedSpace[]) {
  const time = createHarnessClock();
  const [spaces, setSpaces] = createSignal(initial);
  const join = mock((_id: string) => {});
  const retry = mock(() => Promise.resolve());
  const [problem, setProblem] = createSignal<'offline' | 'failed' | 'denied'>();
  const issue = () => {
    const kind = problem();
    return kind && { kind, retry };
  };
  const size = { width: 390, height: 844 };
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <ModerationProvider rules={shippedModerationRules()}>
          <RecommendedSpacesView
            spaces={spaces()}
            onJoinSpace={join}
            problem={issue()}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return {
    container,
    join,
    retry,
    async pass(ms: number) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      time.clock.advance(ms);
      flush();
    },
    problem(next?: 'offline' | 'failed' | 'denied') {
      setProblem(next);
      flush();
    },
    update(next: readonly RecommendedSpace[]) {
      setSpaces(next);
      flush();
    },
  };
}

test.each([390, 1440])(
  'Discover uses native host links and only cues in-app navigation at %i px',
  (width) => {
    const time = createHarnessClock();
    const size = { width, height: 844 };
    const cues: UiCue[] = [];
    const visit = mock((_id: string) => {});
    const space = {
      spaceId: open.spaceId,
      hostId: open.hostId,
      title: 'Library',
      caption: '2 joined',
    };
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content" viewport={size} collection={size}>
          <FeedbackRecorder record={(cue) => cues.push(cue)}>
            <RecommendedSpaceEntry space={space} onHost={visit} />
          </FeedbackRecorder>
        </TaskContext>
      </ClockProvider>
    ));
    const link = screen.getByRole('link', {
      name: 'L Library 2 joined View host profile',
    });
    expect(link).toHaveAttribute('href', '/profile/user/host-Library');
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(fireEvent.click(link, { shiftKey: true })).toBe(true);
    expect(fireEvent.click(link, { button: 1 })).toBe(true);
    expect(visit).not.toHaveBeenCalled();
    expect(cues).toEqual([]);
    expect(fireEvent.click(link)).toBe(false);
    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalledWith(open.hostId);
    expect(cues).toEqual(['forward']);
  }
);

test('untitled recommendations name the host once and distinguish the Join buttons', () => {
  const { container, join } = mount([{ ...open, title: null }]);
  expect(container.textContent?.match(/morgan/g)).toHaveLength(1);
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByText('View host profile')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Join morgan’s space' }));
  expect(join).toHaveBeenCalledWith('Library');
});

test('two spaces with the same name keep distinct actions as the filter changes', () => {
  const { join } = mount([open, { ...hosted, title: open.title }]);
  fireEvent.click(
    screen.getByRole('button', { name: 'Join Library (2 of 2)' })
  );
  expect(join).toHaveBeenCalledWith('Cafe');
  choose('With friends (1)');
  expect(screen.getByRole('button', { name: 'Join Library' })).toBeVisible();
});

test('a live recommendation refresh preserves the focused Join button and updates its name', () => {
  const { update, join } = mount([open, hosted]);
  const button = screen.getByRole('button', { name: 'Join Library' });
  button.focus();
  update([{ ...open, title: writtenText('spaceTitle', 'Chess club') }, hosted]);
  expect(document.activeElement === button).toBe(true);
  expect(screen.getByRole('button', { name: 'Join Chess club' })).toBe(button);
  fireEvent.click(button);
  expect(join).toHaveBeenCalledWith('Library');
});

test('Discover separates a failed read from a real empty result and offers retry', async () => {
  const { problem, retry, pass } = mount([]);
  for (const cause of ['offline', 'failed'] as const) {
    problem(cause);
    expect(screen.queryByText('Nothing to discover yet')).toBeNull();
    expect(screen.getByText('Couldn’t load recommended spaces')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await pass(1_000);
  }
  expect(retry).toHaveBeenCalledTimes(2);
  problem('denied');
  expect(screen.getByText('Recommendations unavailable')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  problem();
  expect(screen.getByText('Nothing to discover yet')).toBeVisible();
});

test('a failed refresh keeps saved recommendations and the selected filter', () => {
  const { problem, retry } = mount(all);
  choose('With friends (2)');
  problem('offline');
  expect(
    screen.getByText('Showing saved spaces. Connect to join.')
  ).toBeVisible();
  expect(shown()).toEqual(['Cafe', 'Club']);
  problem('failed');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
  problem();
  expect(shown()).toEqual(['Cafe', 'Club']);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

function choose(name: string) {
  fireEvent.click(screen.getByRole('radio', { name }));
  flush();
}

function shown() {
  return screen
    .queryAllByTestId(/^recommended-space-join-/)
    .map((row) =>
      row.getAttribute('data-testid')?.slice('recommended-space-join-'.length)
    );
}

test('Discover filters the ranked list by friend hosts and joined friends and keeps the same Join destination', () => {
  const { container, join } = mount(all);
  expect(shown()).toEqual(['Library', 'Cafe', 'Park', 'Club']);
  expect(container.textContent).toContain('0 joined');
  expect(container.textContent).toContain(
    '1 joined · Hosted by your friend morgan'
  );
  expect(container.textContent).toContain('4 joined · morgan hosts');
  expect(container.textContent).not.toMatch(/Austin|nearby/i);
  expect(container.textContent).toContain('3 joined, including 2 friends');
  expect(container.textContent).not.toMatch(
    /active now|online|playing now|friends inside/i
  );
  choose('With friends (2)');
  expect(shown()).toEqual(['Cafe', 'Club']);
  fireEvent.click(screen.getByTestId('recommended-space-join-Club'));
  expect(join).toHaveBeenCalledWith('Club');
  expect(join).toHaveBeenCalledTimes(1);
  choose('All (4)');
  expect(shown()).toEqual(['Library', 'Cafe', 'Park', 'Club']);
});

test('an active filter follows changing recommendations and always offers a way back to All', () => {
  const { container, update } = mount(all);
  choose('With friends (2)');
  update([suggestion('Club', 'friends_inside', 2, 1), nearby]);
  expect(shown()).toEqual(['Club']);
  expect(container.textContent).toContain('2 joined, including 1 friend');
  expect(screen.getByTestId('recommended-spaces-friends').textContent).toBe(
    'With friends (1)'
  );
  update([open, nearby]);
  expect(shown()).toEqual([]);
  expect(screen.getByRole('status')).toHaveTextContent(
    'No spaces with friends'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Show all spaces' }));
  flush();
  expect(shown()).toEqual(['Library', 'Park']);
  expect(screen.queryByRole('radiogroup')).toBeNull();
});

test('single-category recommendations and an empty directory need no filter', () => {
  const { update } = mount([hosted, joined]);
  expect(screen.queryByRole('radiogroup')).toBeNull();
  expect(shown()).toEqual(['Cafe', 'Club']);
  update(all);
  choose('With friends (2)');
  update([]);
  expect(screen.queryByRole('radiogroup')).toBeNull();
  expect(screen.getByText('Nothing to discover yet')).toBeDefined();
  update([open, joined]);
  expect(shown()).toEqual(['Library', 'Club']);
});

test('with nothing to discover no game is pushed at the viewer', () => {
  const time = createHarnessClock();
  const size = { width: 390, height: 844 };
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <RecommendedSpacesView spaces={[]} onJoinSpace={() => undefined} />
      </TaskContext>
    </ClockProvider>
  ));
  expect(container.textContent).toContain(
    'A space shows up here when its host lets anyone find it.'
  );
  expect(screen.queryByRole('button', { name: 'Pick a game' })).toBeNull();
});
