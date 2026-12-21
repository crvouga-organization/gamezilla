import { expect, test } from 'bun:test';
import { Channel } from 'storybook/internal/channels';
import {
  PLAY_FUNCTION_THREW_EXCEPTION,
  STORY_FINISHED,
  STORY_RENDER_PHASE_CHANGED,
} from 'storybook/internal/core-events';
import { trackStoryReadiness } from '../storybook/story-readiness';

const COMPLETED = 'data-story-completed-id';

test('a reused canvas publishes only the currently completed story identity', () => {
  const channel = new Channel({});
  const canvas = document.createElement('div');
  const finish = (storyId: string) =>
    channel.emit(STORY_FINISHED, { storyId, status: 'success', reporters: [] });
  const detach = trackStoryReadiness(canvas, 'input--submit', channel);
  finish('input--submit');
  expect(canvas.getAttribute(COMPLETED)).toBe('input--submit');
  detach();
  expect(canvas.hasAttribute(COMPLETED)).toBe(false);
  const cleanup = trackStoryReadiness(canvas, 'input--reset', channel);
  finish('input--submit');
  expect(canvas.hasAttribute(COMPLETED)).toBe(false);
  finish('input--reset');
  expect(canvas.getAttribute(COMPLETED)).toBe('input--reset');
  channel.emit(STORY_RENDER_PHASE_CHANGED, {
    storyId: 'input--reset',
    newPhase: 'loading',
  });
  expect(canvas.hasAttribute(COMPLETED)).toBe(false);
  finish('input--reset');
  expect(canvas.getAttribute(COMPLETED)).toBe('input--reset');
  cleanup();
});

test('a play exception or reporter error never publishes a successful identity', () => {
  for (const mode of ['play', 'reporter']) {
    const channel = new Channel({});
    const canvas = document.createElement('div');
    const storyId = 'input--submit';
    const cleanup = trackStoryReadiness(canvas, storyId, channel);
    if (mode === 'play')
      channel.emit(PLAY_FUNCTION_THREW_EXCEPTION, { message: 'Missing form' });
    channel.emit(STORY_FINISHED, {
      storyId,
      status: mode === 'play' ? 'success' : 'error',
      reporters: [],
    });
    expect(canvas.getAttribute('data-story-status')).toBe('error');
    expect(canvas.hasAttribute(COMPLETED)).toBe(false);
    expect(canvas.hasAttribute('data-story-ready')).toBe(false);
    cleanup();
  }
});
