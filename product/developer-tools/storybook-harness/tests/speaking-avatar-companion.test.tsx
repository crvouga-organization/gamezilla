import { expect, test } from 'bun:test';
import { companionScript } from '@platform/tts-shared/companion-script';
import {
  type CompanionPrompt,
  CompanionVoiceProvider,
} from '@platform/ui-client/companion-voice';
import { SpeakingAvatar } from '@platform/ui-client/speaking-avatar';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { createCompanionDialogue } from '@product/game-companion-shared/companion-dialogue';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createEffect, createSignal, flush, Show } from 'solid-js';
import { renderUi } from './render';

function spokenFrom(lines: readonly string[], text: string | undefined) {
  return text !== undefined && lines.includes(text);
}

test('only game events speak and the settings switch never replays a line', async () => {
  const said: string[] = [];
  const [text, setText] = createSignal('Welcome back');
  const [prompt, setPrompt] = createSignal<CompanionPrompt>();
  const play = (key = 'game') => {
    setPrompt({ scope: 'bot', key, query: { concept: 'gameStarted' } });
    flush();
    clock.advance(300);
    flush();
  };
  const { clock } = renderUi(() => (
    <CompanionVoiceProvider
      createDialogue={createCompanionDialogue}
      value={(args) => {
        createEffect(args, (line) => {
          if (line.enabled) said.push(line.text);
        });
        return { isLoading: () => false, isSpeaking: () => false };
      }}
    >
      <SurfaceStackProvider>
        <SpeakingAvatar message={text()} prompt={prompt()} />
      </SurfaceStackProvider>
    </CompanionVoiceProvider>
  ));
  await Promise.resolve();
  flush();
  expect(screen.getByText('Companion')).toBeInTheDocument();
  setText('Your move');
  flush();
  expect(said).toEqual([]);
  play();
  expect(said).toHaveLength(1);
  expect(spokenFrom(companionScript.start, said[0])).toBe(true);
  const greeting = said.join();
  play();
  expect(said).toHaveLength(1);
  clock.advance(9000);
  play();
  expect(said).toHaveLength(1);
  clock.advance(30000);
  fireEvent.click(screen.getByRole('button', { name: 'Companion settings' }));
  flush();
  const mute = screen.getByRole('switch', { name: 'Mute companion' });
  fireEvent.click(mute);
  flush();
  expect(mute).toHaveAttribute('aria-checked', 'true');
  play('another');
  expect(said).toHaveLength(1);
  fireEvent.click(mute);
  flush();
  expect(mute).toHaveAttribute('aria-checked', 'false');
  expect(said).toEqual([greeting]);
});

async function renderConversation(ready = () => true) {
  const said: string[] = [];
  const [speaking, setSpeaking] = createSignal(false);
  const [prompt, setPrompt] = createSignal<CompanionPrompt>({
    scope: 'bot',
    key: 'a',
    query: { concept: 'board', topic: 'discBlock', urgent: true },
  });
  const { clock } = renderUi(() => (
    <CompanionVoiceProvider
      createDialogue={() => createCompanionDialogue(ready)}
      value={(args) => {
        createEffect(args, (line) => {
          if (line.enabled) said.push(line.text);
          setSpeaking(line.enabled);
        });
        return { isLoading: () => false, isSpeaking: speaking };
      }}
    >
      <SurfaceStackProvider>
        <SpeakingAvatar message="A different companion" />
        <SpeakingAvatar message={prompt().key} prompt={prompt()} />
      </SurfaceStackProvider>
    </CompanionVoiceProvider>
  ));
  await Promise.resolve();
  const advance = (ms: number) => {
    flush();
    clock.advance(ms);
    flush();
  };
  return { advance, said, setPrompt, setSpeaking };
}

