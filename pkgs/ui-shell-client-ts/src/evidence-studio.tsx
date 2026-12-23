import {
  ANNOTATION_INKS,
  ANNOTATION_TOOLS,
  type AnnotationInk,
  type AnnotationStroke,
  type AnnotationTool,
} from '@pkgs/feedback-shared-ts/annotation';
import { MAX_ANNOTATIONS } from '@pkgs/feedback-shared-ts/bug-report';
import type {
  BugReportAnnotation,
  BugReportSubject,
  ScreenshotFile,
} from '@pkgs/feedback-shared-ts/types';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { FocusTrap } from '@pkgs/ui-root-client-ts/focus-trap';
import {
  ArrowUpRightIcon,
  CheckIcon,
  CompassIcon,
  EyeOffIcon,
  Maximize2Icon,
  PaintbrushIcon,
  RedoIcon,
  SquarePenIcon,
  Trash2Icon,
  UndoIcon,
  XIcon,
} from '@pkgs/ui-root-client-ts/icons';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, For, Match, Show, Switch } from 'solid-js';
import {
  exportAnnotatedCanvas,
  loadCanvasImage,
  renderAnnotationCanvas,
  renderPickerCanvas,
  resolveAnnotatorPalette,
} from './evidence';
import styles from './evidence-studio.module.css';
import {
  bindCanvasPointer,
  bindStudioShortcuts,
  inspectElementAt,
  reindexAnnotations,
  subjectSummary,
} from './feedback-subject';

export type ScreenshotAnnotatorProps = {
  readonly imageUrl: string;
  readonly onSave: (file: ScreenshotFile) => void;
  readonly onCancel: () => void;
};

export type ElementPickerOverlayProps = {
  readonly initialAnnotations?: readonly BugReportAnnotation[] | undefined;
  readonly onConfirm: (annotations: readonly BugReportAnnotation[]) => void;
  readonly onCancel: () => void;
};

const MAX_CANVAS_EDGE = 1280;

function ToolIcon(props: { readonly tool: AnnotationTool }): JSX.Element {
  return (
    <Switch fallback={<EyeOffIcon size="sm" />}>
      <Match when={props.tool === 'arrow'}>
        <ArrowUpRightIcon size="sm" />
      </Match>
      <Match when={props.tool === 'pen'}>
        <SquarePenIcon size="sm" />
      </Match>
      <Match when={props.tool === 'rect'}>
        <Maximize2Icon size="sm" />
      </Match>
      <Match when={props.tool === 'highlight'}>
        <PaintbrushIcon size="sm" />
      </Match>
    </Switch>
  );
}

function HistoryControls(props: {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly canClear: boolean;
  readonly disabled: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onClear: () => void;
}): JSX.Element {
  return (
    <div class={styles['headerActions']}>
      <button
        type="button"
        class={styles['iconBtn']}
        aria-label="Undo annotation"
        disabled={!props.canUndo || props.disabled}
        onClick={() => props.onUndo()}
        data-testid="annotator-undo"
      >
        <UndoIcon size="sm" />
      </button>
      <button
        type="button"
        class={styles['iconBtn']}
        aria-label="Redo annotation"
        disabled={!props.canRedo || props.disabled}
        onClick={() => props.onRedo()}
        data-testid="annotator-redo"
      >
        <RedoIcon size="sm" />
      </button>
      <button
        type="button"
        class={styles['iconBtn']}
        aria-label="Clear annotations"
        disabled={!props.canClear || props.disabled}
        onClick={() => props.onClear()}
        data-testid="annotator-clear"
      >
        <Trash2Icon size="sm" />
      </button>
    </div>
  );
}

