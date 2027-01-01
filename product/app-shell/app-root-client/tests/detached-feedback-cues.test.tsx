import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  ActiveJourney,
  AppPreferences,
} from '@platform/design-system-client/application-host';
import { Preferences } from '@platform/design-system-client/preferences';
import { createRecordingHaptics } from '@platform/device-shared/haptics';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { recordAudioPlayback } from '@platform/sounds-shared/recording-audio-playback-port';
import { parseSoundSourceTag } from '@platform/sounds-shared/sound-evidence';
import { ClientEnvProvider } from '@product/app-env-client/client-env-context';
import { createAppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { AppShellProvider } from '@product/app-root-client/app-shell-provider';
import { RootErrorBoundary } from '@product/app-root-client/root-error-boundary';
import { mountBugReports } from '@product/feedback-client/mount-bug-reports';
import { requestBugReport } from '@product/feedback-client/request-bug-report';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { clientEnvDouble } from './client-env-double';

afterEach(cleanup);

function device() {
  const { clock, timers } = createHarnessClock();
  const audio = recordAudioPlayback(createInMemoryAudioPlaybackPort());
  const haptics = createRecordingHaptics();
  const env = clientEnvDouble({ clock, timers, audio, haptics });
  const pool = createAppSyncEnginePool({ loadMutations: async () => ({}) });
  const [crashed, crash] = createSignal(false);
  const mount = async (embedded = false) => {
    render(() => (
      <ClockProvider clock={clock} timers={timers}>
        <ClientEnvProvider env={env} syncEnginePool={pool}>
          <AppPreferences
            kv={env.kv}
            motion={env.motion}
            location={embedded ? 'embedded' : 'application'}
          >
            <RootErrorBoundary copyError={async () => {}} goToSpaces={() => {}}>
              <AppShellProvider>
                <ActiveJourney history={embedded ? 'local' : 'document'}>
                  {(() => {
                    if (crashed()) throw new Error('Test application failure');
                    return <Preferences scope="space" />;
                  })()}
                </ActiveJourney>
              </AppShellProvider>
            </RootErrorBoundary>
          </AppPreferences>
        </ClientEnvProvider>
      </ClockProvider>
    ));
    flush();
    await import('@platform/design-system-client/testing');
    for (let turn = 0; turn < 5; turn++) await Promise.resolve();
    flush();
  };
  return { clock, timers, audio, haptics, mount, crash: () => crash(true) };
}

async function attachReports(app: ReturnType<typeof device>) {
  const host = document.createElement('div');
  document.body.append(host);
  let ids = 0;
  const reports = mountBugReports({
    window,
    document,
    host,
    endpoint: '/reports',
    http: { fetch: async () => new Response('ok') },
    store: new ObjectStoreImplInMemory(),
    clock: app.clock,
    timers: app.timers,
    createId: () => String(++ids),
    screenshot: { capture: async () => null },
    connection: { online: () => true, subscribe: () => () => undefined },
    providers: [],
  });
  await reports.ready;
  async function settle() {
    flush();
    await reports.settled();
    flush();
    await Promise.resolve();
  }
  return {
    settle,
    async open() {
      requestBugReport(document);
      await settle();
    },
    async close() {
      fireEvent.click(screen.getByTestId('bug-report-close'));
      await settle();
    },
    async snap() {
      app.clock.advance(1000);
      const before = app.audio.playedSources().length;
      app.haptics.clear();
      const snap = screen.getByTestId('bug-report-capture-screen');
      expect(snap).toBeEnabled();
      fireEvent.click(snap);
      await settle();
      const sounds = app.audio
        .playedSources()
        .slice(before)
        .map((src) => parseSoundSourceTag(src)?.value);
      return { sounds, pulses: [...app.haptics.calls] };
    },
    dispose() {
      reports.dispose();
      host.remove();
    },
  };
}

const audible = ['ui.press-primary'];
const pulse = ['medium' as const];
const silent = { sounds: [], pulses: [] };

test('the detached report uses current interface sound and haptic preferences independently', async () => {
  const app = device();
  await app.mount();
  const reports = await attachReports(app);
  try {
    await reports.open();
    expect(await reports.snap()).toEqual({ sounds: audible, pulses: pulse });
    await reports.close();
    fireEvent.click(screen.getByRole('switch', { name: 'Interface sounds' }));
    await reports.open();
    expect(await reports.snap()).toEqual({ sounds: [], pulses: pulse });
    await reports.close();
    fireEvent.click(screen.getByRole('switch', { name: 'Haptic feedback' }));
    await reports.open();
    expect(await reports.snap()).toEqual(silent);
    await reports.close();
    fireEvent.click(screen.getByRole('switch', { name: 'Interface sounds' }));
    await reports.open();
    expect(await reports.snap()).toEqual({ sounds: audible, pulses: [] });
  } finally {
    reports.dispose();
  }
});

test('an early report stays usable through startup and a crash, without borrowing an embedded app’s cues', async () => {
  const app = device();
  const reports = await attachReports(app);
  try {
    await reports.open();
    expect(await reports.snap()).toEqual(silent);
    await app.mount(true);
    expect(await reports.snap()).toEqual(silent);
    await app.mount();
    expect(await reports.snap()).toEqual({ sounds: audible, pulses: pulse });
    app.crash();
    flush();
    expect(screen.getAllByText('Something went wrong').length).toBeGreaterThan(
      0
    );
    expect(await reports.snap()).toEqual(silent);
  } finally {
    reports.dispose();
  }
});

test('Send feedback opens the detached report while the app is crashed', async () => {
  const app = device();
  await app.mount();
  const reports = await attachReports(app);
  try {
    app.crash();
    flush();
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    await reports.settle();
    expect(await reports.snap()).toEqual(silent);
    await reports.close();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  } finally {
    reports.dispose();
  }
});
