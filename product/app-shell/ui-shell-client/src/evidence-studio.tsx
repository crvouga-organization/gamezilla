import { createSteadyEffect } from '@platform/clock-client/steady';
import { Button } from '@platform/ui-client/button';
import { FocusTrap } from '@platform/ui-client/focus-trap';
import {
  ArrowDownIcon,
  ArrowUpIcon,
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
} from '@platform/ui-client/icons';
import { moveFocus } from '@platform/ui-client/move-focus';
import { useUiCue } from '@platform/ui-client/theme-context';
import {
  ANNOTATION_INKS,
  ANNOTATION_TOOLS,
  type AnnotationInk,
  type AnnotationTool,
} from '@product/feedback-shared/annotation';
import type { ScreenshotFile } from '@product/feedback-shared/screenshots';
import type {
  BugReportAnnotation,
  BugReportSubject,
} from '@product/feedback-shared/types';
import type { JSX } from '@solidjs/web';
import {
  createSignal,
  createUniqueId,
  For,
  flush,
  Show,
  untrack,
} from 'solid-js';
import { useStrokeHistory } from './annotation-input';
import { renderPickerCanvas, useCanvasSession } from './evidence';
import styles from './evidence-studio.module.css';
import { inspectElementAt, pinName, usePinList } from './feedback-subject';
import { submissionShortcuts } from './private-content-host';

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

function ToolIcon(props: { readonly tool: AnnotationTool }): JSX.Element {
  if (props.tool === 'arrow') return <ArrowUpRightIcon size="sm" />;
  if (props.tool === 'pen') return <SquarePenIcon size="sm" />;
  if (props.tool === 'rect') return <Maximize2Icon size="sm" />;
  if (props.tool === 'highlight') return <PaintbrushIcon size="sm" />;
  return <EyeOffIcon size="sm" />;
}

const HISTORY_CONTROLS = [
  { action: 'undo', label: 'Undo annotation', Icon: UndoIcon },
  { action: 'redo', label: 'Redo annotation', Icon: RedoIcon },
  { action: 'clear', label: 'Clear annotations', Icon: Trash2Icon },
] as const;

function HistoryControls(props: {
  readonly history: ReturnType<typeof useStrokeHistory>;
  readonly disabled: boolean;
}): JSX.Element {
  const { undone, strokes } = props.history;
  return (
    <div class={styles['headerActions']}>
      <For each={HISTORY_CONTROLS}>
        {({ action, label, Icon }) => (
          <button
            type="button"
            class={styles['iconBtn']}
            aria-label={label}
            disabled={
              props.disabled ||
              !(action === 'redo' ? undone() : strokes()).length
            }
            onClick={props.history[action]}
            data-testid={`annotator-${action}`}
          >
            <Icon size="sm" />
          </button>
        )}
      </For>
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
            >
              <Show when={props.ink === entry.id}>
                <CheckIcon size="md" tone="inherit" bold />
              </Show>
            </button>
          )}
        </For>
      </div>
    </div>
  );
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
        cue="cancel"
        disabled={props.saving}
        onClick={props.onCancel}
        dataSet={{ testid: 'annotator-cancel' }}
      />
      <HistoryControls
        history={props.history}
        disabled={props.saving || !!props.history.active()}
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

function AnnotationStage(props: {
  readonly session: ReturnType<typeof useCanvasSession>;
}): JSX.Element {
  const session = props.session;
  const help = createUniqueId();
  const instructions = () => session.focused() || session.pending();
  return (
    <>
      <div class={styles['stage']}>
        <div
          class={styles['canvasFrame']}
          style={session.frame()}
          hidden={!session.ready()}
        >
          <canvas
            ref={session.setCanvas}
            class={styles['canvas']}
            data-testid="annotator-canvas"
            data-ready={String(session.ready())}
            role="application"
            tabindex={0}
            aria-label="Screenshot annotation canvas"
            aria-describedby={help}
            onFocus={session.onFocus}
            onBlur={session.onBlur}
            onKeyDown={session.onKeyDown}
            onPointerDown={session.onDown}
            onPointerMove={session.onMove}
            onPointerUp={session.onUp}
            onPointerCancel={session.onUp}
          />
          <Show when={session.crosshair()}>
            {(point) => (
              <span
                class={styles['crosshair']}
                aria-hidden="true"
                style={{
                  left: `${point().x * 100}%`,
                  top: `${point().y * 100}%`,
                }}
              />
            )}
          </Show>
        </div>
      </div>
      <div class={instructions() ? styles['canvasHelp'] : 'sr-only'}>
        <span id={help} data-testid="annotator-instructions">
          {session.supported()
            ? 'Arrow keys move. Hold Shift for larger steps. Enter sets each end. Escape cancels a mark.'
            : 'Choose Arrow, Box or Blur to mark with the keyboard.'}
        </span>
        <span role="status" aria-atomic="true" data-testid="annotator-status">
          {session.supported() && instructions() ? session.status() : ''}
        </span>
      </div>
    </>
  );
}

