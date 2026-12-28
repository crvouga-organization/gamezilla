import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useContinuation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Alert,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { ContentKind } from '@product/game-puzzle-shared/content-types';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import { contentBuilderNextStep } from './content-builder-standing';
import type { ContentPublicationCopyState } from './content-publication-copy-state';
import {
  PublicationCopyLead,
  publicationCopyLabel,
} from './content-publication-copy-view';
import { useRefusalReason } from './content-publication-refusal';
import {
  type FixPlace,
  type PackGap,
  type PublicationActionPlace,
  PublicationSteps,
} from './content-publication-steps';
import { UnreadablePack } from './content-unavailable';

export type ContentPublicationPending = 'offline' | 'online' | null;

export type ContentPublicationControlsViewProps = {
  readonly kind: ContentKind;
  /** The saved working copy's last check; null before it is saved. */
  readonly validation: 'unchecked' | 'valid' | 'invalid' | null;
  /** What the failed check found; empty asks to complete the details. */
  readonly validationMessage: string;
  /** A completed playtest proves this version can be finished (puzzles). */
  readonly proven: boolean;
  /** A pack's puzzles that are still drafts, by title: published first. */
  readonly waitingOn?: readonly string[] | undefined;
  readonly packGap?: PackGap | null | undefined;
  /** The way out of an unreadable pack when no other saved copy is available. */
  readonly onReturnWithoutCopy?: (() => void) | undefined;
  readonly pending: ContentPublicationPending;
  /** Identity-derived state of the exact current working copy. */
  readonly copyState: ContentPublicationCopyState;
  /** Set when the person may not publish; replaces the Publish button. */
  readonly publishDenial?: DenialView | undefined;
  /** An edition is published, so it can be viewed or withdrawn. */
  readonly published: boolean;
  readonly disabled: boolean;
  readonly onValidate: () => Promise<void>;
  readonly onPublish: () => Promise<void>;
  readonly onViewPublication: () => void;
  /** Asks to withdraw the publication; the builder's shell confirms first. */
  readonly onWithdraw: (() => void) | undefined;
  /**
   * A step before the check (a puzzle's playtest), first among the
   * actions; told whether it is the one next step, to be filled. It is
   * drawn where it stands (the lead while it is next, then in its step),
   * each time its place changes.
   */
  readonly before?: ((next: Accessor<boolean>) => JSX.Element) | undefined;
  /** Opens a pack's first draft puzzle, the pack's lead while it waits. */
  readonly onOpenWaiting?: (() => void) | undefined;
  /** `false` while the game cannot play the draft: correct it first. */
  readonly playable?: boolean | undefined;
  /** Opens the place that corrects what blocks publishing. */
  readonly onFix?: ((where: FixPlace) => void) | undefined;
  /** The server refused the last publication; its notice says why. */
  readonly refused?: boolean | undefined;
  /** Where the failed check's (or refusal's) finding is corrected. */
  readonly fixTarget?: FixPlace | undefined;
  /** The refusal's first finding, by its code, said in local words. */
  readonly refusalIssue?: string | null | undefined;
};

function PublicationPending(props: {
  pending: ContentPublicationPending;
  copyState: ContentPublicationCopyState;
}): JSX.Element {
  return (
    <Show
      when={
        props.pending !== null &&
        (props.copyState.kind === 'pending' || props.copyState.kind === 'draft')
      }
    >
      <Alert
        severity="neutral"
        dataSet={{ testid: 'content-publication-pending' }}
      >
        <Show when={props.copyState.kind === 'draft'}>
          <Trans>An earlier publication request is still pending.</Trans>{' '}
        </Show>
        <Show
          when={props.pending === 'online'}
          fallback={
            <Trans>
              Publication waits for your connection. Your draft is kept on this
              device.
            </Trans>
          }
        >
          <Trans>
            Publication is waiting for confirmation. Your draft is kept. Keep
            this app connected to share it.
          </Trans>
        </Show>{' '}
        <Show when={props.copyState.kind === 'pending'}>
          <Trans>
            Retry sending only if it stays waiting: it sends this same copy and
            never makes a second edition.
          </Trans>
        </Show>
      </Alert>
    </Show>
  );
}

function FixRoutes(props: {
  kind: ContentKind;
  onFix: (where: FixPlace) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="commands">
      <Action
        scope="item"
        purpose="alternative"
        label={t`Edit details`}
        run={() => props.onFix('details')}
        dataSet={{ testid: 'content-fix-details' }}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={props.kind === 'pack' ? t`Edit puzzles` : t`Edit board`}
        run={() => props.onFix('board')}
        dataSet={{ testid: 'content-fix-board' }}
      />
    </Section>
  );
}

