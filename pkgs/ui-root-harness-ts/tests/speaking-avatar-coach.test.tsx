import { expect, test } from 'bun:test';
import { createCoachDialogue } from '@pkgs/game-coach-shared-ts/coach-dialogue';
import { coachScript } from '@pkgs/tts-root-shared-ts/coach-script';
import {
  type CoachPrompt,
  CoachVoiceProvider,
} from '@pkgs/ui-root-client-ts/coach-voice';
import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createEffect, createSignal, flush } from 'solid-js';
import { renderUi } from './render';

function spokenFrom(lines: readonly string[], text: string | undefined) {
  return text !== undefined && lines.includes(text);
}

test('only game events speak and the settings switch never replays a line', async () => {
  const said: string[] = [];
  const [text, setText] = createSignal('Welcome back');
  const [prompt, setPrompt] = createSignal<CoachPrompt>();
  const play = (key = 'game') => {
    setPrompt({ scope: 'bot', key, query: { concept: 'gameStarted' } });
    flush();
    clock.advance(300);
    flush();
  };
  const { clock } = renderUi(() => (
    <CoachVoiceProvider
      createDialogue={createCoachDialogue}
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
    </CoachVoiceProvider>
  ));
  await Promise.resolve();
  flush();
  expect(screen.getByText('Coach')).toBeInTheDocument();
  setText('Your move');
  flush();
  expect(said).toEqual([]);
  play();
  expect(said).toHaveLength(1);
  expect(spokenFrom(coachScript.start, said[0])).toBe(true);
  const greeting = said.join();
  play();
  expect(said).toHaveLength(1);
  clock.advance(9000);
  play();
  expect(said).toHaveLength(1);
  clock.advance(30000);
  fireEvent.click(screen.getByRole('button', { name: 'Coach settings' }));
  flush();
  const mute = screen.getByRole('switch', { name: 'Mute coach' });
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
  const [prompt, setPrompt] = createSignal<CoachPrompt>({
    scope: 'bot',
    key: 'a',
    query: { concept: 'board', topic: 'discCenter' },
  });
  const { clock } = renderUi(() => (
    <CoachVoiceProvider
      createDialogue={() => createCoachDialogue(ready)}
      value={(args) => {
        createEffect(args, (line) => {
          if (line.enabled) said.push(line.text);
          setSpeaking(line.enabled);
        });
        return { isLoading: () => false, isSpeaking: speaking };
      }}
    >
      <SurfaceStackProvider>
        <SpeakingAvatar message="A different coach" />
        <SpeakingAvatar message={prompt().key} prompt={prompt()} />
      </SurfaceStackProvider>
    </CoachVoiceProvider>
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
  expect(said).toEqual([coachScript.discCenter[0]]);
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
  expect(document.querySelector('[data-speech-detail]')?.textContent).toBe('c');
  expect(said).toHaveLength(1);
  setSpeaking(false);
  advance(300);
  expect(document.querySelector('[data-speech-caption]')).toBeNull();
  advance(200);
  expect(said).toHaveLength(2);
  expect(spokenFrom(coachScript.win, said[1])).toBe(true);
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
  expect(said).toEqual([coachScript.reviewBlock[0]]);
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
  expect(said).toEqual([coachScript.discCenter[0]]);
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
  expect(spokenFrom(coachScript.cratePuzzle, said[1])).toBe(true);
  setSpeaking(false);
  setPrompt({
    scope: 'bot',
    key: 'end',
    query: { concept: 'gameEnded', outcome: 'win' },
  });
  advance(1000);
  expect(said).toHaveLength(3);
  const [settings] = screen.getAllByRole('button', { name: 'Coach settings' });
  expect(settings).toBeDefined();
  if (settings) fireEvent.click(settings);
  flush();
  fireEvent.click(screen.getByRole('switch', { name: 'Mute coach' }));
  flush();
  expect(speaking()).toBe(0);
});

test('Coach only nods for a new line, even if the same text is delivered again', () => {
  const [line, setLine] = createSignal({ text: '', hushed: false });
  renderUi(() => (
    <SpeakingAvatar message={line().text} hushed={line().hushed} />
  ));
  const face = document.querySelector('[data-component="CoachFace"]');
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
  hint.setAttribute('data-coach-target', 'hint');
  const cell = document.createElement('div');
  cell.setAttribute('data-coach-cell', 'column-3');
  const elsewhere = document.createElement('div');
  elsewhere.setAttribute('data-coach-cell', 'column-4');
  document.body.append(hint, cell, elsewhere);
  setPrompt({
    scope: 'puzzle',
    key: 'stuck',
    query: { concept: 'puzzleStuck', game: 'sokoban' },
    focus: { targets: ['hint', 'request-hint'], cells: ['column-3'] },
  });
  advance(2000);
  expect(spokenFrom(coachScript.stuck, said.at(-1))).toBe(true);
  expect(hint.hasAttribute('data-coach-focus')).toBe(true);
  expect(cell.hasAttribute('data-coach-focus')).toBe(true);
  expect(elsewhere.hasAttribute('data-coach-focus')).toBe(false);
  const redrawn = document.createElement('div');
  redrawn.setAttribute('data-coach-cell', 'column-3');
  document.body.append(redrawn);
  await Promise.resolve();
  expect(redrawn.hasAttribute('data-coach-focus')).toBe(true);
  setSpeaking(false);
  advance(1300);
  expect(hint.hasAttribute('data-coach-focus')).toBe(false);
  expect(cell.hasAttribute('data-coach-focus')).toBe(false);
  expect(redrawn.hasAttribute('data-coach-focus')).toBe(false);
  for (const element of [hint, cell, elsewhere, redrawn]) element.remove();
});
