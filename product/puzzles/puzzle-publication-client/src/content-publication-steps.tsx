import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { ContentKind } from '@product/game-puzzle-shared/content-types';
import {
  type MilestoneTask,
  Workflow,
} from '@product/ui-records-client/authoring';

import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import { ContentStatusChip } from './content-chips';

export type PublicationStep = 'puzzles' | 'playtest' | 'validate' | 'publish';

export type FixPlace = 'details' | 'board' | 'copies';

export type PackGap = 'empty' | 'unreadable' | 'withdrawn';

const GAP_PLACE: Readonly<Record<PackGap, FixPlace>> = {
  empty: 'board',
  unreadable: 'copies',
  withdrawn: 'board',
};

export type PublicationActionPlace = 'lead' | 'done' | 'locked';

export type PublicationStepsProps = {
  readonly kind: ContentKind;
  readonly validation: 'unchecked' | 'valid' | 'invalid' | null;
  readonly proven: boolean;
  /** A pack's puzzles that are still drafts, by title. */
  readonly waitingOn: readonly string[];
  /** An issue to resolve in the pack before checking it. */
  readonly packGap?: PackGap | null | undefined;
  readonly next: PublicationStep;
  readonly progress:
    | {
        readonly label: string;
        readonly complete: boolean;
        readonly currentLabel: string;
        readonly statusInLead: boolean;
        readonly lead: JSX.Element;
        readonly action: JSX.Element;
      }
    | undefined;
  /** A puzzle's playtest, the first step's action; `true` as the lead. */
  readonly playtest: (lead: boolean) => JSX.Element;
  readonly validate: (place: PublicationActionPlace) => JSX.Element;
  readonly publish: (place: PublicationActionPlace) => JSX.Element;
  /** Opens a pack's first draft puzzle, to publish it there. */
  readonly onOpenWaiting?: (() => void) | undefined;
  /**
   * `false` while the game says the draft cannot be played (its authoring
   * `readable()`): the playtest waits on the editor's corrections.
   */
  readonly playable?: boolean | undefined;
  /**
   * Opens the place that corrects the draft: the board while the game
   * cannot play it, or where a failed check points (`fixTarget`).
   */
  readonly onFix?: ((where: FixPlace) => void) | undefined;
  /** Where the failed check's finding is corrected, when it says. */
  readonly fixTarget?: FixPlace | undefined;
  /**
   * Why this person cannot publish, said under the Publish step in place
   * of its action (a compact permission denial).
   */
  readonly publishNote?: JSX.Element | undefined;
  /** The server refused the last publication: correcting it comes first. */
  readonly refused?: boolean | undefined;
  /**
   * What the last check or the refusal found, with the ways to correct
   * it: said right under the lead, before the steps.
   */
  readonly finding?: JSX.Element;
};

function correctionFirst(props: PublicationStepsProps): boolean {
  return props.next === 'playtest' && props.playable === false;
}

export function publicationNextStep(args: {
  readonly validation: PublicationStepsProps['validation'];
  readonly needsProof?: boolean | undefined;
  readonly waiting?: boolean | undefined;
}): PublicationStep {
  if (args.waiting === true) return 'puzzles';
  if (args.needsProof === true) return 'playtest';
  return args.validation === 'valid' ? 'publish' : 'validate';
}

const ORDER: readonly PublicationStep[] = [
  'puzzles',
  'playtest',
  'validate',
  'publish',
];

function stateOf(
  step: PublicationStep,
  next: PublicationStep
): MilestoneTask['state'] {
  if (step === next) return 'current';
  return ORDER.indexOf(step) < ORDER.indexOf(next) ? 'done' : 'upcoming';
}

function usePuzzlesLine(
  publication: Pick<PublicationStepsProps, 'waitingOn' | 'packGap'>
): () => string {
  const { t } = useLingui();
  return () => {
    const count = publication.waitingOn.length;
    if (publication.packGap === 'empty')
      return t`Next: put at least one puzzle in the pack.`;
    if (publication.packGap === 'unreadable')
      return t`Next: go back to a copy of this pack that opens.`;
    if (publication.packGap === 'withdrawn')
      return t`A puzzle was withdrawn. Remove it from the pack or wait for it to be published again.`;
    return count === 1
      ? t`1 puzzle is still a draft. Publish it, then the pack.`
      : t`${count} puzzles are still drafts. Publish them, then the pack.`;
  };
}

