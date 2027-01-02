import { present } from '@platform/assert-shared/present';
import { Button } from '@platform/ui-client/button';
import { FileDropZone } from '@platform/ui-client/file-drop-zone';
import { Form } from '@platform/ui-client/form';
import {
  BugIcon,
  CompassIcon,
  FileIcon,
  GaugeIcon,
  ImageIcon,
  LightbulbIcon,
  PaintbrushIcon,
  SquarePenIcon,
  XIcon,
} from '@platform/ui-client/icons';
import { useUiCue } from '@platform/ui-client/theme-context';
import { ContextMenu } from '@platform/ui-command-client/context-menu';
import { Action, Command } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { FeedbackCategory } from '@product/feedback-shared/types';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { CONTEXT_MENU, sessions } from './context-menu';
import type { EvidenceDraft } from './evidence';
import styles from './evidence-studio.module.css';
import { pinName } from './feedback-subject';
import { submissionShortcuts } from './private-content-host';
import type { SubjectActions } from './subject';

export {
  ElementPickerOverlay,
  ScreenshotAnnotator,
} from './evidence-studio';

const CATEGORIES: readonly {
  readonly id: FeedbackCategory;
  readonly label: string;
}[] = [
  { id: 'bug', label: 'Bug' },
  { id: 'ui', label: 'UI' },
  { id: 'idea', label: 'Idea' },
  { id: 'perf', label: 'Perf' },
];

function fileSizeText(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  if (megabytes >= 1) return `${megabytes.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function CategoryIcon(props: { readonly id: FeedbackCategory }): JSX.Element {
  if (props.id === 'bug') return <BugIcon size="xs" />;
  if (props.id === 'ui') return <PaintbrushIcon size="xs" />;
  if (props.id === 'idea') return <LightbulbIcon size="xs" />;
  return <GaugeIcon size="xs" />;
}

type EvidenceLabels = {
  readonly label: string;
  readonly over: string;
  readonly refused: string;
  readonly hint: string;
  readonly add: string;
};

function CategoryBar(props: { readonly report: EvidenceDraft }): JSX.Element {
  const cue = useUiCue();
  const select = () => props.report.onSelectCategory;
  const busy = () => props.report.phase === 'sending';
  return (
    <Show when={select()}>
      {(onSelect) => (
        <div
          class={styles['categoryBar']}
          role="group"
          aria-label="Feedback kind"
          data-testid="bug-report-categories"
        >
          <For each={CATEGORIES}>
            {(item) => {
              const selected = () => props.report.category === item.id;
              return (
                <button
                  type="button"
                  class={styles['categoryButton']}
                  aria-pressed={selected() ? 'true' : 'false'}
                  disabled={busy()}
                  data-testid={`bug-report-category-${item.id}`}
                  onClick={() => {
                    cue('choose');
                    onSelect()(selected() ? null : item.id);
                  }}
                >
                  <CategoryIcon id={item.id} />
                  <span>{item.label}</span>
                </button>
              );
            }}
          </For>
        </div>
      )}
    </Show>
  );
}

function PinnedElements(props: {
  readonly report: EvidenceDraft;
}): JSX.Element {
  const cue = useUiCue();
  const annotations = () => props.report.annotations ?? [];
  const busy = () => props.report.phase === 'sending';
  return (
    <Show when={annotations().length > 0}>
      <div class={styles['pins']} data-testid="bug-report-annotations">
        <For each={annotations()}>
          {(pin) => (
            <span
              class={styles['pinChip']}
              data-testid={`bug-report-annotation-${pin.index}`}
            >
              <span>{`#${pin.index} ${pinName(pin.subject)}`}</span>
              <Show when={props.report.onRemoveAnnotation}>
                {(onRemove) => (
                  <button
                    type="button"
                    class={styles['pinRemove']}
                    disabled={busy()}
                    aria-label={`Remove pinned element ${pin.index}`}
                    onClick={() => {
                      cue('press-destructive');
                      onRemove()(pin.index);
                    }}
                  >
                    <XIcon size="xs" />
                  </button>
                )}
              </Show>
            </span>
          )}
        </For>
      </div>
    </Show>
  );
}

