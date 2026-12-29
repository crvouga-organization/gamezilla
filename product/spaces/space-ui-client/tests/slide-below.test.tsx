// @io-wall-ok timers
import { afterAll, afterEach, expect, test } from 'bun:test';
import { recordResizeTargets } from '@platform/ui-client/testing/resize-targets';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { createSlideBelow } from '../src/space-shell/slide-below';

const observers = recordResizeTargets();
afterEach(cleanup);
afterAll(() => observers.restore());

const BAR_PX = 57;
const BANNER_PX = 50;
const LINE_PX = 20;
const PAGE_PX = 757;
const BOTTOMS = { dock: PAGE_PX, card: 400 };

type Part = 'banner' | 'title' | 'stage' | 'dock' | 'card';
type Slid = { readonly part: Part; readonly from: unknown };

function createLayout() {
  const [banner, setBanner] = createSignal(false);
  const [words, setWords] = createSignal('Online');
  const [title, setTitle] = createSignal('Chess');
  const slid: Slid[] = [];
  let progress: number | null = null;
  let reads = 0;
  const top = (part: Part): number => {
    const pushed = banner() ? BANNER_PX : 0;
    const wrapped = words().includes(' ') ? LINE_PX : 0;
    if (part === 'stage' || part === 'card') return BAR_PX + pushed + wrapped;
    return part === 'title' ? pushed : 0;
  };
  return {
    banner,
    setBanner,
    words,
    setWords,
    title,
    setTitle,
    slid,
    reads: () => reads,
    halfway: () => {
      progress = 0.5;
    },
    measured: (part: Part) => (element: HTMLElement) => {
      Object.defineProperties(element, {
        offsetTop: {
          get: () => {
            reads += 1;
            return top(part);
          },
        },
        getBoundingClientRect: {
          value: () => {
            const bottom = part === 'card' ? BOTTOMS.card : BOTTOMS.dock;
            return new DOMRect(0, top(part), 390, bottom - top(part));
          },
        },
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

function Page(props: {
  readonly layout: ReturnType<typeof createLayout>;
  readonly docked: boolean;
}) {
  const slide = createSlideBelow({
    head: 'header > *',
    growing: '[data-words]',
    foot: '[data-foot]',
  });
  return (
    <div ref={slide.column}>
      <header>
        <Show when={props.layout.banner()}>
          <p ref={(element) => props.layout.measured('banner')(element)}>
            Spectating
          </p>
        </Show>
        <h1 ref={(element) => props.layout.measured('title')(element)}>
          <Show when={props.layout.title()} keyed>
            {(title) => <span>{title}</span>}
          </Show>
          <small data-words>{props.layout.words()}</small>
        </h1>
      </header>
      <main
        ref={(element) => {
          props.layout.measured('stage')(element);
          slide.below(element);
        }}
      >
        <Show when={props.docked}>
          <div
            ref={(element) => props.layout.measured('card')(element)}
            data-foot
          />
          <div
            ref={(element) => props.layout.measured('dock')(element)}
            data-foot
          />
        </Show>
      </main>
    </div>
  );
}

function headWithStage(reducedMotion = false, docked = false) {
  const layout = createLayout();
  const view = render(() => (
    <ThemeProvider reducedMotion={reducedMotion}>
      <Page layout={layout} docked={docked} />
    </ThemeProvider>
  ));
  observers.reportHeights(new Map([[view.getByRole('main'), 700]]));
  const drawn = async (): Promise<void> => {
    flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return {
    slid: () => layout.slid.splice(0),
    reads: layout.reads,
    halfway: layout.halfway,
    show: (value: boolean) => {
      layout.setBanner(value);
      return drawn();
    },
    say: (words: string) => {
      layout.setWords(words);
      return drawn();
    },
    name: (title: string) => {
      layout.setTitle(title);
      return drawn();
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

test('what stands at the foot of the stage stays while the rest slides', async () => {
  const page = headWithStage(false, true);
  await page.show(true);
  expect(page.slid()).toEqual([
    { part: 'banner', from: 'translateY(-50px)' },
    { part: 'title', from: 'translateY(-50px)' },
    { part: 'stage', from: 'translateY(-50px)' },
    { part: 'dock', from: 'translateY(50px)' },
  ]);
  page.halfway();
  await page.show(false);
  expect(page.slid()).toEqual([
    { part: 'title', from: 'translateY(25px)' },
    { part: 'stage', from: 'translateY(25px)' },
    { part: 'dock', from: 'translateY(-25px)' },
  ]);
});

test('words that take one more line push the stage from its old place', async () => {
  const page = headWithStage();
  await page.say('No connection');
  expect(page.slid()).toEqual([{ part: 'stage', from: 'translateY(-20px)' }]);
});

test('another title in the head does not make the page measure itself', async () => {
  const page = headWithStage();
  const before = page.reads();
  await page.name('Connect Four');
  expect(page.reads()).toBe(before);
  await page.show(true);
  expect(page.reads()).toBeGreaterThan(before);
});
