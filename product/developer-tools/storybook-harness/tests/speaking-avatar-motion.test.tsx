import { afterEach, expect, test } from 'bun:test';
import { SpeakingAvatar } from '@pkgs/ui-root-client-ts/speaking-avatar';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { mustQuery, renderUi } from './render';

afterEach(cleanup);

const face = () => mustQuery('[data-component="CompanionFace"]');
const mouth = () => mustQuery('[data-companion-mouth]');
const crown = () => mustQuery('[data-companion-crown]');
const bubble = () => mustQuery('[data-component="SpeechBubble"]');

test('speaking uses the recording length across mouth, head, and crown and releases when playback stops', () => {
  const [speaking, setSpeaking] = createSignal(false);
  const [solved, setSolved] = createSignal(false);
  const [envelope, setEnvelope] = createSignal<readonly number[] | null>(null);
  renderUi(() => (
    <SpeakingAvatar
      message="One more move. Can you see it?"
      mood={solved() ? 'delighted' : 'curious'}
      speaker={() => ({
        isLoading: () => false,
        isSpeaking: speaking,
        durationMs: () => 2450,
        envelope,
      })}
    />
  ));
  expect(mouth().getAnimations()).toHaveLength(0);
  expect(crown().getAnimations()).toHaveLength(0);
  setSpeaking(true);
  flush();
  const animation = mouth().getAnimations()[0];
  expect(animation?.effect?.getTiming().duration).toBe(2450);
  expect(crown().getAnimations()[0]?.effect?.getTiming().duration).toBe(2450);
  expect(face()).toHaveAttribute('data-speaking', 'true');
  expect(face()).toHaveAttribute('data-choreographed', 'true');
  expect(bubble()).toHaveAttribute('data-speaking', 'true');
  expect(mustQuery('[data-speech-caption]')).toHaveTextContent(
    'One more move. Can you see it?'
  );
  expect(document.querySelector('[data-speech-detail]')).toBeNull();
  setSolved(true);
  flush();
  expect(face()).toHaveAttribute('data-mood', 'curious');
  expect(mouth().getAnimations()[0]).toBe(animation);
  setEnvelope([0.1, 0.85, 0.4, 0.05]);
  flush();
  expect(mouth().getAnimations()).toHaveLength(1);
  setSpeaking(false);
  flush();
  expect(mouth().getAnimations()).toHaveLength(0);
  expect(crown().getAnimations()).toHaveLength(0);
  expect(face()).toHaveAttribute('data-speaking', 'false');
  expect(face()).toHaveAttribute('data-choreographed', 'false');
  expect(face()).toHaveAttribute('data-mood', 'delighted');
  expect(document.querySelector('[data-speech-caption]')).toBeNull();
});

test('a new reaction replaces the previous one and a standing remark stays still', () => {
  const [text, setText] = createSignal('Try again.');
  const [hushed, setHushed] = createSignal(false);
  renderUi(() => (
    <SpeakingAvatar
      message={text()}
      mood={text() === 'Try again.' ? 'kind' : 'delighted'}
      hushed={hushed()}
    />
  ));
  const first = face().getAnimations()[0];
  expect(first).toBeDefined();
  setText('You made it!');
  flush();
  expect(first?.playState).toBe('idle');
  expect(face().getAnimations()).toHaveLength(1);
  expect(face().getAnimations()[0]?.effect?.getTiming().duration).not.toBe(
    first?.effect?.getTiming().duration
  );
  setHushed(true);
  setText('Line up four.');
  flush();
  expect(face().getAnimations()).toHaveLength(0);
  setHushed(false);
  flush();
  expect(face().getAnimations()).toHaveLength(0);
});

test('reduced motion keeps expression and captions with no timed gestures', () => {
  renderUi(() => (
    <ThemeProvider reducedMotion>
      <SpeakingAvatar
        message="You made it!"
        mood="delighted"
        speaker={() => ({
          isLoading: () => false,
          isSpeaking: () => true,
          durationMs: () => 2450,
        })}
      />
    </ThemeProvider>
  ));
  expect(face()).toHaveAttribute('data-motion', 'reduced');
  expect(face()).toHaveAttribute('data-mood', 'delighted');
  expect(mustQuery('[data-speech-caption]')).toHaveTextContent('You made it!');
  expect(face().getAnimations()).toHaveLength(0);
  expect(mouth().getAnimations()).toHaveLength(0);
});