/** Full-screen screenshot markup studio with arrows, pen, boxes, highlighter, and privacy blur. */
export function ScreenshotAnnotator(
  props: ScreenshotAnnotatorProps
): JSX.Element {
  const [tool, setTool] = createSignal<AnnotationTool>('arrow');
  const [ink, setInk] = createSignal<AnnotationInk>('red');
  const cue = useUiCue();
  const history = useStrokeHistory(cue);
  const session = useCanvasSession(props, tool, ink, history);
  const onKeyDown = submissionShortcuts({
    onSubmit: () => {
      if (!session.ready() || session.saving() || history.active()) return;
      cue('press-primary');
      void session.save();
    },
    onUndo: () => (session.pending() ? session.cancel() : history.undo()),
    onRedo: history.redo,
  });
  return (
    <div
      class={styles['backdrop']}
      data-testid="screenshot-annotator"
      data-feedback-root=""
      onKeyDown={onKeyDown}
    >
      <FocusTrap
        active
        label="Mark up screenshot"
        onEscape={() => {
          if (session.saving()) return;
          cue('cancel');
          if (session.pending()) session.cancel();
          else props.onCancel();
        }}
      >
        <AnnotatorTopBar
          history={history}
          ready={session.ready() && !history.active()}
          saving={session.saving()}
          onCancel={() => props.onCancel()}
          onSave={() => void session.save()}
        />
        <AnnotationStage session={session} />
        <AnnotatorToolbar
          tool={tool()}
          ink={ink()}
          onTool={(next) => {
            if (next !== tool()) cue('choose');
            session.cancel();
            setTool(next);
          }}
          onInk={(next) => {
            if (next !== ink()) cue('choose');
            setInk(next);
          }}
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
        aria-pressed={props.selected ? 'true' : 'false'}
        onClick={props.onSelect}
      >
        {`#${props.pin.index} ${pinName(props.pin.subject)}`}
      </button>
      <button
        type="button"
        class={styles['pinRemove']}
        aria-label={`Remove pin ${props.pin.index}`}
        onClick={props.onRemove}
      >
        <XIcon size="xs" />
      </button>
    </span>
  );
}

function PickerTray(props: {
  readonly list: ReturnType<typeof usePinList>;
  readonly onRemove: (index: number) => void;
  readonly noteRef: (input: HTMLInputElement) => void;
}): JSX.Element {
  const { pins, selected, select, note } = props.list;
  const activePin = () =>
    pins().find((p) => p.index === selected()) ?? pins().at(-1);
  return (
    <div class={styles['pickerTray']} data-testid="element-picker-tray">
      <div class={styles['pins']}>
        <For each={pins()}>
          {(pin) => (
            <PickerPinChip
              pin={pin}
              selected={pin.index === activePin()?.index}
              onSelect={() => select(pin)}
              onRemove={() => props.onRemove(pin.index)}
            />
          )}
        </For>
      </div>
      <Show when={activePin()}>
        {(active) => (
          <label class="box gap-1 text textLabel">
            Note for pin {active().index}
            <input
              ref={props.noteRef}
              type="text"
              class={styles['noteInput']}
              data-testid="element-picker-note"
              placeholder="Optional"
              value={active().note ?? ''}
              onInput={(e) => note(active().index, e.currentTarget.value)}
            />
          </label>
        )}
      </Show>
    </div>
  );
}

function PickerInfo(props: {
  readonly hovered: BugReportSubject | null;
  readonly status: string;
}): JSX.Element {
  return (
    <div class={styles['pickerInfo']}>
      <CompassIcon size="sm" tone="tint" />
      <span
        class={props.hovered ? 'sr-only' : styles['pickerLabel']}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="element-picker-status"
      >
        {props.status}
      </span>
      <Show when={props.hovered}>
        {(item) => (
          <>
            <span
              class={styles['pickerLabel']}
              data-testid="element-picker-label"
            >
              {pinName(item())}
            </span>
            <span class={styles['pickerMeta']}>
              {`${item().box.width}×${item().box.height}`}
            </span>
          </>
        )}
      </Show>
    </div>
  );
}