function NextLine(props: {
  readonly publication: PublicationStepsProps;
}): JSX.Element {
  const { t } = useLingui();
  const puzzlesLine = usePuzzlesLine(props.publication);
  const line = (): string => {
    if (props.publication.next === 'puzzles') return puzzlesLine();
    if (correctionFirst(props.publication))
      return t`Next: fix the draft as the editor says, then playtest.`;
    if (props.publication.next === 'playtest')
      return t`Next: finish a playtest to show the puzzle can be solved.`;
    if (
      props.publication.next === 'publish' &&
      (props.publication.refused === true ||
        props.publication.publishNote !== undefined)
    )
      return '';
    if (props.publication.next === 'publish')
      return t`Ready: publish to share it with everyone who plays. You can publish a new edition or withdraw it later.`;
    return props.publication.validation === 'invalid'
      ? t`Next: make the changes it needs, then validate again.`
      : t`Next: validate the draft, then publish it.`;
  };
  return (
    <Show when={line() !== ''}>
      <Narrative
        purpose="metadata"
        dataSet={{ testid: 'content-publication-status' }}
      >
        {line()}
      </Narrative>
    </Show>
  );
}

function OpenWaiting(props: {
  readonly publication: Pick<
    PublicationStepsProps,
    'waitingOn' | 'onOpenWaiting'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="primary"
      scope="workflow"
      label={t`Finish ${props.publication.waitingOn[0] ?? ''}`}
      run={() => props.publication.onOpenWaiting?.()}
      dataSet={{ testid: 'content-open-waiting' }}
    />
  );
}

function publishStepNote(
  props: PublicationStepsProps,
  next: PublicationStep
): JSX.Element {
  return next === 'publish' ? undefined : props.publishNote;
}

function publishState(
  props: PublicationStepsProps,
  next: PublicationStep
): MilestoneTask['state'] {
  if (props.progress?.complete) return 'done';
  if (props.publishNote !== undefined) return 'upcoming';
  if (next === 'publish' && props.refused === true && fixLead(props) !== null)
    return 'upcoming';
  return stateOf('publish', next);
}

function heldStateName(
  props: PublicationStepsProps,
  names: { fix: string; held: string; next: string }
): string {
  if (correctionFirst(props)) return names.fix;
  if (fixLead(props) === null || props.packGap === 'empty') return names.next;
  return props.next === 'publish' ? names.held : names.fix;
}

function fixLead(props: PublicationStepsProps): FixPlace | null {
  return props.onFix === undefined ? null : correctionPlace(props);
}

function correctionPlace(props: PublicationStepsProps): FixPlace | null {
  if (props.packGap) return GAP_PLACE[props.packGap];
  if (correctionFirst(props)) return 'board';
  if (props.next === 'validate' && props.validation === 'invalid')
    return props.fixTarget ?? null;
  if (props.next === 'publish' && props.refused === true)
    return props.fixTarget ?? null;
  return null;
}

function FixLead(props: {
  where: FixPlace;
  kind: ContentKind;
  unplayable: boolean;
  empty: boolean;
  onFix: (where: FixPlace) => void;
}): JSX.Element {
  const { t } = useLingui();
  const title = () => {
    if (props.where === 'details') return t`Edit details`;
    if (props.where === 'copies') return t`Choose a copy`;
    if (props.empty) return t`Add a puzzle`;
    if (props.kind === 'pack') return t`Edit puzzles`;
    return props.unplayable ? t`Fix the board` : t`Edit board`;
  };
  return (
    <Action
      purpose="primary"
      scope="workflow"
      label={title()}
      run={() => props.onFix(props.where)}
      dataSet={{ testid: `content-author-fix-${props.where}` }}
    />
  );
}

function useLead(
  props: PublicationStepsProps,
  next: () => PublicationStep
): () => JSX.Element {
  const lead = createMemo(() => `${next()}:${fixLead(props) ?? ''}`);
  return createMemo(() => {
    const [step, where] = lead().split(':');
    const fix =
      where === 'details' || where === 'board' || where === 'copies'
        ? where
        : null;
    return untrack((): JSX.Element => {
      const onFix = props.onFix;
      if (fix !== null && onFix !== undefined)
        return (
          <FixLead
            where={fix}
            kind={props.kind}
            unplayable={correctionFirst(props)}
            empty={props.packGap === 'empty'}
            onFix={onFix}
          />
        );
      if (step === 'puzzles') return <OpenWaiting publication={props} />;
      if (step === 'playtest') return props.playtest(true);
      return step === 'validate'
        ? props.validate('lead')
        : props.publish('lead');
    });
  });
}