function AnnotatorToolbar(props: {
  readonly tool: AnnotationTool;
  readonly ink: AnnotationInk;
  readonly onTool: (tool: AnnotationTool) => void;
  readonly onInk: (ink: AnnotationInk) => void;
}): JSX.Element {
  return (
    <div class={styles['toolbar']} role="toolbar" aria-label="Annotation tools">
      <div class={styles['toolGroup']}>
        <For each={ANNOTATION_TOOLS}>
          {(entry) => (
            <button
              type="button"
              class={styles['toolButton']}
              aria-pressed={props.tool === entry.id ? 'true' : 'false'}
              data-testid={`annotator-tool-${entry.id}`}
              onClick={() => props.onTool(entry.id)}
            >
              <ToolIcon tool={entry.id} />
              <span>{entry.label}</span>
            </button>
          )}
        </For>
      </div>
      <div class={styles['swatchGroup']} role="group" aria-label="Ink color">
        <For each={ANNOTATION_INKS}>
          {(entry) => (
            <button
              type="button"
              class={styles['swatch']}
              data-ink={entry.id}
              data-testid={`annotator-ink-${entry.id}`}
              aria-label={`${entry.label} ink`}
              aria-pressed={props.ink === entry.id ? 'true' : 'false'}
              onClick={() => props.onInk(entry.id)}
            />
          )}
        </For>
      </div>
    </div>
  );
}

function useKeyShortcuts(
  handlers: Parameters<typeof bindStudioShortcuts>[0]
): void {
  createEffect(
    () => undefined,
    () => bindStudioShortcuts(handlers)
  );
}

function useStrokeHistory() {
  const [strokes, setStrokes] = createSignal<readonly AnnotationStroke[]>([]);
  const [undone, setUndone] = createSignal<readonly AnnotationStroke[]>([]);
  const [active, setActive] = createSignal<AnnotationStroke | null>(null);
  return {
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
      if (!last) return;
      setStrokes(strokes().slice(0, -1));
      setUndone([...undone(), last]);
    },
    redo: (): void => {
      const last = undone().at(-1);
      if (!last) return;
      setUndone(undone().slice(0, -1));
      setStrokes([...strokes(), last]);
    },
    clear: (): void => {
      setStrokes([]);
      setUndone([]);
    },
  };
}

function paintCanvas(
  canvas: HTMLCanvasElement | undefined,
  img: HTMLImageElement | null,
  strokes: readonly AnnotationStroke[],
  cur: AnnotationStroke | null
): void {
  const view = canvas?.ownerDocument.defaultView;
  if (!canvas || !img || !view) return;
  renderAnnotationCanvas({
    document: canvas.ownerDocument,
    canvas,
    image: img,
    strokes: cur ? [...strokes, cur] : strokes,
    palette: resolveAnnotatorPalette(view),
  });
}

function useCanvasSession(
  props: ScreenshotAnnotatorProps,
  tool: () => AnnotationTool,
  ink: () => AnnotationInk,
  history: ReturnType<typeof useStrokeHistory>
) {
  const [saving, setSaving] = createSignal(false);
  const [image, setImage] = createSignal<HTMLImageElement | null>(null);
  let canvas: HTMLCanvasElement | undefined;
  createEffect(
    () => props.imageUrl,
    (url) =>
      loadCanvasImage(url, MAX_CANVAS_EDGE, (next, dims) => {
        if (canvas) Object.assign(canvas, dims);
        setImage(next);
      })
  );
  createEffect(
    () => [image(), history.strokes(), history.active()] as const,
    ([img, strokes, cur]) => paintCanvas(canvas, img, strokes, cur)
  );
  const save = async (): Promise<void> => {
    if (!canvas || !image() || saving()) return;
    setSaving(true);
    try {
      paintCanvas(canvas, image(), history.strokes(), history.active());
      const exported = await exportAnnotatedCanvas(canvas);
      if (exported) props.onSave(exported);
    } finally {
      setSaving(false);
    }
  };
  const setCanvas = (el: HTMLCanvasElement): void => {
    canvas = el;
  };
  const ptr = bindCanvasPointer({
    getCanvas: () => canvas,
    isSaving: saving,
    tool,
    ink,
    getActive: history.active,
    setActive: history.setActive,
    commit: history.push,
  });
  return { ready: () => image() !== null, saving, save, setCanvas, ...ptr };
}

function AnnotatorTopBar(props: {
  readonly history: ReturnType<typeof useStrokeHistory>;
  readonly ready: boolean;
  readonly saving: boolean;
  readonly onCancel: () => void;
  readonly onSave: () => void;
}): JSX.Element {
  return (
    <div class={styles['header']}>
      <Button
        variant="ghost"
        size="sm"
        icon={XIcon}
        title="Cancel"
        disabled={props.saving}
        onClick={props.onCancel}
        dataSet={{ testid: 'annotator-cancel' }}
      />
      <HistoryControls
        canUndo={props.history.strokes().length > 0}
        canRedo={props.history.undone().length > 0}
        canClear={props.history.strokes().length > 0}
        disabled={props.saving}
        onUndo={props.history.undo}
        onRedo={props.history.redo}
        onClear={props.history.clear}
      />
      <Button
        intent="primary"
        size="sm"
        icon={CheckIcon}
        title="Save"
        disabled={!props.ready}
        loading={props.saving}
        onClick={props.onSave}
        dataSet={{ testid: 'annotator-save' }}
      />
    </div>
  );
}

