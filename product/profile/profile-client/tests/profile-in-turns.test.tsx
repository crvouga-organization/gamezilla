import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { ProfileScreenView } from '@product/profile-client/profile-screen-view';
import { STORY_IDENTITY } from '@product/profile-client/profile-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { STILL_CLOCK } from './still-clock';

afterEach(cleanup);

function openProfile() {
  const waiting: ((at: number) => void)[] = [];
  const next: (() => void)[] = [];
  const timers = {
    ...STILL_CLOCK.timers,
    setTimeout: (run: () => void) => next.push(run),
  };
  let nowMs = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    monotonicNow: () => {
      nowMs += 9;
      return nowMs;
    },
    request: (run) => waiting.push(run),
    cancel: () => undefined,
  };
  renderWithI18n(() => (
    <ClockProvider clock={STILL_CLOCK.clock} timers={timers} frame={frame}>
      <TaskContext viewport={{ width: 414, height: 714 }}>
        <ModerationProvider rules={shippedModerationRules()}>
          <ProfileScreenView
            status="ready"
            identity={STORY_IDENTITY}
            standInName={null}
            usernameChange={null}
            tabsContent={() => <Observation testId="tabs">Stats</Observation>}
            onChangeAvatar={() => undefined}
            onEditProfile={() => undefined}
            onOpenSettings={() => undefined}
            onRetry={() => undefined}
          />
        </ModerationProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return () => {
    for (const run of waiting.splice(0)) run(0);
    for (const run of next.splice(0)) run();
    flush();
  };
}

// regression: profile-page-freezes-while-it-opens
test('the profile shows who it belongs to first and its tabs right after', () => {
  const paint = openProfile();
  expect(screen.getByTestId(Handles.profileDisplayUsername)).toBeTruthy();
  expect(screen.queryByTestId('tabs')).toBeNull();
  paint();
  paint();
  expect(screen.getByTestId('tabs')).toBeTruthy();
});
