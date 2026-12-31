import { setupI18n } from '@lingui/core';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import {
  renderReport,
  Surface,
} from '@platform/ui-semantic-client/semantic-surface';
import {
  ElementPickerOverlay,
  ScreenshotAnnotator,
} from '@product/ui-shell-client/evidence-draft';
import type { SubjectActions } from '@product/ui-shell-client/subject';
import { SubjectTasks } from '@product/ui-shell-client/tasks';
import { createMemo, Errored, omit, Show } from 'solid-js';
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
        category={form.category}
        annotations={form.annotations}
        screenshots={form.screenshots}
        attachments={form.attachments}
        adding={form.adding}
        capturing={form.capturing}
        compressing={form.compressing}
        phase={form.phase}
        notice={form.notice}
        waiting={form.waiting}
        onDescribe={form.onDescribe}
        onSelectCategory={form.onSelectCategory}
        onPickElements={form.onPickElements}
        onRemoveAnnotation={form.onRemoveAnnotation}
        onCaptureScreen={form.onCaptureScreen}
        onAnnotateScreenshot={form.onAnnotateScreenshot}
        onRetryWaiting={form.onRetryWaiting}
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

function BugReportOverlays(props: {
  readonly controller: BugReportController;
  readonly state: () => ReturnType<BugReportController['state']>;
}) {
  const annotatingShot = createMemo(() => {
    const id = props.state().annotatingId;
    if (!id) return null;
    const found = props.state().screenshots.find((shot) => shot.id === id);
    return found?.url ? { id: found.id, url: found.url } : null;
  });
  return (
    <Errored
      fallback={(_error, reset) => {
        props.controller.cancelPicking();
        props.controller.cancelAnnotating();
        queueMicrotask(reset);
        return null;
      }}
    >
      <Show when={props.state().picking}>
        <ElementPickerOverlay
          initialAnnotations={props.state().annotations}
          onConfirm={props.controller.commitAnnotations}
          onCancel={props.controller.cancelPicking}
        />
      </Show>
      <Show when={annotatingShot()}>
        {(shot) => (
          <ScreenshotAnnotator
            imageUrl={shot().url}
            onSave={(file) =>
              void props.controller.saveAnnotatedScreenshot(shot().id, file)
            }
            onCancel={props.controller.cancelAnnotating}
          />
        )}
      </Show>
    </Errored>
  );
}

function BugReportSurface(props: { controller: BugReportController }) {
  const state = useBugReportState(() => props.controller);
  const visible = createMemo(
    () => state().open && !state().picking && state().annotatingId === null
  );
  const description = createMemo(() => state().description);
  const category = createMemo(() => state().category);
  const annotations = createMemo(() => state().annotations);
  const screenshots = createMemo(() => state().screenshots);
  const attachments = createMemo(() => state().attachments);
  const phase = createMemo(() => state().phase);
  const notice = createMemo(() => state().notice);
  const waiting = createMemo(() => state().waiting);
  const report = useOutcome();
  createSteadyEffect(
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
    <>
      <BugReportSurfaceView
        visible={visible()}
        description={description()}
        category={category()}
        annotations={annotations()}
        screenshots={screenshots()}
        attachments={attachments()}
        adding={state().adding}
        capturing={state().capturing}
        compressing={state().compressing}
        phase={phase()}
        notice={notice()}
        waiting={waiting()}
        onDescribe={props.controller.describe}
        onSelectCategory={props.controller.selectCategory}
        onPickElements={props.controller.startPicking}
        onRemoveAnnotation={props.controller.removeAnnotation}
        onCaptureScreen={props.controller.captureAnotherScreenshot}
        onAnnotateScreenshot={props.controller.startAnnotating}
        onRetryWaiting={props.controller.flush}
        onAddFiles={(files) => void props.controller.addFiles(files)}
        onRemoveScreenshot={props.controller.removeScreenshot}
        onRemoveAttachment={props.controller.removeAttachment}
        onSend={() => void props.controller.send()}
        onDiscard={() => void props.controller.discard()}
        onClose={props.controller.close}
      />
      <BugReportOverlays controller={props.controller} state={state} />
    </>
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
