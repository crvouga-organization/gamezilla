import { afterEach, expect, mock, test } from 'bun:test';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { writtenText } from '@libs/moderation-shared-ts/user-written';
import { RecommendedSpacesView } from '@libs/spaces-client-ts/recommended-spaces-section';
import type { RecommendedSpace } from '@libs/spaces-shared-ts/recommended-spaces-query';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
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
  const size = { width: 390, height: 844 };
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <ModerationProvider rules={shippedModerationRules()}>
          <RecommendedSpacesView spaces={spaces()} onJoinSpace={join} />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return {
    container,
    join,
    update(next: readonly RecommendedSpace[]) {
      setSpaces(next);
      flush();
    },
  };
}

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
  expect(screen.getByText('No spaces with friends')).toBeDefined();
  choose('All (2)');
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

test('with nothing to discover the way on is to pick a game', () => {
  const time = createHarnessClock();
  const pick = mock(() => {});
  const size = { width: 390, height: 844 };
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <RecommendedSpacesView
          spaces={[]}
          onJoinSpace={() => undefined}
          onPickGame={pick}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(container.textContent).toContain(
    'A space shows up here when its host lets anyone find it.'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Pick a game' }));
  expect(pick).toHaveBeenCalledTimes(1);
});