test('the active avatar captions the actual clip through a fast reply and speaks only the newest follow-up', async () => {
  const { advance, said, setPrompt, setSpeaking } = await renderConversation();
  advance(300);
  expect(said).toEqual([companionScript.discBlock[0]]);
  expect(
    document.querySelectorAll(
      '[data-component="SpeakingAvatar"][data-speaking="true"]'
    )
  ).toHaveLength(1);
  setPrompt({ scope: 'bot', key: 'b', query: { concept: 'hint' } });
  advance(500);
  setPrompt({
    scope: 'bot',
    key: 'c',
    query: { concept: 'gameEnded', outcome: 'win' },
  });
  advance(800);
  expect(document.querySelector('[data-speech-caption]')?.textContent).toBe(
    said[0]
  );
  expect(document.querySelector('[data-speech-detail]')).toBeNull();
  expect(said).toHaveLength(1);
  setSpeaking(false);
  advance(300);
  expect(document.querySelector('[data-speech-caption]')).toBeNull();
  advance(200);
  expect(said).toHaveLength(2);
  expect(spokenFrom(companionScript.win, said[1])).toBe(true);
  expect(document.querySelector('[data-speech-caption]')?.textContent).toBe(
    said[1]
  );
});

test('a cold start can catch up, but a superseded request never wakes up late', async () => {
  let ready = false;
  const { advance, said, setPrompt } = await renderConversation(() => ready);
  advance(600);
  expect(said).toEqual([]);
  setPrompt({ scope: 'bot', key: 'b', query: { concept: 'observing' } });
  ready = true;
  advance(1000);
  expect(said).toEqual([]);
  ready = false;
  setPrompt({
    scope: 'review',
    key: 'c',
    query: { concept: 'boardReviewed', topic: 'discBlock' },
  });
  advance(750);
  ready = true;
  advance(150);
  expect(said).toEqual([companionScript.reviewBlock[0]]);
});

test('a long quiet spell gets one nudge after two minutes, and leaving the table cancels the next one', async () => {
  const { advance, said, setPrompt, setSpeaking } = await renderConversation();
  setPrompt({
    scope: 'bot',
    key: 'idle',
    query: { concept: 'observing' },
    idle: { concept: 'botIdle' },
  });
  advance(119_900);
  expect(said).toEqual([]);
  advance(100);
  advance(300);
  expect(said).toHaveLength(1);
  setSpeaking(false);
  advance(120_000);
  expect(said).toHaveLength(1);
  setPrompt({
    scope: 'bot',
    key: 'b',
    query: { concept: 'observing' },
    idle: { concept: 'botIdle' },
  });
  advance(119_500);
  setPrompt({ scope: 'review', key: 'c', query: { concept: 'observing' } });
  advance(120_000);
  expect(said).toHaveLength(1);
});

test('a line plays to its end through a change of screen, and only muting stops it', async () => {
  const { advance, said, setPrompt, setSpeaking } = await renderConversation();
  advance(300);
  expect(said).toEqual([companionScript.discBlock[0]]);
  const speaking = () =>
    document.querySelectorAll(
      '[data-component="SpeakingAvatar"][data-speaking="true"]'
    ).length;
  setPrompt({
    scope: 'puzzle',
    key: 'next',
    query: { concept: 'puzzleStarted', game: 'sokoban' },
  });
  advance(2000);
  expect(speaking()).toBe(1);
  expect(said).toHaveLength(1);
  setSpeaking(false);
  advance(600);
  expect(said).toHaveLength(2);
  expect(spokenFrom(companionScript.cratePuzzle, said[1])).toBe(true);
  setSpeaking(false);
  setPrompt({
    scope: 'bot',
    key: 'end',
    query: { concept: 'gameEnded', outcome: 'win' },
  });
  advance(1000);
  expect(said).toHaveLength(3);
  const [settings] = screen.getAllByRole('button', {
    name: 'Companion settings',
  });
  expect(settings).toBeDefined();
  if (settings) fireEvent.click(settings);
  flush();
  fireEvent.click(screen.getByRole('switch', { name: 'Mute companion' }));
  flush();
  expect(speaking()).toBe(0);
});

test('Companion only nods for a new line, even if the same text is delivered again', () => {
  const [line, setLine] = createSignal({ text: '', hushed: false });
  renderUi(() => (
    <SpeakingAvatar message={line().text} hushed={line().hushed} />
  ));
  const face = document.querySelector('[data-component="CompanionFace"]');
  const nod = (text: string, hushed = false) => {
    setLine({ text, hushed });
    flush();
    return face?.getAttribute('data-nod');
  };
  expect(nod('Opening')).toBe('first');
  expect(nod('Opening')).toBe('first');
  expect(nod('Goal', true)).toBe('first');
  expect(nod('Goal')).toBe('first');
  expect(nod('Hint')).toBe('odd');
  expect(nod('Hint')).toBe('odd');
  expect(nod('Next hint')).toBe('even');
});

