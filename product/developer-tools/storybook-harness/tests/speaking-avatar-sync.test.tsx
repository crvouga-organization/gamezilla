import { expect, test } from 'bun:test';
import { createCompanionDialogue } from '@pkgs/game-companion-shared-ts/companion-dialogue';
import { companionScript } from '@pkgs/tts-root-shared-ts/companion-script';
import {
  type CompanionPrompt,
  CompanionVoiceProvider,
} from '@pkgs/ui-root-client-ts/companion-voice';
import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { createEffect, createSignal, flush } from 'solid-js';
import { renderUi } from './render';

async function mountSyncCase(args: {
  readonly ready?: (line: string) => boolean;
  readonly hushed?: boolean;
  readonly initialMessage: string;
  readonly initialPrompt: CompanionPrompt;
}) {
  const said: string[] = [];
  const enabled: boolean[] = [];
  const [speaking, setSpeaking] = createSignal(false);
  const [message, setMessage] = createSignal(args.initialMessage);
  const [prompt, setPrompt] = createSignal(args.initialPrompt);
  const { clock } = renderUi(() => (
    <CompanionVoiceProvider
      createDialogue={() => createCompanionDialogue(args.ready)}
      value={(speechArgs) => {
        createEffect(speechArgs, (line) => {
          enabled.push(line.enabled);
          if (line.enabled) said.push(line.text);
          setSpeaking(line.enabled);
        });
        return { isLoading: () => false, isSpeaking: speaking };
      }}
    >
      <SurfaceStackProvider>
        <SpeakingAvatar
          message={message()}
          hushed={args.hushed}
          prompt={prompt()}
        />
      </SurfaceStackProvider>
    </CompanionVoiceProvider>
  ));
  await Promise.resolve();
  const advance = (ms: number) => {
    flush();
    clock.advance(ms);
    flush();
  };
  return { said, enabled, setSpeaking, setMessage, setPrompt, advance };
}

test('settled text keeps delivered speech in sync after playback finishes', async () => {
  const { said, setSpeaking, advance } = await mountSyncCase({
    initialMessage: 'Unscripted board caption.',
    initialPrompt: {
      scope: 'bot',
      key: 'a',
      query: { concept: 'board', topic: 'discBlock', urgent: true },
    },
  });
  advance(300);
  expect(said).toEqual([companionScript.discBlock[0]]);
  setSpeaking(false);
  advance(50);
  expect(
    document.querySelector('[data-component="SpeechBubble"] [role="status"]')
      ?.textContent
  ).toBe(companionScript.discBlock[0]);
});

test('hushed remarks stay silent while visible', async () => {
  const { said, advance } = await mountSyncCase({
    hushed: true,
    initialMessage: 'Keep your pieces connected.',
    initialPrompt: {
      scope: 'bot',
      key: 'hushed-1',
      query: { concept: 'hint' },
    },
  });
  advance(2000);
  expect(said).toEqual([]);
});

test('exactOnly speaks verbatim when recorded and suppresses unrecorded fallback', async () => {
  const exactLine = 'Knight takes c6 forks king and queen.';
  const recorded = new Set<string>([...companionScript.hint, exactLine]);
  const { said, setSpeaking, setMessage, setPrompt, advance } =
    await mountSyncCase({
      ready: (text) => recorded.has(text),
      initialMessage: 'Unrecorded specific tip.',
      initialPrompt: {
        scope: 'review',
        key: 'r1',
        query: { concept: 'hint' },
        exactOnly: true,
      },
    });
  advance(1000);
  expect(said).toEqual([]);
  setMessage(exactLine);
  setPrompt({
    scope: 'review',
    key: 'r2',
    query: { concept: 'hint' },
    exactOnly: true,
  });
  advance(1000);
  expect(said).toEqual([exactLine]);
  setSpeaking(false);
  advance(50);
  expect(
    document.querySelector('[data-component="SpeechBubble"] [role="status"]')
      ?.textContent
  ).toBe(exactLine);
});

test('review scope stops stale active speech immediately when stepping to another move', async () => {
  const { enabled, setPrompt, advance } = await mountSyncCase({
    initialMessage: 'Reviewing the game.',
    initialPrompt: {
      scope: 'review',
      key: 'move-1',
      query: { concept: 'reviewStarted' },
    },
  });
  advance(600);
  expect(enabled.at(-1)).toBe(true);
  setPrompt({
    scope: 'review',
    key: 'move-2',
    query: { concept: 'reviewBetter' },
  });
  flush();
  expect(enabled.includes(false)).toBe(true);
  advance(600);
  expect(enabled.at(-1)).toBe(true);
});
