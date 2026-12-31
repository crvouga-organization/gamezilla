import { assert } from '@platform/assert-shared/singleton';
import { asLocalized } from '@platform/i18n-shared/localized-string';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { ResponseField } from '@platform/ui-semantic-client/semantic-field';
import { Alert, Alerts } from '@platform/ui-semantic-client/semantic-state';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';
import { MAX_DESCRIPTION_LENGTH } from '@product/feedback-shared/bug-report';
import type {
  BugReportAnnotation,
  FeedbackCategory,
} from '@product/feedback-shared/types';

import { EvidenceSubmission } from '@product/ui-shell-client/evidence-draft';
import { createSignal, Show } from 'solid-js';
import type { BugReportState } from './controller';
import {
  attachmentsText,
  type BugReportNotice,
  DEBUG_INFO_NOTE,
  DISCARD,
  DROP,
  descriptionFullText,
  FORM,
  noticeText,
  refusalNotice,
  screenshotsText,
  waitingText,
} from './copy';
import type { ChosenFile } from './draft-files';

export type BugReportFormViewProps = {
  description: string;
  category?: FeedbackCategory | null | undefined;
  annotations?: readonly BugReportAnnotation[] | undefined;
  screenshots: BugReportState['screenshots'];
  attachments: BugReportState['attachments'];
  /** Files chosen or dropped and still being saved. */
  adding: number;
  capturing?: boolean | undefined;
  /** Whether an oversized video is currently being compressed to fit. */
  compressing?: boolean | undefined;
  phase: BugReportState['phase'];
  notice: BugReportNotice | null;
  /** Bug reports kept on the device until they can be sent. */
  waiting: number;
  onDescribe: (description: string) => void;
  onSelectCategory?: ((category: FeedbackCategory | null) => void) | undefined;
  onPickElements?: (() => void) | undefined;
  onRemoveAnnotation?: ((index: number) => void) | undefined;
  onCaptureScreen?: (() => void) | undefined;
  onAnnotateScreenshot?: ((id: string) => void) | undefined;
  onRetryWaiting?: (() => void | Promise<void>) | undefined;
  /** Every file chosen or dropped; pictures become screenshots, the rest attachments. */
  onAddFiles: (files: readonly ChosenFile[]) => void;
  onRemoveScreenshot: (id: string) => void;
  onRemoveAttachment: (id: string) => void;
  onSend: () => void;
  /** Gives the draft up for good; asked only once the person has confirmed. */
  onDiscard: () => void;
  onClose: () => void;
};

const FULL_ID = 'bug-report-description-full';

function chosen(file: File): ChosenFile {
  return {
    name: file.name,
    contentType: file.type,
    size: file.size,
    read: async () => {
      const buffer = await file.arrayBuffer();
      assert.nonNegativeInteger(
        buffer.byteLength,
        'chosen file buffer byteLength must be a non-negative integer'
      );
      return new Uint8Array(buffer, 0, buffer.byteLength);
    },
    blob: () => Promise.resolve(file),
  };
}

