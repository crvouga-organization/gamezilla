import { FileDropZone } from '@pkgs/ui-root-client-ts/file-drop-zone';
import { Form } from '@pkgs/ui-root-client-ts/form';
import { FileIcon } from '@pkgs/ui-root-client-ts/icons';
import { Image } from '@pkgs/ui-root-client-ts/image';
import { Action, Command } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import type { EvidenceDraft } from './evidence';

function fileSizeText(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  if (megabytes >= 1) return `${megabytes.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

type EvidenceLabels = {
  readonly label: string;
  readonly over: string;
  readonly refused: string;
  readonly hint: string;
  readonly add: string;
};

function Attachments(props: { readonly report: EvidenceDraft }) {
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

function Screenshots(props: {
  readonly report: EvidenceDraft;
  readonly open: () => void;
  readonly add: string;
}) {
  const busy = () => props.report.phase === 'sending';
  return (
    <Section purpose="uploads" testId="bug-report-screenshots">
      <For each={props.report.screenshots}>
        {(screenshot, index) => (
          <Section purpose="attachment" testId="bug-report-screenshot">
            <Image
              src={screenshot.url ?? ''}
              alt={`Screenshot ${index() + 1}`}
              ratio="square"
              fit="cover"
              shape="control"
              size="sm"
            />
            <Command
              intent="remove-attachment"
              label={`Remove screenshot ${index() + 1}`}
              disabled={busy()}
              run={() => props.report.onRemoveScreenshot(screenshot.id)}
              dataSet={{ testid: 'bug-report-remove-screenshot' }}
            />
          </Section>
        )}
      </For>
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
    </Section>
  );
}

function Files(props: {
  readonly labels: EvidenceLabels;
  readonly report: EvidenceDraft;
  readonly open: () => void;
}) {
  return (
    <Section purpose="sequence">
      <Screenshots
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
export function EvidenceSubmission(props: Submission) {
  const busy = () => props.draft.phase === 'sending';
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
          <Form
            gap="md"
            aria-label={props.title}
            testId="bug-report-form"
            onSubmit={() => {
              if (!busy()) props.draft.onSend();
            }}
          >
            {props.description}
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
        )}
      </FileDropZone>
    </>
  );
}
