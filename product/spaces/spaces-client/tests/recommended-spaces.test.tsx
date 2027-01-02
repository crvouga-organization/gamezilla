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
  const [problem, setProblem] = createSignal<'offline' | 'failed'>();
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
    problem(next?: 'offline' | 'failed') {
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
  'Explore uses native host links and only cues in-app navigation at %i px',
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

test('two spaces with the same name keep distinct actions', () => {
  const { join } = mount([open, { ...hosted, title: open.title }]);
  fireEvent.click(
    screen.getByRole('button', { name: 'Join Library (2 of 2)' })
  );
  expect(join).toHaveBeenCalledWith('Cafe');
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

test('spaces a failed refresh left behind stay, and say so', () => {
  const { problem, retry } = mount(all);
  const before = shown();
  problem('offline');
  expect(
    screen.getByText('Showing saved spaces. Connect to join.')
  ).toBeVisible();
  expect(shown()).toEqual(before);
  problem('failed');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(shown()).toEqual(before);
  problem();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

function shown() {
  return screen
    .queryAllByTestId(/^recommended-space-join-/)
    .map((row) =>
      row.getAttribute('data-testid')?.slice('recommended-space-join-'.length)
    );
}

test('spaces keep their ranked order, say who is inside and join in one press', () => {
  const { container, join } = mount(all);
  expect(shown()).toEqual(['Library', 'Cafe', 'Park', 'Club']);
  expect(container.textContent).toContain('0 joined');
  expect(container.textContent).toContain('Your friend morgan · 1 joined');
  expect(container.textContent).toContain('morgan hosts · 4 joined');
  expect(container.textContent).toContain('You may know morgan · 0 joined');
  expect(container.textContent).toContain('3 joined, including 2 friends');
  expect(container.textContent).not.toMatch(
    /Austin|nearby|active now|online|playing now|friends inside/i
  );
  expect(screen.queryByRole('radiogroup')).toBeNull();
  fireEvent.click(screen.getByTestId('recommended-space-join-Club'));
  expect(join).toHaveBeenCalledTimes(1);
  expect(join).toHaveBeenCalledWith('Club');
});

test('with no space to join the section takes no room, whatever the reason', () => {
  const { container, problem, update } = mount([]);
  const nothing = () =>
    expect(container.querySelector('[data-testid]')).toBeNull();
  nothing();
  expect(container.textContent).toBe('');
  problem('offline');
  nothing();
  problem('failed');
  nothing();
  problem();
  update([joined]);
  expect(shown()).toEqual(['Club']);
  update([]);
  nothing();
});