function Attachments(props: { readonly report: EvidenceDraft }): JSX.Element {
  return (
    <For each={props.report.attachments}>
      {(attachment) => (
        <Section purpose="attribute" testId="bug-report-attachment">
          <FileIcon size="sm" tone="secondary" />
          <Narrative purpose="annotation">
            {`${attachment.name} · ${fileSizeText(attachment.size)}`}
          </Narrative>
          <Command
            intent="remove-attachment"
            label={`Remove ${attachment.name}`}
            disabled={props.report.phase === 'sending'}
            run={() => props.report.onRemoveAttachment(attachment.id)}
            dataSet={{ testid: 'bug-report-remove-attachment' }}
          />
        </Section>
      )}
    </For>
  );
}

type ScreenshotCardProps = {
  readonly screenshot: EvidenceDraft['screenshots'][number];
  readonly index: number;
  readonly busy: boolean;
  readonly onAnnotate?: ((id: string) => void) | undefined;
  readonly onRemove: (id: string) => void;
};

function ScreenshotCard(props: ScreenshotCardProps): JSX.Element {
  const cue = useUiCue();
  const thumbnail = () => (
    <img
      class={styles['thumbImage']}
      src={props.screenshot.url ?? ''}
      alt={`Screenshot ${props.index + 1}`}
      width={160}
      height={120}
    />
  );
  return (
    <div class={styles['shotCard']} data-testid="bug-report-screenshot">
      <div class={styles['shotFrame']}>
        <Show
          when={props.onAnnotate && props.screenshot.url}
          fallback={thumbnail()}
        >
          <button
            type="button"
            class={styles['thumbButton']}
            disabled={props.busy}
            aria-label={`Mark up screenshot ${props.index + 1}`}
            data-testid="bug-report-annotate-screenshot"
            onClick={() => {
              cue('forward');
              props.onAnnotate?.(props.screenshot.id);
            }}
          >
            {thumbnail()}
          </button>
        </Show>
        <span class={styles['shotBadge']} aria-hidden="true">
          <SquarePenIcon size="xs" />
          <Show when={props.screenshot.annotated}>
            <span>Edited</span>
          </Show>
        </span>
      </div>
      <button
        type="button"
        class={styles['shotRemove']}
        disabled={props.busy}
        aria-label={`Remove screenshot ${props.index + 1}`}
        data-testid="bug-report-remove-screenshot"
        onClick={() => {
          cue('press-destructive');
          props.onRemove(props.screenshot.id);
        }}
      >
        <XIcon size="xs" />
      </button>
    </div>
  );
}

function ScreenshotGallery(props: {
  readonly report: EvidenceDraft;
}): JSX.Element {
  const busy = () => props.report.phase === 'sending';
  return (
    <Show when={props.report.screenshots.length > 0}>
      <div class={styles['gallery']} data-testid="bug-report-screenshots">
        <For each={props.report.screenshots}>
          {(screenshot, index) => (
            <ScreenshotCard
              screenshot={screenshot}
              index={index()}
              busy={busy()}
              onAnnotate={props.report.onAnnotateScreenshot}
              onRemove={props.report.onRemoveScreenshot}
            />
          )}
        </For>
      </div>
    </Show>
  );
}

function MediaActions(props: {
  readonly report: EvidenceDraft;
  readonly open: () => void;
  readonly add: string;
}): JSX.Element {
  const busy = () => props.report.phase === 'sending';
  return (
    <div class={styles['mediaActions']}>
      <Show when={props.report.onPickElements}>
        {(pick) => (
          <Button
            variant="outline"
            size="sm"
            icon={CompassIcon}
            title="Pinpoint"
            cue="picker-open"
            aria-label="Pinpoint element"
            disabled={busy()}
            onClick={() => pick()()}
            dataSet={{ testid: 'bug-report-pick-elements' }}
          />
        )}
      </Show>
      <Show when={props.report.onCaptureScreen}>
        {(snap) => (
          <Button
            variant="outline"
            size="sm"
            icon={ImageIcon}
            title="Snap"
            aria-label="Snap screen"
            disabled={
              busy() ||
              props.report.adding > 0 ||
              props.report.capturing === true
            }
            onClick={() => snap()()}
            dataSet={{ testid: 'bug-report-capture-screen' }}
          />
        )}
      </Show>
      <Action
        scope="item"
        purpose="alternative"
        label={props.add}
        task="create"
        disabled={busy() || props.report.capturing === true}
        pending={props.report.adding > 0}
        run={props.open}
        dataSet={{ testid: 'bug-report-add-files' }}
      />
    </div>
  );
}