test('a line points at the control and cells it names while it plays, then lets go', async () => {
  const { advance, said, setPrompt, setSpeaking } = await renderConversation();
  advance(300);
  setSpeaking(false);
  advance(2000);
  const hint = document.createElement('button');
  hint.setAttribute('data-companion-target', 'hint');
  const cell = document.createElement('div');
  cell.setAttribute('data-companion-cell', 'column-3');
  const elsewhere = document.createElement('div');
  elsewhere.setAttribute('data-companion-cell', 'column-4');
  document.body.append(hint, cell, elsewhere);
  setPrompt({
    scope: 'puzzle',
    key: 'stuck',
    query: { concept: 'puzzleStuck', game: 'sokoban' },
    focus: { targets: ['hint', 'request-hint'], cells: ['column-3'] },
  });
  advance(2000);
  expect(spokenFrom(companionScript.stuck, said.at(-1))).toBe(true);
  expect(hint.hasAttribute('data-companion-focus')).toBe(true);
  expect(cell.hasAttribute('data-companion-focus')).toBe(true);
  expect(elsewhere.hasAttribute('data-companion-focus')).toBe(false);
  const redrawn = document.createElement('div');
  redrawn.setAttribute('data-companion-cell', 'column-3');
  document.body.append(redrawn);
  await Promise.resolve();
  expect(redrawn.hasAttribute('data-companion-focus')).toBe(true);
  setSpeaking(false);
  advance(1300);
  expect(hint.hasAttribute('data-companion-focus')).toBe(false);
  expect(cell.hasAttribute('data-companion-focus')).toBe(false);
  expect(redrawn.hasAttribute('data-companion-focus')).toBe(false);
  for (const element of [hint, cell, elsewhere, redrawn]) element.remove();
});

// regression: companion-must-be-visible-while-speaking
// regression: puzzle-commentary-outlives-the-puzzle
test('leaving the screen silences active speech in every scope, including bot games', async () => {
  const lines: { text: string; enabled: boolean }[] = [];
  const [onScreen, setOnScreen] = createSignal(true);
  const [prompt, setPrompt] = createSignal<CompanionPrompt>({
    scope: 'puzzle',
    key: 'started',
    query: { concept: 'puzzleStarted', game: 'sokoban' },
  });
  const { clock } = renderUi(() => (
    <CompanionVoiceProvider
      createDialogue={createCompanionDialogue}
      value={(args) => {
        createEffect(args, (line) => {
          lines.push(line);
        });
        return { isLoading: () => false, isSpeaking: () => false };
      }}
    >
      <SurfaceStackProvider>
        <Show when={onScreen()}>
          <SpeakingAvatar message="On screen" prompt={prompt()} />
        </Show>
      </SurfaceStackProvider>
    </CompanionVoiceProvider>
  ));
  const advance = (ms: number) => {
    flush();
    clock.advance(ms);
    flush();
  };
  const speaking = () => lines.at(-1)?.enabled === true;
  await Promise.resolve();
  advance(2000);
  expect(speaking()).toBe(true);
  setOnScreen(false);
  advance(10);
  expect(speaking()).toBe(false);
  setPrompt({
    scope: 'bot',
    key: 'end',
    query: { concept: 'gameEnded', outcome: 'win' },
  });
  setOnScreen(true);
  advance(1000);
  expect(speaking()).toBe(true);
  setOnScreen(false);
  advance(10);
  expect(speaking()).toBe(false);
});

