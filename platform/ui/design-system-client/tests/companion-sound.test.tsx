import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { booleanKvCodec, kvKeyword } from '@platform/kv-shared/kv-state-codec';
import {
  type CompanionPrompt,
  CompanionVoiceProvider,
} from '@platform/ui-client/companion-voice';
import { SpeakingAvatar } from '@platform/ui-client/speaking-avatar';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createEffect, createSignal, flush, Show } from 'solid-js';
import { DeviceFeedback } from '../src/application-host-runtime';
import { DesignSystemProvider } from '../src/design-system-provider';
import { Preferences } from '../src/preferences';
import { SoundPreferenceRows } from '../src/sound-controls';

function click(node: Element) {
  fireEvent.click(node);
  flush();
}

function openPortrait() {
  click(screen.getByRole('button', { name: 'Companion settings' }));
  return screen.getByRole('switch', { name: 'Mute companion' });
}

function mount(scope: 'device' | 'space' = 'device', kv?: KvImplInMemory) {
  const { clock, timers } = createHarnessClock();
  const [prompt, setPrompt] = createSignal<CompanionPrompt>();
  const spoken: string[] = [];
  const content = () => (
    <CompanionVoiceProvider
      createDialogue={() => (query) => ({ text: query.concept })}
      value={(args) => {
        createEffect(args, (line) => {
          if (line.enabled) spoken.push(line.text);
        });
        return { isLoading: () => false, isSpeaking: () => args().enabled };
      }}
    >
      <SurfaceStackProvider>
        <Show
          when={scope === 'device'}
          fallback={<Preferences scope="space" />}
        >
          <SoundPreferenceRows channels="disclosed" />
        </Show>
        <SpeakingAvatar message="Your turn" prompt={prompt()} />
      </SurfaceStackProvider>
    </CompanionVoiceProvider>
  );
  const host = () =>
    scope === 'space' ? (
      <DeviceFeedback opening={() => false}>{content()}</DeviceFeedback>
    ) : (
      <DesignSystemProvider fixedLayout={{ width: 390, height: 844 }}>
        {content()}
      </DesignSystemProvider>
    );
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Show when={kv} keyed fallback={host()}>
        {(store) => <KvProvider value={store}>{host()}</KvProvider>}
      </Show>
    </ClockProvider>
  ));
  flush();
  const badge = screen.getByRole('status', { name: 'Sound on' });
  const summary = screen.queryByRole('button', { name: /Kinds of sound/ });
  if (summary) click(summary);
  const voice = screen.getByRole('switch', { name: 'Companion voice' });
  const advance = (ms: number) => {
    clock.advance(ms);
    flush();
  };
  const request = (key: string) => {
    setPrompt({ scope: 'bot', key, query: { concept: key } });
    flush();
  };
  return { summary, voice, badge, spoken, advance, request };
}

for (const scope of ['device', 'space'] as const) {
  test(`the ${scope} voice switch and portrait share one preference`, () => {
    const { voice, badge, summary } = mount(scope);
    click(voice);
    expect(badge).toHaveAttribute('aria-label', 'Sound off');
    const mute = openPortrait();
    expect(mute).toHaveAttribute('aria-checked', 'true');
    click(mute);
    expect(voice).toHaveAttribute('aria-checked', 'true');
    expect(badge).toHaveAttribute('aria-label', 'Sound on');
    if (scope === 'device') expect(summary).toHaveTextContent('All on');
    click(mute);
    expect(voice).toHaveAttribute('aria-checked', 'false');
    expect(badge).toHaveAttribute('aria-label', 'Sound off');
    if (scope === 'device') expect(summary).toHaveTextContent('3 of 4 on');
  });
}

test('master mute and zero volume change the badge independently of portrait mute', () => {
  const { badge } = mount();
  const master = screen.getByRole('switch', { name: 'Sound' });
  click(master);
  expect(badge).toHaveAttribute('aria-label', 'Sound off');
  click(master);
  expect(badge).toHaveAttribute('aria-label', 'Sound on');
  const volume = screen.getByRole('slider', { name: 'Volume' });
  fireEvent.input(volume, { target: { value: '0' } });
  flush();
  expect(badge).toHaveAttribute('aria-label', 'Sound off');
  const mute = openPortrait();
  expect(mute).toHaveAttribute('aria-checked', 'false');
  fireEvent.input(volume, { target: { value: '50' } });
  flush();
  expect(badge).toHaveAttribute('aria-label', 'Sound on');
  click(mute);
  click(master);
  click(master);
  expect(badge).toHaveAttribute('aria-label', 'Sound off');
  expect(mute).toHaveAttribute('aria-checked', 'true');
});

test('silence cancels current and queued speech while keeping tips and allowing new prompts', () => {
  const { voice, badge, spoken, advance, request } = mount('space');
  request('first');
  advance(300);
  expect(badge).toHaveAttribute('aria-label', 'Playing');
  request('queued');
  click(voice);
  expect(badge).toHaveAttribute('aria-label', 'Sound off');
  expect(screen.getByText('Your turn')).toBeInTheDocument();
  request('muted');
  click(voice);
  advance(1400);
  expect(spoken).toEqual(['first']);
  request('new');
  advance(300);
  expect(spoken).toEqual(['first', 'new']);
});

test('a saved portrait mute prevents startup speech and never replays after unmuting', async () => {
  const kv = new KvImplInMemory();
  const portraitKey = kvKeyword('ui/speaking-avatar-muted');
  await kv.put(portraitKey, booleanKvCodec(kvKeyword('ui/value')).encode(true));
  const { voice, badge, spoken, advance, request } = mount('device', kv);
  request('startup');
  advance(450);
  expect(spoken).toEqual([]);
  expect(await kv.get(portraitKey)).toBeNull();
  flush();
  expect(voice).toHaveAttribute('aria-checked', 'false');
  expect(badge).toHaveAttribute('aria-label', 'Sound off');
  click(voice);
  advance(700);
  expect(spoken).toEqual([]);
  request('fresh');
  advance(300);
  expect(spoken).toEqual(['fresh']);
});

for (const channel of ['master', 'speech']) {
  test(`saved zero ${channel} volume keeps the voice preference on and startup speech silent`, async () => {
    const kv = new KvImplInMemory();
    const key = kvKeyword(`ui.prefs/sounds-${channel}-volume`);
    await kv.put(key, { [kvKeyword('ui.prefs/value')]: 0 });
    const { voice, badge, spoken, advance, request } = mount('space', kv);
    request('startup');
    advance(500);
    await kv.get(key);
    flush();
    advance(400);
    expect(spoken).toEqual([]);
    expect(voice).toHaveAttribute('aria-checked', 'true');
    expect(badge).toHaveAttribute('aria-label', 'Sound off');
    expect(openPortrait()).toHaveAttribute('aria-checked', 'false');
  });
}