/** Full-screen screenshot markup studio with arrows, pen, boxes, highlighter, and privacy blur. */
export function ScreenshotAnnotator(
  props: ScreenshotAnnotatorProps
): JSX.Element {
  const [tool, setTool] = createSignal<AnnotationTool>('arrow');
  const [ink, setInk] = createSignal<AnnotationInk>('red');
  const history = useStrokeHistory();
  const session = useCanvasSession(props, tool, ink, history);
  useKeyShortcuts({
    onSubmit: () => void session.save(),
    onUndo: history.undo,
    onRedo: history.redo,
  });
  return (
    <div
      class={styles['backdrop']}
      data-testid="screenshot-annotator"
      data-feedback-root=""
    >
      <FocusTrap
        active
        label="Mark up screenshot"
        onEscape={() => {
          if (!session.saving()) props.onCancel();
        }}
      >
        <AnnotatorTopBar
          history={history}
          ready={session.ready()}
          saving={session.saving()}
          onCancel={() => props.onCancel()}
          onSave={() => void session.save()}
        />
        <div class={styles['stage']}>
          <canvas
            ref={session.setCanvas}
            class={styles['canvas']}
            data-testid="annotator-canvas"
            data-ready={String(session.ready())}
            aria-label="Screenshot annotation canvas"
            onPointerDown={session.onDown}
            onPointerMove={session.onMove}
            onPointerUp={session.onUp}
            onPointerCancel={session.onUp}
          />
        </div>
        <AnnotatorToolbar
          tool={tool()}
          ink={ink()}
          onTool={setTool}
          onInk={setInk}
        />
      </FocusTrap>
    </div>
  );
}

function PickerPinChip(props: {
  readonly pin: BugReportAnnotation;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onRemove: () => void;
}): JSX.Element {
  return (
    <span
      class={styles['pinChip']}
      data-selected={props.selected}
      data-testid={`element-picker-pin-${props.pin.index}`}
    >
      <button
        type="button"
        class={styles['pinSelect']}
        onClick={() => props.onSelect()}
      >
        {`#${props.pin.index} ${subjectSummary(props.pin.subject)}`}
      </button>
      <button
        type="button"
        class={styles['pinRemove']}
        aria-label={`Remove pin ${props.pin.index}`}
        onClick={() => props.onRemove()}
      >
        <XIcon size="xs" />
      </button>
    </span>
  );
}

function PickerTray(props: {
  readonly pins: readonly BugReportAnnotation[];
  readonly selectedIndex: number;
  readonly onSelect: (index: number) => void;
  readonly onRemove: (index: number) => void;
  readonly onNote: (index: number, note: string) => void;
}): JSX.Element {
  const selected = () =>
    props.pins.find((p) => p.index === props.selectedIndex) ??
    props.pins.at(-1);
  const stop = (e: Event): void => e.stopPropagation();
  return (
    <div
      role="presentation"
      class={styles['pickerTray']}
      data-testid="element-picker-tray"
      onPointerDown={stop}
      onPointerUp={stop}
      onClick={stop}
    >
      <div class={styles['pins']}>
        <For each={props.pins}>
          {(pin) => (
            <PickerPinChip
              pin={pin}
              selected={pin.index === selected()?.index}
              onSelect={() => props.onSelect(pin.index)}
              onRemove={() => props.onRemove(pin.index)}
            />
          )}
        </For>
      </div>
      <Show when={selected()}>
        {(active) => (
          <input
            type="text"
            class={styles['noteInput']}
            data-testid="element-picker-note"
            aria-label={`Note for pin ${active().index}`}
            placeholder={`Optional note for #${active().index}…`}
            value={active().note ?? ''}
            onInput={(e) => props.onNote(active().index, e.currentTarget.value)}
          />
        )}
      </Show>
    </div>
  );
}

