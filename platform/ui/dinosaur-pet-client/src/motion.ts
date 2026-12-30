import type { DinosaurParts } from './catalog';
import type { display } from './display';
import { type Performance, performanceFrame } from './performance';

type Renderer = NonNullable<ReturnType<typeof display>>;
export type Snapshot = {
  look: DinosaurParts;
  happy: boolean;
  reduce: boolean;
  cue: Performance;
};

function camera(canvas: HTMLCanvasElement, draw: () => void) {
  let start: number | undefined,
    origin = 0,
    drag = false;
  const view = { yaw: -0.524 };
  const down = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    start = event.clientX;
    origin = view.yaw;
    drag = false;
    if (typeof canvas.setPointerCapture === 'function')
      canvas.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    if (start === undefined || !event.isPrimary) return;
    const dx = event.clientX - start;
    if (!drag && Math.abs(dx) < 5) return;
    drag = true;
    view.yaw = origin + dx * 0.018;
    draw();
  };
  const up = () => {
    start = undefined;
  };
  const tap = (event: MouseEvent) => {
    if (drag && event.detail !== 0) event.stopPropagation();
    drag = false;
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') view.yaw -= Math.PI / 8;
    else if (event.key === 'ArrowRight') view.yaw += Math.PI / 8;
    else if (event.key === 'Home') view.yaw = -0.524;
    else return;
    event.preventDefault();
    draw();
  };
  const button = canvas.closest('button');
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('lostpointercapture', up);
  button?.addEventListener('click', tap, true);
  button?.addEventListener('keydown', key);
  return {
    view,
    dispose() {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('lostpointercapture', up);
      button?.removeEventListener('click', tap, true);
      button?.removeEventListener('keydown', key);
    },
  };
}

export type Visibility = (doc: Document) => {
  isHidden: () => boolean;
  onVisibility: (refresh: () => void) => () => void;
};

function playback(
  canvas: HTMLCanvasElement,
  interval: () => number,
  step: (dt: number) => void,
  visibility?: Visibility
) {
  const host = canvas.ownerDocument.defaultView;
  const page = visibility?.(canvas.ownerDocument);
  let frame = 0,
    last = 0,
    enabled = false,
    shown = true;
  const player = {
    tick(now: number) {
      if (now - last >= interval()) {
        step(Math.min(150, now - last) * 0.001);
        last = now;
      }
      if (enabled) frame = host?.requestAnimationFrame(player.tick) ?? 0;
    },
  };
  const schedule = () => {
    host?.cancelAnimationFrame(frame);
    if (enabled && shown && !page?.isHidden())
      frame = host?.requestAnimationFrame(player.tick) ?? 0;
  };
  const observer =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          shown = entries.some((e) => e.isIntersecting);
          schedule();
        })
      : null;
  observer?.observe(canvas);
  const unsubscribe = page?.onVisibility(schedule);
  return {
    set(active: boolean) {
      if (enabled === active) return;
      enabled = active;
      schedule();
    },
    dispose() {
      host?.cancelAnimationFrame(frame);
      enabled = false;
      observer?.disconnect();
      unsubscribe?.();
    },
  };
}
export function animate(
  canvas: HTMLCanvasElement,
  render: Renderer,
  mode: 'profile' | 'studio',
  visibility?: Visibility
) {
  const portrait = mode === 'profile';
  let age = 0,
    elapsed = 0;
  let state: Snapshot | undefined;
  const draw = () => {
    if (!state) return;
    const { cue, look, reduce } = state;
    const frame = performanceFrame(look, cue, elapsed, reduce ? 0.72 : age);
    const yaw = cue.facing ?? cameraRig?.view.yaw ?? -0.47;
    try {
      render.draw(yaw, portrait ? 0.086 : 0.145, frame);
    } catch {
      canvas.dispatchEvent(new Event('webglcontextlost'));
    }
  };
  const cameraRig = portrait ? null : camera(canvas, draw);
  const loop = playback(
    canvas,
    render.interval,
    (dt) => {
      elapsed += dt;
      age += dt;
      draw();
    },
    visibility
  );
  return {
    update(next: Snapshot) {
      if (
        next.cue.encounter !== state?.cue.encounter ||
        next.cue.turn !== state?.cue.turn ||
        next.cue.action !== state?.cue.action
      )
        age = 0;
      if (
        cameraRig &&
        next.cue.action === 'idle' &&
        next.cue.turn !== state?.cue.turn
      )
        cameraRig.view.yaw = -0.524;
      if (next.reduce) elapsed = 0;
      if (state?.look !== next.look || state.happy !== next.happy)
        render.sculpt(next.look, next.happy);
      state = next;
      loop.set(!next.reduce);
      draw();
    },
    dispose() {
      loop.dispose();
      cameraRig?.dispose();
      render.dispose();
    },
  };
}

type Hints = {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  connection?: { saveData?: boolean };
};
export type Preference = 'auto' | 'flat' | 'retry';

export function quality(hints: Hints, preference: Preference = 'auto') {
  const cores = hints.hardwareConcurrency ?? 0;
  const memory = hints.deviceMemory ?? 0;
  const limited = (max: number) =>
    (cores > 0 && cores <= max) || (memory > 0 && memory <= max);
  if (preference === 'flat') return 'flat';
  if (preference === 'retry') return 'light';
  if (hints.connection?.saveData || limited(2)) return 'flat';
  return limited(4) ? 'light' : 'full';
}

export function frameBudget(tier: 'light' | 'full') {
  let slow = 0;
  let interval = tier === 'light' ? 66 : 40;
  return {
    interval: () => interval,
    presented(ms: number) {
      slow = ms >= 150 ? slow + 1 : 0;
      if (slow === 3) interval = 100;
      return slow < 6;
    },
  };
}

export function whenVisible(
  node: HTMLCanvasElement,
  start: () => void,
  visibility?: Visibility
) {
  const page = visibility?.(node.ownerDocument);
  let visible = typeof IntersectionObserver !== 'function';
  let stopped = false;
  const observer = visible
    ? null
    : new IntersectionObserver((entries) => {
        visible = entries.at(-1)?.isIntersecting ?? false;
        check();
      });
  const unsubscribe = page?.onVisibility(check);
  const cancel = () => {
    stopped = true;
    observer?.disconnect();
    unsubscribe?.();
  };
  function check() {
    if (!stopped && visible && !page?.isHidden()) {
      cancel();
      start();
    }
  }
  observer?.observe(node);
  check();
  return cancel;
}
