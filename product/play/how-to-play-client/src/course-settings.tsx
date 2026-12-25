import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Change, Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';
import type { Classroom } from './classroom';
import type { GameLesson } from './lesson';

function ResetProgressDialog(props: {
  readonly title: string;
  readonly visible: boolean;
  readonly onReset: () => Promise<void>;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Change
      consequence="destructive"
      visible={props.visible}
      onClose={props.onClose}
      title={t`Reset ${props.title} progress?`}
      message={t`Every completed lesson in ${props.title} and its skill check review notes on this device will be cleared so you can start the course fresh.`}
      submitLabel={t`Reset progress`}
      loadingLabel={t`Resetting progress…`}
      successTitle={t`Course progress reset`}
      successBody={t`Your ${props.title} course is ready to start again.`}
      errorTitle={t`Couldn’t reset progress`}
      errorBody={t`Your completed lessons are still saved. Check your connection and try again.`}
      operation={props.onReset}
      onSuccess={props.onSuccess}
      taskId="practice-reset-confirm"
      submitDataSet={{ testid: 'practice-reset-confirm' }}
      cancelDataSet={{ testid: 'practice-reset-cancel' }}
      dismissDataSet={{ testid: 'practice-reset-dismiss' }}
    />
  );
}

function useProgressSummary(
  title: () => string,
  total: () => number,
  done: () => number,
  reviewed: () => number
) {
  const { t } = useLingui();
  return () => {
    const completed = done();
    const count = total();
    const name = title();
    if (count > 0 && completed === count)
      return t`All ${count} lessons in ${name} are complete.`;
    if (completed > 0)
      return t`${completed} of ${count} lessons in ${name} complete.`;
    if (reviewed() > 0)
      return t`Skill check review notes are saved on this device.`;
    return t`No lessons in ${name} have been completed yet.`;
  };
}

function CourseProgressSection(props: {
  readonly title: string;
  readonly lesson: GameLesson;
  readonly room: Classroom;
  readonly onRequestReset: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const count = createMemo(
    () => props.lesson.filter((step) => props.room.completed(step.id)).length
  );
  const reviewedCount = createMemo(
    () =>
      props.lesson.filter(
        (step) => props.room.reviewStatus?.(step.id) !== undefined
      ).length
  );
  const hasProgress = () => count() > 0 || reviewedCount() > 0;
  const progressSummary = useProgressSummary(
    () => props.title,
    () => props.lesson.length,
    count,
    reviewedCount
  );
  return (
    <Section purpose="members">
      <Collection scope="topic" title={t`Progress`} summary={progressSummary()}>
        <Entry
          behavior="read"
          title={t`Completed lessons`}
          value={t`${count()} / ${props.lesson.length}`}
          valueKind="progress"
          dataSet={{ testid: 'practice-settings-progress' }}
        />
        <Entry
          behavior="perform"
          topic="resetProgress"
          consequence="destructive"
          title={t`Reset course progress`}
          description={t`Clears completed lessons for ${props.title} across your devices and skill check review notes on this device.`}
          disabled={!hasProgress()}
          run={props.onRequestReset}
          dataSet={{ testid: 'practice-reset-progress' }}
        />
      </Collection>
    </Section>
  );
}

export function CourseSettings(props: {
  readonly title: string;
  readonly lesson: GameLesson;
  readonly room: Classroom;
  readonly open: boolean;
  readonly onClose: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const [confirmOpen, setConfirmOpen] = createSignal(false);
  return (
    <>
      <Surface
        purpose="settings"
        visible={props.open}
        onClose={props.onClose}
        title={t`Course settings`}
        taskId="practice-settings"
        closeDataSet={{ testid: 'practice-settings-close' }}
        dataSet={{ testid: 'practice-settings-surface' }}
      >
        <CourseProgressSection
          title={props.title}
          lesson={props.lesson}
          room={props.room}
          onRequestReset={() => setConfirmOpen(true)}
        />
      </Surface>
      <ResetProgressDialog
        title={props.title}
        visible={confirmOpen()}
        onReset={() => Promise.resolve(props.room.reset?.())}
        onClose={() => setConfirmOpen(false)}
        onSuccess={() => {
          setConfirmOpen(false);
          props.onClose();
        }}
      />
    </>
  );
}
