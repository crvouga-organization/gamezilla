import { afterEach, expect, test } from 'bun:test';
import { createSlideBelow } from '@platform/ui-client/slide-below';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { recordResizeTargets } from './resize-targets';

const observers = recordResizeTargets();
afterEach(() => {
  cleanup();
});

const BAR_PX = 57;
const BANNER_PX = 50;

type Slid = { readonly part: string; readonly from: unknown };

function headWithStage() {
  const [banner, setBanner] = createSignal(false);
  const slid: Slid[] = [];
  let progress: number | null = null;
  const view = render(() => {
    const slide = createSlideBelow('header > *');
    return (
      <div ref={slide.column}>
        <header>
          <Show when={banner()}>
            <p data-part="banner">Spectating</p>
          </Show>
          <h1 data-part="title">Chess</h1>
        </header>
        <main ref={slide.below} data-part="stage" />
      </div>
    );
  });
  const top = (part: string | undefined): number => {
    const pushed = view.queryByText('Spectating') === null ? 0 : BANNER_PX;
    if (part === 'stage') return BAR_PX + pushed;
    return part === 'title' ? pushed : 0;
  };
  const part = HTMLElement.prototype;
  Object.defineProperty(part, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      return top(this.dataset['part']);
    },
  });
  Object.defineProperty(part, 'animate', {
    configurable: true,
    value(this: HTMLElement, frames: Keyframe[]) {
      slid.push({
        part: this.dataset['part'] ?? '',
        from: frames[0]?.['transform'],
      });
      return {
        cancel: () => undefined,
        effect: { getComputedTiming: () => ({ progress }) },
      };
    },
  });
  const stage = view.getByRole('main');
  observers.reportHeights(new Map([[stage, 700]]));
  return {
    slid: () => slid.splice(0),
    halfway: () => {
      progress = 0.5;
    },
    show: async (value: boolean) => {
      setBanner(value);
      flush();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

// regression: space-jumps-when-control-moves
test('a banner that comes pushes everything below it from its old place, not in one jump', async () => {
  const page = headWithStage();
  await page.show(true);
  expect(page.slid()).toEqual([
    { part: 'banner', from: 'translateY(-50px)' },
    { part: 'title', from: 'translateY(-50px)' },
    { part: 'stage', from: 'translateY(-50px)' },
  ]);
  await page.show(false);
  expect(page.slid()).toEqual([
    { part: 'title', from: 'translateY(50px)' },
    { part: 'stage', from: 'translateY(50px)' },
  ]);
});

test('a banner that leaves while it still slides in turns around where it is', async () => {
  const page = headWithStage();
  await page.show(true);
  page.slid();
  page.halfway();
  await page.show(false);
  expect(page.slid()).toEqual([
    { part: 'title', from: 'translateY(25px)' },
    { part: 'stage', from: 'translateY(25px)' },
  ]);
});
