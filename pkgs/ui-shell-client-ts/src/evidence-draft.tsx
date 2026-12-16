import type { FeedbackCategory } from '@pkgs/feedback-shared-ts/types';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { FileDropZone } from '@pkgs/ui-root-client-ts/file-drop-zone';
import { Form } from '@pkgs/ui-root-client-ts/form';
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
} from '@pkgs/ui-root-client-ts/icons';
import { Action, Command } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import type { EvidenceDraft } from './evidence';
import { subjectSummary } from './evidence-studio';
import styles from './evidence-studio.module.css';

export {
  ElementPickerOverlay,
  ScreenshotAnnotator,
} from './evidence-studio';

const CATEGORIES: readonly {
  readonly id: FeedbackCategory;
  readonly label: string;
}[] = [
  { id: 'bug', label: 'Bug' },
  { id: 'ui', label: 'UI polish' },
  { id: 'idea', label: 'Idea' },
  { id: 'perf', label: 'Performance' },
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
                  onClick={() => onSelect()(selected() ? null : item.id)}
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
              <span>
                {pin.note
                  ? `#${pin.index} ${subjectSummary(pin.subject)} — ${pin.note}`
                  : `#${pin.index} ${subjectSummary(pin.subject)}`}
              </span>
              <Show when={props.report.onRemoveAnnotation}>
                {(onRemove) => (
                  <button
                    type="button"
                    class={styles['pinRemove']}
                    disabled={busy()}
                    aria-label={`Remove pinned element ${pin.index}`}
                    onClick={() => onRemove()(pin.index)}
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

function ScreenshotCard(props: {
  readonly screenshot: EvidenceDraft['screenshots'][number];
  readonly index: number;
  readonly busy: boolean;
  readonly onAnnotate?: ((id: string) => void) | undefined;
  readonly onRemove: (id: string) => void;
}): JSX.Element {
  return (
    <div class={styles['shotCard']} data-testid="bug-report-screenshot">
      <Show
        when={props.onAnnotate && props.screenshot.url}
        fallback={
          <img
            class={styles['thumbImage']}
            src={props.screenshot.url ?? ''}
            alt={`Screenshot ${props.index + 1}`}
            width={160}
            height={120}
          />
        }
      >
        <button
          type="button"
          class={styles['thumbButton']}
          disabled={props.busy}
          aria-label={`Mark up screenshot ${props.index + 1}`}
          data-testid="bug-report-annotate-screenshot"
          onClick={() => props.onAnnotate?.(props.screenshot.id)}
        >
          <img
            class={styles['thumbImage']}
            src={props.screenshot.url ?? ''}
            alt={`Screenshot ${props.index + 1}`}
            width={160}
            height={120}
          />
        </button>
      </Show>
      <div class={styles['shotBar']}>
        <span class={styles['shotTag']}>
          <SquarePenIcon size="xs" />
          {props.screenshot.annotated ? 'Marked up' : `#${props.index + 1}`}
        </span>
        <Command
          intent="remove-attachment"
          label={`Remove screenshot ${props.index + 1}`}
          disabled={props.busy}
          run={() => props.onRemove(props.screenshot.id)}
          dataSet={{ testid: 'bug-report-remove-screenshot' }}
        />
      </div>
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
            title="Pinpoint element"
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
            title="Snap screen"
            disabled={busy() || props.report.adding > 0}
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
        disabled={busy()}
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
      <Narrative purpose="metadata" testId="bug-report-drop-hint">
        {props.labels.hint}
      </Narrative>
      <Show when={props.report.compressing}>
        <Narrative
          purpose="metadata"
          update="event"
          testId="bug-report-compressing"
        >
          Compressing video…
        </Narrative>
      </Show>
      <Show
        when={
          props.report.screenshots.length === 0 &&
          props.report.adding > 0 &&
          !props.report.compressing
        }
      >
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
          props.report.screenshots.length === 0 && props.report.adding === 0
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
  readonly onAdd: (files: readonly File[]) => void;
};

/** Track a feedback draft through submission and recovery from failure. */
export function EvidenceSubmission(props: Submission): JSX.Element {
  const busy = () => props.draft.phase === 'sending';
  const onPaste = (event: ClipboardEvent): void => {
    if (busy()) return;
    const files = pastedFiles(event);
    if (files.length === 0) return;
    event.preventDefault();
    props.onAdd(files);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !busy()) {
      event.preventDefault();
      props.draft.onSend();
    }
  };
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
              onSubmit={() => {
                if (!busy()) props.draft.onSend();
              }}
            >
              {props.description}
              <CategoryBar report={props.draft} />
              <Files report={props.draft} labels={props.files} open={open} />
              {props.notices}
              <Action
                scope="step"
                label={props.submit}
                pendingLabel={props.submitting}
                task="send"
                submit
                pending={busy()}
                dataSet={{ testid: 'bug-report-send' }}
              />
              {props.discard}
            </Form>
          </div>
        )}
      </FileDropZone>
    </>
  );
}
