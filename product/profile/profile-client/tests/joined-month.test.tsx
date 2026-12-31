import { afterEach, beforeEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { ProfileScreenView } from '@product/profile-client/profile-screen-view';
import { STORY_IDENTITY } from '@product/profile-client/profile-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { STILL_CLOCK } from './still-clock';

const zone = process.env['TZ'];

beforeEach(() => {
  process.env['TZ'] = 'America/Los_Angeles';
});

afterEach(() => {
  cleanup();
  if (zone === undefined) delete process.env['TZ'];
  else process.env['TZ'] = zone;
});

// regression: joined-month-depends-on-the-reader
test('the month a person joined is the same for them and for their friends abroad', () => {
  const i18n = setupI18n({ locale: 'en-CA', messages: { 'en-CA': {} } });
  render(() => (
    <I18nProvider i18n={i18n}>
      <ClockProvider clock={STILL_CLOCK.clock} timers={STILL_CLOCK.timers}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <ModerationProvider rules={shippedModerationRules()}>
            <ProfileScreenView
              status="ready"
              identity={{
                ...STORY_IDENTITY,
                joinedAt: '2023-11-01T03:00:00.000Z',
              }}
              standInName={null}
              usernameChange={null}
              onChangeAvatar={() => undefined}
              onEditProfile={() => undefined}
              onOpenSettings={() => undefined}
              onRetry={() => Promise.resolve()}
            />
          </ModerationProvider>
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  expect(screen.getByTestId(Handles.profileFacts).textContent).toContain(
    'Joined November 2023'
  );
});
