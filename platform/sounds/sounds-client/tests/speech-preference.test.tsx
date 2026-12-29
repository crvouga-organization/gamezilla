import { expect, spyOn, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Keyword } from '@platform/keyword-shared/keyword';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { KvRecord } from '@platform/kv-shared/interface';
import { booleanKvCodec, kvKeyword } from '@platform/kv-shared/kv-state-codec';
import {
  SoundsPreferenceProvider,
  useSoundsPreference,
} from '@platform/sounds-client/contexts';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { render, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

const PORTRAIT = kvKeyword('ui/speaking-avatar-muted');
const VOICE = kvKeyword('ui.prefs/speech-muted');
const legacy = booleanKvCodec(kvKeyword('ui/value'));
const current = booleanKvCodec(kvKeyword('ui.prefs/value'));

function Probe() {
  const prefs = useSoundsPreference();
  return (
    <SampleAction run={() => prefs.setSpeechMuted((muted) => !muted)}>
      {prefs.speechReady()
        ? prefs.speechMuted()
          ? 'muted'
          : 'audible'
        : 'loading'}
    </SampleAction>
  );
}

function mount(kv: KvImplInMemory) {
  const { clock, timers } = createHarnessClock();
  const { unmount } = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <KvProvider value={kv}>
        <SoundsPreferenceProvider>
          <Probe />
        </SoundsPreferenceProvider>
      </KvProvider>
    </ClockProvider>
  ));
  const button = screen.getByRole('button');
  expect(button).toHaveTextContent('loading');
  return { unmount, button };
}

for (const [portrait, channel] of [
  [true, undefined],
  [true, false],
  [false, true],
  [true, true],
  [false, false],
] as const) {
  test(`migrating portrait mute ${portrait} and channel mute ${channel} preserves either mute once`, async () => {
    const kv = new KvImplInMemory();
    await kv.put(PORTRAIT, legacy.encode(portrait));
    if (channel !== undefined) await kv.put(VOICE, current.encode(channel));
    const { button, unmount } = mount(kv);
    expect(await kv.get(PORTRAIT)).toBeNull();
    flush();
    const muted = portrait || channel;
    expect(button).toHaveTextContent(muted ? 'muted' : 'audible');
    expect(await kv.get(VOICE)).toEqual(current.encode(muted));
    button.click();
    flush();
    expect(await kv.get(VOICE)).toEqual(current.encode(!muted));
    unmount();
    const restored = mount(kv);
    expect(await kv.get(PORTRAIT)).toBeNull();
    flush();
    expect(restored.button).toHaveTextContent(muted ? 'audible' : 'muted');
  });
}

test('a mute chosen while stored preferences load wins over the previous choice', async () => {
  const kv = new KvImplInMemory();
  await kv.put(VOICE, current.encode(false));
  const { button } = mount(kv);
  button.click();
  expect(await kv.get(VOICE)).toEqual(current.encode(true));
  flush();
  expect(button).toHaveTextContent('muted');
});

function answeringAtOnce(saved: ReadonlyMap<Keyword, KvRecord>) {
  return Object.assign(new KvImplInMemory(), {
    peek: (key: Keyword) => saved.get(key) ?? null,
  });
}

for (const saved of [true, false, undefined]) {
  test(`a store that knows the saved voice mute ${saved} is not asked to move an old one`, async () => {
    const kv = answeringAtOnce(
      new Map(saved === undefined ? [] : [[VOICE, current.encode(saved)]])
    );
    const move = spyOn(kv, 'tx');
    const { button } = mount(kv);
    await Promise.resolve();
    flush();
    expect(button).toHaveTextContent(saved === true ? 'muted' : 'audible');
    expect(move).not.toHaveBeenCalled();
  });
}

test('an old portrait mute is still moved when the store can show it', async () => {
  const kv = answeringAtOnce(new Map([[PORTRAIT, legacy.encode(true)]]));
  await kv.put(PORTRAIT, legacy.encode(true));
  const { button } = mount(kv);
  expect(await kv.get(PORTRAIT)).toBeNull();
  flush();
  expect(button).toHaveTextContent('muted');
  expect(await kv.get(VOICE)).toEqual(current.encode(true));
});
