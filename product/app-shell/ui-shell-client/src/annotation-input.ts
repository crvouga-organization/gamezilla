import type { UiCuePort } from '@platform/ui-client/theme-context';
import {
  ANNOTATION_TOOLS,
  type AnnotationInk,
  type AnnotationStroke,
  type AnnotationTool,
  arrowEndpoints,
  type NormalizedPoint,
  normalizePointInBox,
  strokePixelRect,
} from '@product/feedback-shared/annotation';
import { createSignal } from 'solid-js';
import { isMarkKey } from './private-content-host';

type CanvasInput = {
  readonly getCanvas: () => HTMLCanvasElement | undefined;
  readonly tool: () => AnnotationTool;
  readonly ink: () => AnnotationInk;
  readonly history: ReturnType<typeof useStrokeHistory>;
};

function bindCanvasPointer(args: CanvasInput) {
  let pointerId: number | null = null;
  const ptOf = (canvas: HTMLCanvasElement, e: PointerEvent) =>
    normalizePointInBox(canvas.getBoundingClientRect(), e.clientX, e.clientY);
  return {
    onDown: (e: PointerEvent): void => {
      const canvas = args.getCanvas();
      if (!canvas || args.history.active()) return;
      e.preventDefault();
      pointerId = e.pointerId;
      canvas.setPointerCapture?.(e.pointerId);
      args.history.setActive({
        tool: args.tool(),
        ink: args.ink(),
        points: [ptOf(canvas, e)],
      });
    },
    onMove: (e: PointerEvent): void => {
      const canvas = args.getCanvas();
      const cur = args.history.active();
      if (!canvas || !cur || pointerId !== e.pointerId) return;
      const pt = ptOf(canvas, e);
      const points =
        cur.tool === 'pen' || cur.tool === 'highlight'
          ? [...cur.points, pt]
          : [cur.points[0] ?? pt, pt];
      args.history.setActive({ ...cur, points });
    },
    onUp: (e: PointerEvent): void => {
      const cur = args.history.active();
      if (!cur || pointerId !== e.pointerId) return;
      pointerId = null;
      args.history.setActive(null);
      args.history.push(cur);
    },
  };
}

const DIRECTIONS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function movePoint(point: NormalizedPoint, event: KeyboardEvent) {
  const direction = DIRECTIONS[event.key];
  if (!direction) return null;
  const step = event.shiftKey ? 10 : 1;
  const shift = (n: number, delta: number) =>
    Math.min(100, Math.max(0, Math.round(n * 100) + step * delta)) / 100;
  return { x: shift(point.x, direction[0]), y: shift(point.y, direction[1]) };
}

function drawable(
  stroke: AnnotationStroke,
  canvas: HTMLCanvasElement
): boolean {
  if (stroke.tool === 'arrow') return arrowEndpoints(stroke, canvas) !== null;
  const rect = strokePixelRect(stroke, canvas);
  const min = stroke.tool === 'blur' ? 4 : 2;
  return !!rect && rect.width >= min && rect.height >= min;
}

function toolName(tool: AnnotationTool) {
  return ANNOTATION_TOOLS.find((entry) => entry.id === tool)?.label;
}

function useKeyboardMark(args: CanvasInput) {
  const [cursor, setCursor] = createSignal<NormalizedPoint>({ x: 0.5, y: 0.5 });
  const [pending, setPending] = createSignal(false);
  const { setMessage } = args.history;
  const supported = () => args.tool() !== 'pen' && args.tool() !== 'highlight';
  const finish = (status: string) => {
    args.history.setActive(null);
    setPending(false);
    setMessage(status);
  };
  const place = (canvas: HTMLCanvasElement) => {
    const active = args.history.active();
    if (!active) {
      const points = [cursor()];
      args.history.setActive({ tool: args.tool(), ink: args.ink(), points });
      setPending(true);
      setMessage('');
    } else if (!drawable(active, canvas)) {
      setMessage(
        active.tool === 'arrow'
          ? 'Move the endpoint farther.'
          : 'Move both across and down.'
      );
    } else {
      args.history.push(active);
      finish(`${toolName(active.tool)} added.`);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const canvas = args.getCanvas();
    if (!canvas || !supported() || !isMarkKey(event, DIRECTIONS)) return;
    const active = args.history.active();
    if (active && !pending()) return;
    const next = movePoint(cursor(), event);
    event.preventDefault();
    if (next) {
      setMessage('');
      setCursor(next);
      if (active)
        args.history.setActive({
          ...active,
          points: [active.points[0] ?? next, next],
        });
    } else if (!event.repeat) place(canvas);
  };
  return {
    onKeyDown,
    pending,
    supported,
    cursor,
    cancel: () => {
      if (pending()) finish('Mark canceled.');
    },
  };
}

export function useCanvasInput(args: CanvasInput) {
  const keys = useKeyboardMark(args);
  const [focused, setFocused] = createSignal(false);
  const status = () => {
    const { x, y } = keys.cursor();
    const step = keys.pending() ? 'Set end.' : 'Set start.';
    const action =
      args.history.message() || `${toolName(args.tool())}. ${step}`;
    return `${action} ${Math.round(x * 100)}% across, ${Math.round(y * 100)}% down.`;
  };
  return {
    ...bindCanvasPointer(args),
    ...keys,
    focused,
    onFocus: () => {
      args.history.setMessage('');
      setFocused(true);
    },
    onBlur: () => setFocused(false),
    status,
    crosshair: () => (focused() && keys.supported() ? keys.cursor() : null),
  };
}

export function useStrokeHistory(cue: UiCuePort) {
  const [message, setMessage] = createSignal('');
  const [strokes, setStrokes] = createSignal<readonly AnnotationStroke[]>([]);
  const [undone, setUndone] = createSignal<readonly AnnotationStroke[]>([]);
  const [active, setActive] = createSignal<AnnotationStroke | null>(null);
  return {
    message,
    setMessage,
    strokes,
    undone,
    active,
    setActive,
    push: (stroke: AnnotationStroke): void => {
      setStrokes([...strokes(), stroke]);
      setUndone([]);
    },
    undo: (): void => {
      const last = strokes().at(-1);
      if (!last || active()) return;
      cue('back');
      setMessage(`${toolName(last.tool)} removed.`);
      setStrokes(strokes().slice(0, -1));
      setUndone([...undone(), last]);
    },
    redo: (): void => {
      const last = undone().at(-1);
      if (!last || active()) return;
      cue('forward');
      setMessage(`${toolName(last.tool)} restored.`);
      setUndone(undone().slice(0, -1));
      setStrokes([...strokes(), last]);
    },
    clear: (): void => {
      cue('press-destructive');
      setStrokes([]);
      setUndone([]);
    },
  };
}
