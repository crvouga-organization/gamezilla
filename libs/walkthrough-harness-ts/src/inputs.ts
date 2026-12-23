// @io-wall-ok platform
import {
  type InputMark,
  inputPoint,
} from '@pkgs/experience-harness-ts/input-contracts';
import type { Page } from '@playwright/test';

export async function watchInputs(
  page: Page,
  now: () => number | undefined,
  actor: string,
  marks: InputMark[]
) {
  await page.exposeBinding(
    '__walkthroughInput',
    ({ frame }, value: unknown) => {
      const at = now();
      if (frame !== page.mainFrame() || at === undefined) return;
      const parsed = inputPoint.safeParse(value);
      if (!parsed.success) return;
      marks.push({ ...parsed.data, actor, at });
    }
  );
  await page.addInitScript(listen);
}

function isInputSender(
  value: unknown
): value is (payload: Record<string, unknown>) => unknown {
  return typeof value === 'function';
}

function listen() {
  if (window !== window.top) return;
  const send: unknown = Object.getOwnPropertyDescriptor(
    window,
    '__walkthroughInput'
  )?.value;
  const point = (
    kind: string,
    x: number,
    y: number,
    { w, h } = { w: 0, h: 0 }
  ) => {
    const v = window.visualViewport;
    const width = v?.width ?? innerWidth,
      height = v?.height ?? innerHeight;
    const left = x - (v?.offsetLeft ?? 0),
      top = y - (v?.offsetTop ?? 0);
    if (left < 0 || left > width || top < 0 || top > height) return;
    if (isInputSender(send))
      void send({ kind, x: left, y: top, w, h, width, height });
  };
  const pointer = (event: PointerEvent | WheelEvent) => {
    if (!event.isTrusted) return;
    if (event instanceof WheelEvent) {
      point('wheel', event.clientX, event.clientY);
      return;
    }
    const kinds: Record<string, string> = {
      pointerdown: event.pointerType === 'touch' ? 'tap' : 'press',
      pointerup: 'release',
      pointermove: event.buttons ? 'drag' : 'move',
    };
    const kind = kinds[event.type];
    if (kind) point(kind, event.clientX, event.clientY);
  };
  for (const type of [
    'pointerdown',
    'pointermove',
    'pointerup',
    'wheel',
  ] as const)
    window.addEventListener(type, pointer, { capture: true, passive: true });
  const focus = (event: Event) => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    if (event.type === 'focusin' && !event.target.matches(':focus-visible'))
      return;
    const box = event.target.getBoundingClientRect();
    const x = Math.max(0, box.x),
      y = Math.max(0, box.y);
    const w = Math.min(innerWidth, box.right) - x,
      h = Math.min(innerHeight, box.bottom) - y;
    if (w <= 0 || h <= 0 || h > innerHeight * 0.85)
      point('key', innerWidth / 2, innerHeight - 42);
    else point('focus', x + w / 2, y + h / 2, { w, h });
  };
  for (const type of ['keydown', 'input', 'focusin'] as const)
    window.addEventListener(type, focus, true);
}