function Finding(props: {
  readonly publication: Pick<
    ContentPublicationControlsViewProps,
    | 'kind'
    | 'validation'
    | 'onReturnWithoutCopy'
    | 'packGap'
    | 'refused'
    | 'refusalIssue'
    | 'fixTarget'
    | 'onFix'
    | 'validationMessage'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const refusalReason = useRefusalReason();
  const invalid = () =>
    props.publication.validation === 'invalid' &&
    !(
      props.publication.packGap === 'unreadable' &&
      props.publication.fixTarget === 'copies' &&
      props.publication.onReturnWithoutCopy
    );
  return (
    <Show when={invalid() || props.publication.refused === true}>
      <Alert
        severity={invalid() ? 'error' : 'warning'}
        dataSet={{
          testid: invalid()
            ? 'content-validation-finding'
            : 'content-refusal-fixes',
        }}
      >
        <Section purpose="actions">
          {invalid()
            ? props.publication.validationMessage ||
              t`Complete the required details and validate again.`
            : refusalReason(props.publication.refusalIssue ?? null)}
          <Show
            when={
              props.publication.fixTarget === undefined &&
              props.publication.onFix
            }
          >
            {(onFix) => (
              <FixRoutes kind={props.publication.kind} onFix={onFix()} />
            )}
          </Show>
        </Section>
      </Alert>
    </Show>
  );
}

function usePublicationAdvance(
  run: () => Promise<void>,
  arrived: () => boolean
) {
  const next = useContinuation();
  let source: HTMLButtonElement | null = null;
  const operation = async () => {
    const button = document.activeElement;
    source = null;
    if (!(button instanceof HTMLButtonElement)) return run();
    let stayed = true;
    const leave = () => {
      if (button.isConnected && !button.disabled && !arrived()) stayed = false;
    };
    button.addEventListener('blur', leave);
    try {
      await run();
      if (stayed) source = button;
    } finally {
      button.removeEventListener('blur', leave);
    }
  };
  const onSuccess = () => {
    const button = source;
    source = null;
    if (
      button &&
      !button.isConnected &&
      document.activeElement === document.body &&
      arrived()
    )
      next.resume();
  };
  return { operation, onSuccess, next };
}

function usePublicationActions(props: ContentPublicationControlsViewProps) {
  const next = () =>
    contentBuilderNextStep({
      kind: props.kind,
      validation: props.validation,
      proven: props.proven,
      waitingOn: props.waitingOn ?? [],
      packGap: props.packGap,
      copyState: props.copyState,
    });
  const checked = usePublicationAdvance(
    () => props.onValidate(),
    () =>
      props.validation === 'valid' &&
      props.copyState.kind === 'draft' &&
      next() === 'publish' &&
      props.publishDenial === undefined &&
      !props.disabled &&
      !props.refused
  );
  const published = usePublicationAdvance(
    () => props.onPublish(),
    () =>
      props.copyState.kind === 'edition' &&
      props.copyState.current &&
      props.publishDenial === undefined &&
      !props.refused
  );
  return {
    next,
    validate: useValidate(props, checked),
    publish: usePublish(props, published),
    toPublish: checked.next,
    toEdition: published.next,
  };
}

function useValidate(
  props: ContentPublicationControlsViewProps,
  checked: ReturnType<typeof usePublicationAdvance>
) {
  const { t } = useLingui();
  return useOperation({
    operation: checked.operation,
    onSuccess: checked.onSuccess,
    labels: {
      get idle() {
        return props.validation !== 'invalid' ? t`Validate` : t`Validate again`;
      },
      get loading() {
        return t`Checking…`;
      },
      get error() {
        return t`Couldn't check the draft`;
      },
    },
    get disabled() {
      return props.disabled;
    },
  });
}

function usePublish(
  props: ContentPublicationControlsViewProps,
  published: ReturnType<typeof usePublicationAdvance>
) {
  const { t } = useLingui();
  return useOperation({
    operation: published.operation,
    onSuccess: published.onSuccess,
    labels: {
      get idle() {
        if (props.copyState.kind === 'pending') return t`Retry sending`;
        if (props.copyState.kind === 'edition' || props.refused === true)
          return t`Publish again`;
        return props.published ? t`Publish new edition` : t`Publish`;
      },
      get loading() {
        return t`Publishing…`;
      },
      get error() {
        return t`Couldn't publish`;
      },
    },
    get disabled() {
      return props.disabled || props.copyState.kind === 'reading';
    },
  });
}

type PublicationActions = ReturnType<typeof usePublicationActions>;

function PublishButton(props: {
  controls: ContentPublicationControlsViewProps;
  actions: PublicationActions;
  place: PublicationActionPlace;
}): JSX.Element {
  return (
    <Show
      when={props.controls.publishDenial}
      fallback={
        <Action
          scope={props.place === 'lead' ? 'workflow' : 'item'}
          purpose={
            props.place === 'locked'
              ? 'prerequisite'
              : props.place === 'lead'
                ? 'primary'
                : 'alternative'
          }
          operation={props.actions.publish}
          continuation={
            props.place === 'lead' ? props.actions.toPublish : undefined
          }
          dataSet={{ testid: 'content-publish' }}
        />
      }
    >
      {(denial) => <Restriction denial={denial()} scope="task" />}
    </Show>
  );
}

function WithdrawEdition(props: {
  controls: ContentPublicationControlsViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="turn"
      purpose="request-removal"
      label={t`Withdraw published edition`}
      run={() => props.controls.onWithdraw?.()}
      disabled={
        props.controls.disabled || props.controls.onWithdraw === undefined
      }
      dataSet={{ testid: 'content-withdraw' }}
    />
  );
}

function PublishedEdition(props: {
  controls: ContentPublicationControlsViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const withdrawable = createMemo(
    (offered: boolean | undefined) =>
      props.controls.onWithdraw !== undefined ||
      (offered === true && props.controls.pending !== null)
  );
  const stands = createMemo(
    (stood: boolean | undefined) =>
      props.controls.published ||
      (stood === true && props.controls.pending !== null)
  );
  return (
    <Show when={props.controls.publishDenial === undefined && stands()}>
      <Section purpose="preference" testId="content-published-edition">
        <Narrative purpose="label" meaning="inactive">
          <Trans>Published edition</Trans>
        </Narrative>
        <Section purpose="quickActions">
          <Show when={withdrawable()}>
            <WithdrawEdition controls={props.controls} />
          </Show>
          <Show
            when={
              !(
                props.controls.copyState.kind === 'edition' &&
                props.controls.copyState.current
              )
            }
          >
            <Action
              scope="turn"
              purpose="alternative"
              label={t`View published edition`}
              run={() => props.controls.onViewPublication()}
              dataSet={{ testid: 'content-view-publication' }}
            />
          </Show>
        </Section>
      </Section>
    </Show>
  );
}

function publicationProgress(
  props: ContentPublicationControlsViewProps,
  actions: PublicationActions
) {
  const { t } = useLingui();
  return props.copyState.kind === 'draft' ||
    (props.copyState.kind === 'reading' && actions.next() !== 'publish')
    ? undefined
    : {
        label: publicationCopyLabel(props.copyState),
        complete: props.copyState.kind === 'edition',
        currentLabel:
          props.copyState.kind === 'reading' ? t`Checking` : t`Pending`,
        statusInLead:
          props.publishDenial === undefined &&
          !(props.copyState.kind === 'edition' && props.copyState.current),
        lead: (
          <PublicationCopyLead
            state={props.copyState}
            denial={props.publishDenial}
            onView={props.onViewPublication}
            continuation={actions.toEdition}
          />
        ),
        action:
          props.publishDenial !== undefined ? undefined : (
            <PublishButton controls={props} actions={actions} place="done" />
          ),
      };
}

function publicationWorkflow(
  props: ContentPublicationControlsViewProps,
  actions: PublicationActions
): JSX.Element {
  return (
    <PublicationSteps
      kind={props.kind}
      validation={props.validation}
      proven={props.proven}
      waitingOn={props.waitingOn ?? []}
      packGap={props.packGap}
      next={actions.next()}
      progress={publicationProgress(props, actions)}
      playtest={(lead) => props.before?.(() => lead)}
      validate={(place) => (
        <Action
          scope={place === 'lead' ? 'workflow' : 'item'}
          purpose={
            place === 'locked'
              ? 'prerequisite'
              : place === 'lead'
                ? 'primary'
                : 'alternative'
          }
          operation={actions.validate}
          dataSet={{ testid: 'content-validate' }}
        />
      )}
      publish={(place) => (
        <PublishButton controls={props} actions={actions} place={place} />
      )}
      onOpenWaiting={props.onOpenWaiting}
      playable={props.playable}
      refused={props.refused}
      onFix={props.onFix}
      fixTarget={props.fixTarget}
      publishNote={
        props.publishDenial === undefined ? undefined : (
          <Restriction denial={props.publishDenial} scope="task" />
        )
      }
      finding={<Finding publication={props} />}
    />
  );
}

/**
 * Checking and publishing a draft, presentational: the one next step's
 * action filled over every step in order (`PublicationSteps`), each action's
 * progress and retryable failure, what the last check found, view and
 * withdraw once out, and a publication still on its way.
 */
export function ContentPublicationControlsView(
  props: ContentPublicationControlsViewProps
): JSX.Element {
  const actions = usePublicationActions(props);
  return (
    <Section purpose="workflow">
      <Show
        when={
          props.packGap === 'unreadable' &&
          actions.next() === 'puzzles' &&
          props.onReturnWithoutCopy
        }
        fallback={publicationWorkflow(props, actions)}
      >
        {(back) => (
          <>
            <UnreadablePack onReturnToLibrary={back()} />
            <Finding publication={props} />
          </>
        )}
      </Show>
      <PublishedEdition controls={props} />
      <PublicationPending pending={props.pending} copyState={props.copyState} />
    </Section>
  );
}
