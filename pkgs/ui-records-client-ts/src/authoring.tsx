import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { EditorStageScreen } from '@pkgs/ui-root-client-ts/editor-stage-screen';
import {
  Stack,
  StackHorizontal,
  StackVertical,
} from '@pkgs/ui-root-client-ts/stack';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PublicationKind } from './library';

type Draft = {
  kind: PublicationKind;
  id: string;
  revision: string | null | undefined;
  step: 'board' | 'details' | 'publish' | 'copies' | 'preview';
  return: () => void;
  details: () => void;
  title: JSX.Element;
  state: JSX.Element;
  issues: JSX.Element;
  /** Editing tools ranked by use: history first, then looks at the draft. */
  tools: JSX.Element;
  /** Where the draft stands and the one next step toward publishing. */
  next: JSX.Element;
  children: JSX.Element;
};

function AuthoringCommands(props: Pick<Draft, 'tools' | 'next'>) {
  const layout = useLayoutMode();
  const wide = () => layout() === 'wide';
  return (
    <Stack
      direction={wide() ? 'horizontal' : 'vertical'}
      align={wide() ? 'center' : 'stretch'}
      gap="sm"
      justify="between"
    >
      <StackHorizontal gap="sm" align="center" wrap>
        {props.tools}
      </StackHorizontal>
      <Stack
        direction={wide() ? 'horizontal' : 'vertical'}
        align={wide() ? 'center' : 'stretch'}
        gap="sm"
        shrink
      >
        {props.next}
      </Stack>
    </Stack>
  );
}

/** Present the draft for the current authoring step and expose its editing commands. */
export function Authoring(props: Draft) {
  const { t } = useLingui();
  const editing = () => props.step === 'board';
  const name = () =>
    props.kind === 'pack' ? 'puzzle-pack-builder' : 'puzzle-builder';
  const details = () =>
    editing()
      ? {
          label: t`Details`,
          onPress: props.details,
          testId: 'content-author-open-details',
        }
      : undefined;
  return (
    <EditorStageScreen
      screenId={`${name()}-${props.step}`}
      dataSet={{
        testid: 'content-author',
        documentid: props.id,
        draftid: props.revision ?? '',
        place: props.step,
      }}
      back={{
        label: t`Back`,
        onPress: props.return,
        testId: editing() ? 'content-author-leave' : 'content-author-back',
      }}
      title={props.title}
      settings={details()}
      status={props.state}
      notices={props.issues}
      commandsLabel={t`Building commands`}
      commands={
        <Show when={editing()}>
          <AuthoringCommands tools={props.tools} next={props.next} />
        </Show>
      }
    >
      {props.children}
    </EditorStageScreen>
  );
}

import { StepTrack } from '@pkgs/ui-root-client-ts/step-track';

export type MilestoneTask = {
  key: string;
  label: string;
  state: 'done' | 'current' | 'upcoming';
  action?: JSX.Element;
  note?: JSX.Element;
  dataSet?: { readonly testid: string; readonly proven?: string };
};
/** Explain progress toward an objective and offer the next eligible task. */
export function Workflow(props: {
  objective: string;
  progress: string;
  milestones: readonly MilestoneTask[];
  next: JSX.Element;
  explanation: JSX.Element;
  /** What blocks the next task and where to correct it, said before the steps. */
  finding?: JSX.Element;
  testId: string;
}) {
  const { t } = useLingui();
  return (
    <StackVertical gap="md">
      <StackVertical minHeight="lead">
        <StackHorizontal gap="md" wrap align="center">
          {props.next}
          {props.explanation}
        </StackHorizontal>
      </StackVertical>
      {props.finding}
      <StepTrack
        label={props.objective}
        stateNames={{
          done: t`Done`,
          current: props.progress,
          upcoming: t`Locked`,
        }}
        steps={props.milestones}
        dataSet={{ testid: props.testId }}
      />
    </StackVertical>
  );
}