function Files(props: {
  readonly labels: EvidenceLabels;
  readonly report: EvidenceDraft;
  readonly open: () => void;
}): JSX.Element {
  return (
    <Section purpose="sequence">
      <PinnedElements report={props.report} />
      <ScreenshotGallery report={props.report} />
      <MediaActions
        report={props.report}
        add={props.labels.add}
        open={props.open}
      />
      <Attachments report={props.report} />
      <Show when={props.report.compressing}>
        <Narrative
          purpose="metadata"
          update="event"
          testId="bug-report-compressing"
        >
          Compressing video…
        </Narrative>
      </Show>
      <Show when={props.report.adding > 0 && !props.report.compressing}>
        <Narrative purpose="metadata" update="event">
          Adding files…
        </Narrative>
      </Show>
      <Show when={props.report.capturing}>
        <Narrative
          purpose="metadata"
          update="event"
          testId="bug-report-capturing"
        >
          Taking screenshot…
        </Narrative>
      </Show>
      <Show
        when={
          props.report.screenshots.length === 0 &&
          !props.report.capturing &&
          props.report.adding === 0
        }
      >
        <Narrative purpose="metadata">No screenshot will be sent.</Narrative>
      </Show>
    </Section>
  );
}

function pastedFiles(event: ClipboardEvent): readonly File[] {
  const items = event.clipboardData?.items;
  if (!items) return [];
  const files: File[] = [];
  for (const item of Array.from(items)) {
    if (item.kind !== 'file') continue;
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  return files;
}

type Submission = {
  readonly draft: EvidenceDraft;
  readonly files: EvidenceLabels;
  readonly title: string;
  readonly submit: string;
  readonly submitting: string;
  readonly summary: string;
  readonly description: JSX.Element;
  readonly notices: JSX.Element;
  readonly discard: JSX.Element;
  readonly footnote?: JSX.Element | undefined;
  readonly onAdd: (files: readonly File[]) => void;
};

function handleDraftPaste(
  event: ClipboardEvent,
  busy: boolean,
  onAdd: (files: readonly File[]) => void
): void {
  if (busy) return;
  const files = pastedFiles(event);
  if (files.length === 0) return;
  event.preventDefault();
  onAdd(files);
}

/** Track a feedback draft through submission and recovery from failure. */
export function EvidenceSubmission(props: Submission): JSX.Element {
  const cue = useUiCue();
  const busy = () => props.draft.phase === 'sending';
  const onPaste = (event: ClipboardEvent): void =>
    handleDraftPaste(event, busy(), props.onAdd);
  const submit = () => {
    if (busy()) return;
    cue('press-primary');
    props.draft.onSend();
  };
  const onKeyDown = submissionShortcuts({ onSubmit: submit });
  return (
    <>
      <Supplement purpose="announcement" testId="bug-report-said">
        {props.summary}
      </Supplement>
      <FileDropZone
        label={props.files.label}
        dragLabel={props.files.over}
        rejectLabel={props.files.refused}
        disabled={busy()}
        onSelect={(files) => props.onAdd(files)}
        testId="bug-report-files"
        dataSet={{ testid: 'bug-report-drop-zone' }}
      >
        {(open) => (
          <div onPaste={onPaste} onKeyDown={onKeyDown}>
            <Form
              gap="md"
              aria-label={props.title}
              testId="bug-report-form"
              onSubmit={submit}
            >
              {props.description}
              <CategoryBar report={props.draft} />
              <Files report={props.draft} labels={props.files} open={open} />
              {props.notices}
              <Action
                purpose="primary"
                scope="step"
                label={props.submit}
                pendingLabel={props.submitting}
                task="send"
                cue="none"
                submit
                pending={busy()}
                dataSet={{ testid: 'bug-report-send' }}
              />
              {props.discard}
              {props.footnote}
            </Form>
          </div>
        )}
      </FileDropZone>
    </>
  );
}

/** Show the actions of a chosen subject in a menu beside it. */
export function SubjectTasks(props: { readonly actions: SubjectActions }) {
  const session = createMemo(() => {
    const control = present(
      sessions.get(props.actions),
      'the current subject actions'
    );
    const [state, setState] = createSignal(control.state());
    onCleanup(control.subscribe(() => setState(control.state())));
    return { state, close: control.close };
  });
  const state = () => session().state();
  return (
    <ContextMenu
      open={state().open}
      at={state().at}
      groups={state().groups}
      notice={state().notice}
      label={CONTEXT_MENU.label}
      onClose={() => session().close()}
      dataSet={{ testid: 'context-menu' }}
    />
  );
}
