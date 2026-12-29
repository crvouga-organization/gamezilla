// @io-wall-ok timers
import { afterAll, afterEach, expect, test } from 'bun:test';
import { createSlideBelow } from '@platform/ui-client/slide-below';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { recordResizeTargets } from './resize-targets';

const observers = recordResizeTargets();
afterEach(cleanup);
afterAll(() => observers.restore());

const BAR_PX = 57;
const BANNER_PX = 50;

type Part = 'banner' | 'title' | 'stage';
type Slid = { readonly part: Part; readonly from: unknown };

function createLayout() {
  const [banner, setBanner] = createSignal(false);
  const slid: Slid[] = [];
  let progress: number | null = null;
  const top = (part: Part): number => {
    const pushed = banner() ? BANNER_PX : 0;
    if (part === 'stage') return BAR_PX + pushed;
    return part === 'title' ? pushed : 0;
  };
  return {
    banner,
    setBanner,
    slid,
    halfway: () => {
      progress = 0.5;
    },
    measured: (part: Part) => (element: HTMLElement) => {
      Object.defineProperties(element, {
        offsetTop: { get: () => top(part) },
        animate: {
          value: (frames: Keyframe[]) => {
            slid.push({ part, from: frames[0]?.['transform'] });
            return {
              cancel: () => undefined,
              effect: { getComputedTiming: () => ({ progress }) },
            };
          },
        },
      });
    },
  };
}

function headWithStage(reducedMotion = false) {
  const { banner, setBanner, slid, halfway, measured } = createLayout();
  function Page() {
    const slide = createSlideBelow('header > *');
    const stage = measured('stage');
    return (
      <div ref={slide.column}>
        <header>
          <Show when={banner()}>
            <p ref={measured('banner')}>Spectating</p>
          </Show>
          <h1 ref={measured('title')}>Chess</h1>
        </header>
        <main
          ref={(element) => {
            stage(element);
            slide.below(element);
          }}
        />
      </div>
    );
  }
  const view = render(() => (
    <ThemeProvider reducedMotion={reducedMotion}>
      <Page />
    </ThemeProvider>
  ));
  observers.reportHeights(new Map([[view.getByRole('main'), 700]]));
  return {
    slid: () => slid.splice(0),
    halfway,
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

test('with reduced motion everything takes its new place at once', async () => {
  const page = headWithStage(true);
  await page.show(true);
  await page.show(false);
  expect(page.slid()).toEqual([]);
});