function PickerActions(props: {
  readonly atTop: boolean;
  readonly onMove: () => void;
  readonly pinCount: number;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  return (
    <div class={styles['pickerActions']}>
      <Button
        variant="outline"
        size="sm"
        icon={props.atTop ? ArrowDownIcon : ArrowUpIcon}
        title={props.atTop ? 'Move to bottom' : 'Move to top'}
        cue={props.atTop ? 'step-down' : 'step-up'}
        onClick={props.onMove}
        dataSet={{ testid: 'element-picker-move' }}
      />
      <Button
        variant="ghost"
        size="sm"
        title="Cancel"
        cue="cancel"
        onClick={props.onCancel}
        dataSet={{ testid: 'element-picker-cancel' }}
      />
      <Button
        intent="primary"
        size="sm"
        icon={CheckIcon}
        title={props.pinCount > 0 ? `Done (${props.pinCount})` : 'Done'}
        cue="none"
        onClick={props.onConfirm}
        dataSet={{ testid: 'element-picker-done' }}
      />
    </div>
  );
}

function PickerChooser(props: {
  readonly list: ReturnType<typeof usePinList>;
  readonly selectRef: (el: HTMLSelectElement) => void;
  readonly onPreview: (subject: BugReportSubject | null) => void;
  readonly onAdd: (subject: BugReportSubject | null) => void;
}): JSX.Element {
  const cue = useUiCue();
  type Choices = ReturnType<typeof props.list.choices>;
  const [choices, setChoices] = createSignal<Choices>([]);
  const [choice, setChoice] = createSignal<Element | undefined>(undefined);
  const refresh = (select: HTMLSelectElement) => {
    setChoices(props.list.choices(select.ownerDocument));
    setChoice(undefined);
    select.value = '';
    props.onPreview(null);
  };
  const preview = (select: HTMLSelectElement) => {
    const item = choices()[select.selectedIndex - 1];
    if (item) cue('picker-select');
    setChoice(item?.target);
    props.onPreview(item ? props.list.inspect(item.target) : null);
  };
  return (
    <div class={styles['pickerInfo']}>
      <select
        ref={props.selectRef}
        class={styles['pickerTarget']}
        aria-label="Choose an item to pin"
        data-testid="element-picker-target"
        onFocus={(e) => refresh(e.currentTarget)}
        onChange={(e) => preview(e.currentTarget)}
      >
        <option value="">Choose an item</option>
        <For each={choices()}>
          {(item, index) => <option value={index() + 1}>{item.label}</option>}
        </For>
      </select>
      <Button
        variant="outline"
        size="sm"
        title="Add pin"
        cue="none"
        disabled={!choice()}
        onClick={() => {
          const target = choice();
          props.onAdd(target ? props.list.inspect(target) : null);
        }}
        dataSet={{ testid: 'element-picker-add' }}
      />
    </div>
  );
}

function PickerHud(props: {
  readonly hovered: BugReportSubject | null;
  readonly list: ReturnType<typeof usePinList>;
  readonly onPreview: (subject: BugReportSubject | null) => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  const [atTop, setAtTop] = createSignal(false);
  const stop = (e: Event): void => e.stopPropagation();
  let chooser: HTMLSelectElement | undefined;
  let note: HTMLInputElement | undefined;
  const add = (subject: BugReportSubject | null) => {
    props.onPreview(null);
    const added = props.list.add(subject);
    flush();
    moveFocus(added ? note : chooser);
  };
  return (
    <div
      class={styles['pickerHud']}
      data-placement={atTop() ? 'top' : 'bottom'}
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onClick={stop}
    >
      <PickerInfo hovered={props.hovered} status={props.list.status()} />
      <PickerChooser
        list={props.list}
        selectRef={(el) => {
          chooser = el;
        }}
        onPreview={props.onPreview}
        onAdd={add}
      />
      <PickerActions
        atTop={atTop()}
        onMove={() => setAtTop((top) => !top)}
        pinCount={props.list.pins().length}
        onCancel={props.onCancel}
        onConfirm={props.onConfirm}
      />
      <Show when={props.list.pins().length > 0}>
        <PickerTray
          list={props.list}
          noteRef={(el) => {
            note = el;
          }}
          onRemove={(index) => {
            props.list.remove(index);
            moveFocus(chooser);
          }}
        />
      </Show>
    </div>
  );
}

/** Choose an item inside the dialog or tap it on screen. */
export function ElementPickerOverlay(
  props: ElementPickerOverlayProps
): JSX.Element {
  const [hovered, setHovered] = createSignal<BugReportSubject | null>(null);
  const cue = useUiCue();
  const initial = untrack(() => props.initialAnnotations);
  const list = usePinList(initial, cue);
  let canvas: HTMLCanvasElement | undefined;
  createSteadyEffect(
    () => [hovered(), list.pins()] as const,
    ([target, pins]) => canvas && renderPickerCanvas(canvas, target, pins)
  );
  const confirm = () => {
    cue('confirm');
    props.onConfirm(list.pins());
  };
  const onTap = (event: PointerEvent): void => {
    const subject = inspectElementAt(document, event.clientX, event.clientY);
    setHovered(null);
    if (subject) list.add(subject);
  };
  return (
    <div
      class={styles['pickerOverlay']}
      data-testid="element-picker"
      data-feedback-root=""
      onKeyDown={submissionShortcuts({ onSubmit: confirm })}
      onPointerMove={(e) =>
        setHovered(inspectElementAt(document, e.clientX, e.clientY))
      }
      onPointerUp={onTap}
    >
      <FocusTrap
        active
        label="Pinpoint elements on screen"
        onEscape={() => {
          cue('cancel');
          props.onCancel();
        }}
      >
        <canvas
          class={styles['pickerCanvas']}
          ref={(el) => {
            canvas = el;
          }}
        />
        <PickerHud
          hovered={hovered()}
          list={list}
          onPreview={setHovered}
          onCancel={() => props.onCancel()}
          onConfirm={confirm}
        />
      </FocusTrap>
    </div>
  );
}