function PickerHud(props: {
  readonly hovered: BugReportSubject | null;
  readonly pinCount: number;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  const label = (): string => {
    if (props.hovered) return subjectSummary(props.hovered);
    return props.pinCount > 0
      ? `${props.pinCount} pinned — tap another or Done`
      : 'Tap an element to pinpoint';
  };
  return (
    <div
      role="presentation"
      class={styles['pickerHud']}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <CompassIcon size="sm" tone="tint" />
      <span class={styles['pickerLabel']} data-testid="element-picker-label">
        {label()}
      </span>
      <Show when={props.hovered}>
        {(item) => (
          <span class={styles['pickerMeta']}>
            {`${item().box.width}×${item().box.height}`}
          </span>
        )}
      </Show>
      <Button
        variant="ghost"
        size="sm"
        title="Cancel"
        onClick={props.onCancel}
        dataSet={{ testid: 'element-picker-cancel' }}
      />
      <Button
        intent="primary"
        size="sm"
        icon={CheckIcon}
        title={props.pinCount > 0 ? `Done (${props.pinCount})` : 'Done'}
        onClick={props.onConfirm}
        dataSet={{ testid: 'element-picker-done' }}
      />
    </div>
  );
}

function sameSubject(a: BugReportSubject, b: BugReportSubject): boolean {
  return (
    a.box.x === b.box.x &&
    a.box.y === b.box.y &&
    a.box.width === b.box.width &&
    a.box.height === b.box.height
  );
}

function usePinList(initial: readonly BugReportAnnotation[] | undefined) {
  const [pins, setPins] = createSignal<readonly BugReportAnnotation[]>(
    reindexAnnotations(initial ?? [])
  );
  const [selected, setSelected] = createSignal((initial ?? []).length);
  return {
    pins,
    selected,
    setSelected,
    add: (subject: BugReportSubject): void => {
      const existing = pins().find((pin) => sameSubject(pin.subject, subject));
      if (existing) {
        setSelected(existing.index);
        return;
      }
      if (pins().length >= MAX_ANNOTATIONS) return;
      const next = pins().length + 1;
      setPins([...pins(), { index: next, subject }]);
      setSelected(next);
    },
    remove: (index: number): void => {
      const next = reindexAnnotations(pins().filter((p) => p.index !== index));
      setPins(next);
      setSelected(next.at(-1)?.index ?? 0);
    },
    note: (index: number, note: string): void => {
      setPins(pins().map((p) => (p.index === index ? { ...p, note } : p)));
    },
  };
}

/** Live element picker overlay that lets people tap/drag on the app to pinpoint UI elements. */
export function ElementPickerOverlay(
  props: ElementPickerOverlayProps
): JSX.Element {
  const [hovered, setHovered] = createSignal<BugReportSubject | null>(null);
  const list = usePinList(props.initialAnnotations);
  let canvas: HTMLCanvasElement | undefined;
  createEffect(
    () => [hovered(), list.pins()] as const,
    ([h, p]) => {
      if (canvas) renderPickerCanvas(canvas, h, p);
    }
  );
  useKeyShortcuts({
    onSubmit: () => props.onConfirm(list.pins()),
  });
  const onTap = (event: PointerEvent): void => {
    const subject = inspectElementAt(document, event.clientX, event.clientY);
    setHovered(subject);
    if (subject) list.add(subject);
  };
  return (
    <div
      class={styles['pickerOverlay']}
      data-testid="element-picker"
      data-feedback-root=""
      onPointerMove={(e) =>
        setHovered(inspectElementAt(document, e.clientX, e.clientY))
      }
      onPointerUp={onTap}
    >
      <FocusTrap
        active
        label="Pinpoint elements on screen"
        onEscape={() => props.onCancel()}
      >
        <canvas
          ref={(el) => {
            canvas = el;
          }}
          class={styles['pickerCanvas']}
        />
        <PickerHud
          hovered={hovered()}
          pinCount={list.pins().length}
          onCancel={() => props.onCancel()}
          onConfirm={() => props.onConfirm(list.pins())}
        />
        <Show when={list.pins().length > 0}>
          <PickerTray
            pins={list.pins()}
            selectedIndex={list.selected()}
            onSelect={list.setSelected}
            onRemove={list.remove}
            onNote={list.note}
          />
        </Show>
      </FocusTrap>
    </div>
  );
}
