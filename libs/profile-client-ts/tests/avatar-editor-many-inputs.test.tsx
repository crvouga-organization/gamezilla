import { afterEach, expect, test } from 'bun:test';
import { AvatarEditorScreenView } from '@libs/profile-client-ts/avatar-editor-screen-view';
import { prefetchAvatarStyles } from '@libs/profile-client-ts/avatar-style';
import type { AvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import { loadAvatarStyle } from '@libs/profile-shared-ts/dicebear-styles';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { setupI18n } from '@lingui/core';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const DESKTOP = { width: 1440, height: 900 };

const STILL_CLOCK = {
  clock: { now: () => Date.parse('2024-01-01T00:00:00.000Z') },
  timers: {
    setTimeout: () => 0,
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  },
};

function createI18n() {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  i18n.activate('en');
  return i18n;
}

test('a style with many trait inputs groups traits in an attribute grid separate from style and seed beside the preview', async () => {
  await Promise.all([prefetchAvatarStyles(), loadAvatarStyle('lorelei')]);
  const draft: AvatarConfig = {
    style: 'lorelei',
    seed: 'test-seed',
    options: {},
  };
  const view = render(() => (
    <I18nProvider i18n={createI18n()}>
      <ClockProvider clock={STILL_CLOCK.clock} timers={STILL_CLOCK.timers}>
        <TaskContext scope="content" viewport={DESKTOP}>
          <AvatarEditorScreenView
            status="ready"
            draft={draft}
            seedFallback="fallback-seed"
            canSave={true}
            confirmingDiscard={false}
            onDraftChange={() => undefined}
            onRandomizeSeed={() => undefined}
            onCopySeed={() => undefined}
            onBack={() => undefined}
            onConfirmDiscard={() => undefined}
            onKeepEditing={() => undefined}
            onSave={() => Promise.resolve()}
          />
        </TaskContext>
      </ClockProvider>
    </I18nProvider>
  ));
  flush();

  const studio = view.container.querySelector('[data-related="settings"]');
  expect(studio).not.toBeNull();
  expect(studio?.children.length).toBe(2);

  const previewColumn = studio?.children[0];
  expect(
    previewColumn?.contains(screen.getByTestId('profile-avatar-shuffle'))
  ).toBe(true);

  const traitsGrid = view.container.querySelector(
    '[data-related="attributes"]'
  );
  expect(traitsGrid).not.toBeNull();

  const stylePicker = screen.getByTestId(Handles.profileAvatarStyle);
  const firstTrait = screen.getByTestId(Handles.profileAvatarTrait);
  const seedInput = screen.getByTestId(Handles.profileAvatarSeed);

  expect(traitsGrid?.contains(stylePicker)).toBe(false);
  expect(traitsGrid?.contains(seedInput)).toBe(false);
  expect(traitsGrid?.contains(firstTrait)).toBe(true);

  const traitComboboxes =
    traitsGrid?.querySelectorAll('[role="combobox"]') ?? [];
  expect(traitComboboxes.length).toBe(11);

  const dividers = view.container.querySelectorAll(
    '[data-component="Divider"]'
  );
  expect(dividers.length).toBe(2);

  expect(screen.getByTestId(Handles.profileAvatarSave)).toBeTruthy();
  expect(screen.getByTestId(Handles.profileAvatarCancel)).toBeTruthy();
});
