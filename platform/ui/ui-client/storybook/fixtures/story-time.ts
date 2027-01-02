import { LOADING_CAPTION_MS } from '@platform/ui-shared/activity-indicator';
import { expect, waitFor } from 'storybook/test';
import { LOADING_FACE_DELAY_MS } from '../../src/use-slow-loading';

export function advanceStoryTime(canvasElement: HTMLElement, ms: number): void {
  canvasElement.dispatchEvent(
    new CustomEvent('advance-story-time', { detail: ms })
  );
}

export function outlastLoadingDelay(canvasElement: HTMLElement): void {
  advanceStoryTime(canvasElement, LOADING_FACE_DELAY_MS);
}

export async function expectWaitShown(element: HTMLElement): Promise<void> {
  await waitFor(() => expect(element).toBeVisible(), {
    timeout: 2 * LOADING_CAPTION_MS,
  });
}