function useTrackActions(
  props: PublicationStepsProps,
  next: () => PublicationStep
) {
  const place = (step: 'playtest' | 'validate' | 'publish') =>
    createMemo((): PublicationActionPlace => {
      if (
        step === 'validate' &&
        props.validation === 'valid' &&
        next() !== 'puzzles' &&
        next() !== step
      )
        return 'done';
      const state = stateOf(step, next());
      if (state === 'current' && fixLead(props) !== null)
        return step === 'validate' ? 'done' : 'locked';
      if (state === 'current') return 'lead';
      return state === 'done' ? 'done' : 'locked';
    });
  const drawn = (
    at: () => PublicationActionPlace,
    draw: (where: PublicationActionPlace) => JSX.Element
  ) =>
    createMemo(() => {
      const where = at();
      return where === 'lead' ? undefined : untrack(() => draw(where));
    });
  return {
    playtest: drawn(place('playtest'), () => props.playtest(false)),
    validate: drawn(place('validate'), (where) => props.validate(where)),
    publish: drawn(place('publish'), (where) => props.publish(where)),
  };
}

function ProgressStatus(props: {
  progress: PublicationStepsProps['progress'];
}): JSX.Element {
  return (
    <Show when={!props.progress?.statusInLead}>
      <Show
        when={props.progress?.complete}
        fallback={
          <Narrative
            purpose="metadata"
            dataSet={{ testid: 'content-publication-status' }}
          >
            {props.progress?.label}
          </Narrative>
        }
      >
        <Section
          purpose="indicator"
          dataSet={{ testid: 'content-publication-status' }}
        >
          <ContentStatusChip status="published" />
        </Section>
      </Show>
    </Show>
  );
}

type TrackActions = ReturnType<typeof useTrackActions>;
type StepLabels = {
  readonly puzzles: string;
  readonly playtest: string;
  readonly validate: string;
  readonly publish: string;
};

function puzzlesOrPlaytestStep(
  props: PublicationStepsProps,
  next: PublicationStep,
  actions: TrackActions,
  labels: StepLabels
): MilestoneTask {
  if (props.kind === 'pack')
    return {
      key: 'puzzles',
      label: labels.puzzles,
      state: stateOf('puzzles', next),
      dataSet: { testid: 'content-pack-puzzles-step' },
    };
  return {
    key: 'playtest',
    label: labels.playtest,
    state: stateOf('playtest', next),
    action: actions.playtest(),
    dataSet: {
      testid: 'content-proof',
      proven: String(props.proven),
    },
  };
}

function validateStep(
  props: PublicationStepsProps,
  next: PublicationStep,
  actions: TrackActions,
  labels: StepLabels
): MilestoneTask {
  const valid = props.validation === 'valid' && next !== 'puzzles';
  return {
    key: 'validate',
    label: labels.validate,
    state: valid ? 'done' : stateOf('validate', next),
    action: actions.validate(),
    dataSet: valid
      ? { testid: 'content-validation-passed' }
      : { testid: 'content-validation-step' },
  };
}

function publishAction(
  props: PublicationStepsProps,
  actions: TrackActions
): JSX.Element {
  if (props.publishNote !== undefined) return undefined;
  if (props.progress === undefined) return actions.publish();
  return props.progress.action;
}

function publishStep(
  props: PublicationStepsProps,
  next: PublicationStep,
  actions: TrackActions,
  labels: StepLabels
): MilestoneTask {
  return {
    key: 'publish',
    label: labels.publish,
    state: publishState(props, next),
    action: publishAction(props, actions),
    note: publishStepNote(props, next),
  };
}

function trackSteps(
  props: PublicationStepsProps,
  next: PublicationStep,
  actions: TrackActions,
  labels: StepLabels
): MilestoneTask[] {
  return [
    puzzlesOrPlaytestStep(props, next, actions, labels),
    validateStep(props, next, actions, labels),
    publishStep(props, next, actions, labels),
  ];
}

export function PublicationSteps(props: PublicationStepsProps): JSX.Element {
  const { t } = useLingui();
  const next = createMemo(() => props.next);
  const usualLead = useLead(props, next);
  const lead = () =>
    props.progress === undefined ? usualLead() : props.progress.lead;
  const actions = useTrackActions(props, next);
  const labels: StepLabels = {
    get puzzles() {
      if (props.packGap === 'withdrawn') return t`Review puzzles`;
      return props.packGap === 'empty' ? t`Add puzzles` : t`Publish puzzles`;
    },
    get playtest() {
      return t`Playtest`;
    },
    get validate() {
      return t`Validate`;
    },
    get publish() {
      return t`Publish`;
    },
  };
  const steps = (): MilestoneTask[] =>
    trackSteps(props, next(), actions, labels);
  return (
    <Workflow
      objective={t`Steps to publish`}
      progress={
        props.progress?.currentLabel ??
        heldStateName(props, {
          fix: t`Fix first`,
          held: t`Locked`,
          next: t`Next`,
        })
      }
      milestones={steps()}
      next={lead()}
      explanation={
        <Show
          when={props.progress === undefined}
          fallback={<ProgressStatus progress={props.progress} />}
        >
          <NextLine publication={props} />
        </Show>
      }
      finding={props.finding}
      testId="content-publication-steps"
    />
  );
}