// regression: companion-must-be-visible-while-speaking
test('a hidden or detached companion stays silent until visible and silences immediately when hidden', async () => {
  const lines: { text: string; enabled: boolean }[] = [];
  const [hidden, setHidden] = createSignal(true);
  const [attached, setAttached] = createSignal(false);
  const { clock } = renderUi(() => (
    <CompanionVoiceProvider
      createDialogue={createCompanionDialogue}
      value={(args) => {
        createEffect(args, (line) => {
          lines.push(line);
        });
        return { isLoading: () => false, isSpeaking: () => args().enabled };
      }}
    >
      <SurfaceStackProvider>
        <div style={{ display: hidden() ? 'none' : 'block' }}>
          <SpeakingAvatar
            message="Hidden companion"
            prompt={{
              scope: 'bot',
              key: 'hidden-end',
              query: { concept: 'gameEnded', outcome: 'win' },
            }}
          />
        </div>
        <Show when={attached()}>
          <SpeakingAvatar
            message="Attached companion"
            prompt={{
              scope: 'bot',
              key: 'attached-hint',
              query: { concept: 'hint' },
            }}
          />
        </Show>
      </SurfaceStackProvider>
    </CompanionVoiceProvider>
  ));
  const advance = async (ms: number) => {
    flush();
    await Promise.resolve();
    flush();
    clock.advance(ms);
    flush();
  };
  const speaking = () => lines.at(-1)?.enabled === true;

  await advance(1000);
  expect(speaking()).toBe(false);

  setHidden(false);
  await advance(1000);
  expect(speaking()).toBe(true);
  expect(
    document.querySelectorAll(
      '[data-component="SpeakingAvatar"][data-speaking="true"]'
    )
  ).toHaveLength(1);

  setHidden(true);
  await advance(10);
  expect(speaking()).toBe(false);

  setAttached(true);
  await advance(1000);
  expect(speaking()).toBe(true);
  setAttached(false);
  await advance(10);
  expect(speaking()).toBe(false);
});

function mountCompanionScopeHarness() {
  const lines: { text: string; enabled: boolean }[] = [];
  const [onScreen, setOnScreen] = createSignal(true);
  const [prompt, setPrompt] = createSignal<CompanionPrompt>({
    scope: 'puzzle-review',
    key: 'started',
    query: { concept: 'puzzleStarted', game: 'sokoban' },
  });
  const { clock } = renderUi(() => (
    <CompanionVoiceProvider
      createDialogue={createCompanionDialogue}
      value={(args) => {
        createEffect(args, (line) => {
          lines.push(line);
        });
        return { isLoading: () => false, isSpeaking: () => false };
      }}
    >
      <SurfaceStackProvider>
        <Show when={onScreen()}>
          <SpeakingAvatar message="On screen" prompt={prompt()} />
        </Show>
      </SurfaceStackProvider>
    </CompanionVoiceProvider>
  ));
  const advance = (ms: number) => {
    flush();
    clock.advance(ms);
    flush();
  };
  const speaking = () => lines.at(-1)?.enabled === true;
  return { lines, setOnScreen, setPrompt, advance, speaking };
}

test('puzzle-review and pack silence on unmount and scope transition, while bot to puzzle keeps playing', async () => {
  const { lines, setOnScreen, setPrompt, advance, speaking } =
    mountCompanionScopeHarness();
  await Promise.resolve();
  advance(2000);
  expect(speaking()).toBe(true);

  setOnScreen(false);
  advance(10);
  expect(speaking()).toBe(false);

  setPrompt({
    scope: 'pack',
    key: 'pack-step',
    query: { concept: 'puzzleHint' },
  });
  setOnScreen(true);
  advance(2000);
  expect(speaking()).toBe(true);
  const afterPack = lines.length;

  setPrompt({
    scope: 'bot',
    key: 'end',
    query: { concept: 'gameEnded', outcome: 'win' },
  });
  advance(10);
  expect(lines.slice(afterPack).some((line) => !line.enabled)).toBe(true);

  const countBeforePuzzle = lines.length;
  advance(1000);
  expect(speaking()).toBe(true);

  setPrompt({
    scope: 'puzzle',
    key: 'next',
    query: { concept: 'puzzleSolved', game: 'sokoban' },
  });
  advance(2000);
  const disabledBetweenBotAndPuzzle = lines
    .slice(countBeforePuzzle)
    .some((line) => !line.enabled);
  expect(disabledBetweenBotAndPuzzle).toBe(false);
});
