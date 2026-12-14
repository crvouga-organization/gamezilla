import { setupI18n } from '@lingui/core';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { useOutcome } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  renderReport,
  Surface,
} from '@pkgs/ui-semantic-client-ts/semantic-surface';
import type { SubjectActions } from '@pkgs/ui-shell-client-ts/subject';
import { SubjectTasks } from '@pkgs/ui-shell-client-ts/tasks';
import { createEffect, createMemo, omit, Show } from 'solid-js';
import {
  BugReportFormView,
  type BugReportFormViewProps,
} from './bug-report-form';
import type { BugReportController } from './controller';
import { doneNotice, FORM, noticeText } from './copy';
import { useBugReportState } from './use-bug-reports';

export type BugReportSurfaceViewProps = BugReportFormViewProps & {
  /** Whether the bug report is open. */
  visible: boolean;
};

/**
 * The bug report as a person meets it: a sheet on a phone and a dialog on a
 * wider screen, titled and closable, holding `BugReportFormView`.
 */
export function BugReportSurfaceView(props: BugReportSurfaceViewProps) {
  const form = omit(props, 'visible');
  return (
    <Surface
      purpose="form"
      visible={props.visible}
      onClose={form.onClose}
      title={FORM.title}
      taskId="bug-report"
      dataSet={{ testid: 'bug-report' }}
      closeDataSet={{ testid: 'bug-report-close' }}
    >
      <BugReportFormView
        description={form.description}
        screenshots={form.screenshots}
        attachments={form.attachments}
        adding={form.adding}
        compressing={form.compressing}
        phase={form.phase}
        notice={form.notice}
        waiting={form.waiting}
        onDescribe={form.onDescribe}
        onAddFiles={form.onAddFiles}
        onRemoveScreenshot={form.onRemoveScreenshot}
        onRemoveAttachment={form.onRemoveAttachment}
        onSend={form.onSend}
        onDiscard={form.onDiscard}
        onClose={form.onClose}
      />
    </Surface>
  );
}

function BugReportSurface(props: { controller: BugReportController }) {
  const state = useBugReportState(() => props.controller);
  const open = createMemo(() => state().open);
  const description = createMemo(() => state().description);
  const screenshots = createMemo(() => state().screenshots);
  const attachments = createMemo(() => state().attachments);
  const adding = createMemo(() => state().adding);
  const compressing = createMemo(() => state().compressing);
  const phase = createMemo(() => state().phase);
  const notice = createMemo(() => state().notice);
  const waiting = createMemo(() => state().waiting);
  const report = useOutcome();
  createEffect(
    () => (phase() === 'done' ? doneNotice(notice()) : null),
    (done) => {
      if (done === null) return;
      report({
        result: done === 'sent' ? 'completed' : 'deferred',
        message: noticeText(done),
        testId: 'bug-report-notice',
      });
      props.controller.close();
    }
  );
  return (
    <BugReportSurfaceView
      visible={open()}
      description={description()}
      screenshots={screenshots()}
      attachments={attachments()}
      adding={adding()}
      compressing={compressing()}
      phase={phase()}
      notice={notice()}
      waiting={waiting()}
      onDescribe={props.controller.describe}
      onAddFiles={(files) => void props.controller.addFiles(files)}
      onRemoveScreenshot={props.controller.removeScreenshot}
      onRemoveAttachment={props.controller.removeAttachment}
      onSend={() => void props.controller.send()}
      onDiscard={() => void props.controller.discard()}
      onClose={props.controller.close}
    />
  );
}

export function renderBugReportSurface(
  host: HTMLElement,
  controller: BugReportController,
  ports: {
    readonly clock: Clock;
    readonly timers: Timers;
    readonly subjectActions?: SubjectActions | undefined;
  }
): () => void {
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  return renderReport(host, { i18n, time: ports }, () => (
    <>
      <BugReportSurface controller={controller} />
      <Show when={ports.subjectActions}>
        {(control) => <SubjectTasks actions={control()} />}
      </Show>
    </>
  ));
}