function Discard(props: {
  readonly report: Pick<BugReportFormViewProps, 'phase' | 'onDiscard'>;
}) {
  const [asking, setAsking] = createSignal(false);
  return (
    <>
      <Action
        scope="step"
        purpose="request-removal"
        label={DISCARD.action}
        disabled={props.report.phase === 'sending'}
        run={() => setAsking(true)}
        dataSet={{ testid: 'bug-report-discard' }}
      />
      <Confirmation
        consequence="destructive"
        visible={asking()}
        title={DISCARD.title}
        message={DISCARD.message}
        confirmLabel={DISCARD.action}
        cancelLabel={DISCARD.keep}
        confirmDataSet={{ testid: 'bug-report-discard-confirm' }}
        cancelDataSet={{ testid: 'bug-report-discard-keep' }}
        onConfirm={() => {
          setAsking(false);
          props.report.onDiscard();
        }}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

function Description(props: {
  readonly report: Pick<
    BugReportFormViewProps,
    'description' | 'notice' | 'onDescribe' | 'phase'
  >;
}) {
  const full = () => props.report.description.length >= MAX_DESCRIPTION_LENGTH;
  return (
    <>
      <ResponseField
        meaning="report"
        limit={MAX_DESCRIPTION_LENGTH}
        accessibleName={asLocalized(FORM.label)}
        describedBy={full() ? FULL_ID : undefined}
        placeholder={asLocalized(FORM.placeholder)}
        value={props.report.description}
        onEdit={(description) => props.report.onDescribe(description)}
        disabled={props.report.phase === 'sending'}
        error={
          props.report.notice === 'describe'
            ? asLocalized(noticeText('describe'))
            : undefined
        }
        testId="bug-report-description"
      />
      <Show when={full()}>
        <Narrative
          purpose="metadata"
          update="event"
          testId="bug-report-description-full"
          id={FULL_ID}
        >
          {descriptionFullText()}
        </Narrative>
      </Show>
    </>
  );
}

function RetryWaiting(props: {
  readonly sending: boolean;
  readonly retry: () => void | Promise<void>;
}) {
  const [phase, setPhase] = createSignal<
    'idle' | 'retrying' | 'waiting' | 'failed'
  >('idle');
  const retry = async () => {
    if (phase() === 'retrying' || props.sending) return;
    setPhase('retrying');
    try {
      await props.retry();
      setPhase('waiting');
    } catch {
      setPhase('failed');
    }
  };
  return (
    <>
      <Action
        scope="item"
        purpose="alternative"
        label="Retry waiting feedback now"
        pending={phase() === 'retrying'}
        pendingLabel="Retrying…"
        disabled={props.sending || phase() === 'retrying'}
        run={() => void retry()}
        dataSet={{ testid: 'bug-report-retry-waiting' }}
      />
      <Show when={phase() === 'waiting'}>
        <Narrative purpose="annotation" update="event">
          Your remaining feedback is saved on this device. We'll try again
          automatically.
        </Narrative>
      </Show>
      <Show when={phase() === 'failed'}>
        <Alert severity="error">
          Couldn't retry your feedback. Check your connection and try again.
        </Alert>
      </Show>
    </>
  );
}

function Notices(props: {
  readonly report: Pick<
    BugReportFormViewProps,
    'notice' | 'waiting' | 'phase' | 'onRetryWaiting'
  >;
}) {
  return (
    <>
      <Alerts scope="task" lifetime="event">
        <Show when={refusalNotice(props.report.notice)}>
          {(notice) => (
            <Alert
              severity={
                notice() === 'screenshot-refresh-failed' ? 'warning' : 'error'
              }
              dataSet={{ testid: 'bug-report-notice' }}
            >
              {noticeText(notice())}
            </Alert>
          )}
        </Show>
      </Alerts>
      <Show when={props.report.waiting > 0}>
        <Alert severity="info" dataSet={{ testid: 'bug-report-waiting' }}>
          {waitingText(props.report.waiting)}
        </Alert>
        <Show when={props.report.onRetryWaiting}>
          {(retry) => (
            <RetryWaiting
              sending={props.report.phase === 'sending'}
              retry={retry()}
            />
          )}
        </Show>
      </Show>
    </>
  );
}

/**
 * The whole of a person's feedback: say what happened or what would be better, see which screenshots and
 * attachments go with it, and send. Files are added by choosing them or by
 * dropping them anywhere on the draft. Nothing else is asked of a person who
 * wants to tell the team something. Once it is sent (or kept to send later) the surface closes
 * and a toast says so; there is no "done" page.
 */
export function BugReportFormView(props: BugReportFormViewProps) {
  const said = () =>
    `${screenshotsText(props.screenshots.length)} ${attachmentsText(props.attachments.length)}`;
  return (
    <EvidenceSubmission
      draft={props}
      title={FORM.title}
      files={DROP}
      summary={said()}
      submit={FORM.send}
      submitting={FORM.sending}
      description={<Description report={props} />}
      notices={<Notices report={props} />}
      discard={<Discard report={props} />}
      footnote={
        <Narrative purpose="metadata" testId="bug-report-debug-info">
          {DEBUG_INFO_NOTE}
        </Narrative>
      }
      onAdd={(files) => props.onAddFiles(files.map(chosen))}
    />
  );
}
