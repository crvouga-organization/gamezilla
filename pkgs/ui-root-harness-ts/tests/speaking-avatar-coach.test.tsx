import { expect, test } from 'bun:test';
import { createCoachDialogue } from '@pkgs/game-coach-shared-ts/coach-dialogue';
import {
  type CoachPrompt,
  CoachVoiceProvider,
} from '@pkgs/ui-root-client-ts/coach-voice';
import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createEffect, createSignal, flush } from 'solid-js';
import { renderUi } from './render';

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
  expect(said).toEqual(["Let's play."]);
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
  expect(said).toEqual(["Let's play."]);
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
  expect(said).toEqual(['How many lines cross the center?']);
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
  expect(said).toEqual([
    'How many lines cross the center?',
    "Well played. That one's yours.",
  ]);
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
  expect(said).toEqual(['Where did they threaten four?']);
});

test('a quiet position gets one nudge, and leaving the table cancels the next one', async () => {
  const { advance, said, setPrompt, setSpeaking } = await renderConversation();
  setPrompt({
    scope: 'bot',
    key: 'idle',
    query: { concept: 'observing' },
    idle: { concept: 'botIdle' },
  });
  advance(17900);
  expect(said).toEqual([]);
  advance(100);
  advance(300);
  expect(said).toHaveLength(1);
  setSpeaking(false);
  advance(45000);
  expect(said).toHaveLength(1);
  setPrompt({
    scope: 'bot',
    key: 'b',
    query: { concept: 'observing' },
    idle: { concept: 'botIdle' },
  });
  advance(17500);
  setPrompt({ scope: 'review', key: 'c', query: { concept: 'observing' } });
  advance(20000);
  expect(said).toHaveLength(1);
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
