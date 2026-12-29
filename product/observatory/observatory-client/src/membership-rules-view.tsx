import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { MutationArgs } from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryParams,
  QueryValue,
} from '@platform/sync-engine-shared/queries-types';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Diagnostic,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Field,
  ResponseField,
} from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Alert,
  Failure,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';
import {
  Change,
  Confirmation,
} from '@platform/ui-semantic-client/semantic-surface';
import {
  type MembershipRules,
  type membershipRulePreview,
  membershipRulesSchema,
  type publishMembershipRules,
} from '@product/permissions-shared/manage-membership-rules';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { MembershipTargetPicker } from './admin-dashboard-screen-view';
import type { ObservedRead } from './observed-read';

type Preview = QueryValue<typeof membershipRulePreview>;
type Target = QueryParams<typeof membershipRulePreview>;
type Publish = MutationArgs<typeof publishMembershipRules>;
type Review = {
  readonly current: Preview;
  readonly change: Publish['change'];
};
type RulesProps = {
  readonly observe: (target: Target) => Accessor<ObservedRead<Preview>>;
  readonly onRefresh: () => void;
  readonly onPublish: (args: Publish) => Promise<void>;
};

const example = JSON.stringify({
  [ACTION.puzzleHintUse]: { value: 5 },
} satisfies MembershipRules);

function RuleDetails(props: { current: Preview }): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.current.decisions.length > 0}>
        <Details purpose="help" title={t`Current access`}>
          <Narrative purpose="body">
            <Trans>
              Remaining counts are shown before the next action. Space themes
              assume the account controls the space as host.
            </Trans>
          </Narrative>
          <Diagnostic context="details">
            {JSON.stringify(props.current.decisions, null, 2)}
          </Diagnostic>
        </Details>
      </Show>
      <RuleFormat />
    </>
  );
}

function RuleFormat(): JSX.Element {
  const { t } = useLingui();
  return (
    <Details purpose="help" title={t`Membership rule format`}>
      <Narrative purpose="body">
        <Trans>
          Use true or false for features. For limits, use a whole number from
          zero up or null for unlimited. Optional expiresAtMs is a Unix
          timestamp in milliseconds.
        </Trans>
      </Narrative>
      <Diagnostic context="details">
        {Object.keys(membershipRulesSchema.shape).join('\n')}
      </Diagnostic>
    </Details>
  );
}

function Revision(props: { item: Preview['history'][number] }): JSX.Element {
  const { t, i18n } = useLingui();
  const date = () => {
    const time = Date.parse(props.item.createdAt);
    return Number.isFinite(time)
      ? dateTimeFormat(i18n().locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(time)
      : props.item.createdAt;
  };
  return (
    <Section purpose="sequence">
      <Narrative purpose="item">{props.item.reason}</Narrative>
      <Narrative purpose="annotation">{t`Revision ${props.item.revision} by ${props.item.changedBy} · ${date()}`}</Narrative>
    </Section>
  );
}

function RuleHistory(props: {
  current: Preview;
  onRestore: (revision: number) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Details purpose="archive" title={t`Revision history`}>
      <Section purpose="form">
        <For each={props.current.history}>
          {(item) => (
            <Section purpose="sequence">
              <Revision item={item} />
              <Show when={item.revision < props.current.revision}>
                <Action
                  purpose="support"
                  label={t`Restore revision ${item.revision}`}
                  run={() => props.onRestore(item.revision)}
                />
              </Show>
            </Section>
          )}
        </For>
        <Action
          purpose="alternative"
          label={<Trans>Restore defaults</Trans>}
          run={() => props.onRestore(0)}
        />
      </Section>
    </Details>
  );
}

function readDraft(text: string) {
  try {
    const result = membershipRulesSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return undefined;
  }
}

function RuleEditor(props: {
  current: Preview;
  draft: string | undefined;
  onEdit: (draft: string) => void;
  onReview: (review: Review) => void;
}): JSX.Element {
  const { t } = useLingui();
  const text = () =>
    props.draft ?? JSON.stringify(props.current.settings, null, 2);
  const parsed = createMemo(() => readDraft(text()));
  const error = () => {
    if (parsed() === undefined) return t`Enter valid JSON.`;
    if (parsed() === null)
      return t`Check the rule names, values and expiration times.`;
    return undefined;
  };
  const review = () => {
    const rules = parsed();
    if (rules) props.onReview({ current: props.current, change: { rules } });
  };
  return (
    <Section purpose="form">
      <ResponseField
        meaning="report"
        label={<Trans>Rules (JSON)</Trans>}
        limit={4096}
        value={text()}
        onEdit={props.onEdit}
        error={error()}
        invalid={!!error()}
        help={t`Publishing replaces all rules here. Omitting a rule removes it. For five hints a day, use ${example}.`}
      />
      <RuleDetails current={props.current} />
      <Action
        purpose="alternative"
        label={<Trans>Review changes</Trans>}
        run={review}
        disabled={
          !parsed() ||
          JSON.stringify(parsed()) === JSON.stringify(props.current.settings)
        }
      />
      <Show when={props.current.revision > 0}>
        <RuleHistory
          current={props.current}
          onRestore={(restoreRevision) =>
            props.onReview({
              current: props.current,
              change: { restoreRevision },
            })
          }
        />
      </Show>
    </Section>
  );
}

function Proposal(props: { review: Review }): JSX.Element {
  const { t } = useLingui();
  const change = props.review.change;
  if ('rules' in change) {
    return (
      <>
        <Narrative purpose="item">
          <Trans>Replacement rules</Trans>
        </Narrative>
        <Diagnostic context="evidence">
          {JSON.stringify(change.rules, null, 2)}
        </Diagnostic>
      </>
    );
  }
  const source = props.review.current.history.find(
    (row) => row.revision === change.restoreRevision
  );
  return (
    <Show
      when={source}
      fallback={
        <Narrative purpose="body">
          <Trans>Remove all overrides and use the defaults.</Trans>
        </Narrative>
      }
    >
      {(item) => (
        <>
          <Narrative purpose="body">{t`Replace all rules with revision ${change.restoreRevision}.`}</Narrative>
          <Revision item={item()} />
        </>
      )}
    </Show>
  );
}

type ReviewProps = {
  review: Review;
  target: Target;
  title: string;
  stale: boolean;
  reason: string;
  onReason: (reason: string) => void;
  onPublish: RulesProps['onPublish'];
  onClose: () => void;
  onSuccess: () => void;
};

async function publishReview(props: ReviewProps) {
  const reason = props.reason.trim();
  if (props.stale || !reason) throw new Error('Review membership rules again');
  await props.onPublish({
    accountId: props.target.accountId,
    expectedRevision: props.review.current.revision,
    reason,
    change: props.review.change,
  });
}

function ReviewRules(props: ReviewProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Change
      consequence="destructive"
      visible
      title={props.title}
      submitLabel={
        'rules' in props.review.change ? t`Publish rules` : t`Restore rules`
      }
      submitDisabled={props.stale || !props.reason.trim()}
      loadingLabel={<Trans>Saving membership rules…</Trans>}
      successTitle={<Trans>Membership rules saved</Trans>}
      errorTitle={<Trans>Couldn't save membership rules</Trans>}
      errorBody={
        <Trans>
          Your draft is still here. Check your connection and review the latest
          rules.
        </Trans>
      }
      operation={() => publishReview(props)}
      onClose={props.onClose}
      onSuccess={props.onSuccess}
    >
      <Section purpose="form">
        <Show when={props.stale}>
          <Alert severity="warning">
            <Trans>
              Review the latest rules before saving. Cancel to return to your
              draft.
            </Trans>
          </Alert>
        </Show>
        <Narrative purpose="item">{t`Current rules · Revision ${props.review.current.revision}`}</Narrative>
        <Diagnostic context="evidence">
          {JSON.stringify(props.review.current.settings, null, 2)}
        </Diagnostic>
        <Proposal review={props.review} />
        <Field
          meaning="text"
          label={<Trans>Reason for change</Trans>}
          limit={240}
          value={props.reason}
          onEdit={props.onReason}
        />
      </Section>
    </Change>
  );
}

function CurrentRules(props: {
  current: Preview | undefined;
  failed: boolean;
  onRefresh: () => void;
  draft: string | undefined;
  onEdit: (draft: string) => void;
  onReview: (review: Review) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Switch
      fallback={
        <Loading scope="section" caption={t`Loading membership rules…`} />
      }
    >
      <Match when={props.failed}>
        <Failure
          scope="section"
          read="absent"
          title={t`Membership rules could not be loaded`}
          retry={props.onRefresh}
        />
      </Match>
      <Match when={props.current}>
        {(value) => (
          <>
            <Narrative purpose="annotation">{t`Revision ${value().revision}`}</Narrative>
            <RuleEditor
              current={value()}
              draft={props.draft}
              onEdit={props.onEdit}
              onReview={props.onReview}
            />
          </>
        )}
      </Match>
    </Switch>
  );
}
function DiscardDraft(props: {
  visible: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element {
  return (
    <Confirmation
      consequence="destructive"
      visible={props.visible}
      title={<Trans>Discard draft?</Trans>}
      message={
        <Trans>Changing the target will clear your unsaved changes.</Trans>
      }
      confirmLabel={<Trans>Discard draft</Trans>}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
    />
  );
}

function useRuleDraft(props: RulesProps) {
  const { t } = useLingui();
  const [target, inspect] = createSignal<Target>();
  const [draft, edit] = createSignal<string>();
  const [reason, setReason] = createSignal('');
  const [review, setReview] = createSignal<Review>();
  const [discard, setDiscard] = createSignal(false);
  const watch = createMemo(() => {
    const selected = target();
    return selected && props.observe(selected);
  });
  const read = () => watch()?.();
  const current = () => (read()?.failed ? undefined : read()?.value);
  const title = (selected: Target) =>
    selected.accountId === null
      ? t`Global rules · All accounts`
      : t`Account ${selected.accountId}`;
  const close = () => {
    setDiscard(false);
    setReview(undefined);
    edit(undefined);
    setReason('');
    inspect(undefined);
  };
  return {
    target,
    inspect: (accountId: string | null) => inspect({ accountId }),
    draft,
    edit,
    reason,
    setReason,
    review,
    setReview,
    discard,
    setDiscard,
    read,
    current,
    title,
    close,
  };
}

export function MembershipRulesView(props: RulesProps): JSX.Element {
  const { t } = useLingui();
  const state = useRuleDraft(props);
  return (
    <Details purpose="alternatives" title={t`Membership rules`}>
      <Show
        when={state.target()}
        fallback={<MembershipTargetPicker inspect={state.inspect} />}
      >
        {(selected) => (
          <Section purpose="form">
            <Narrative purpose="item">{state.title(selected())}</Narrative>
            <CurrentRules
              failed={state.read()?.failed === true}
              current={state.current()}
              onRefresh={props.onRefresh}
              onEdit={state.edit}
              onReview={state.setReview}
              draft={state.draft()}
            />
            <Action
              purpose="support"
              label={<Trans>Change target</Trans>}
              run={() =>
                state.draft() !== undefined || state.reason()
                  ? state.setDiscard(true)
                  : state.close()
              }
            />
            <Show when={state.review()}>
              {(choice) => (
                <ReviewRules
                  review={choice()}
                  target={selected()}
                  title={state.title(selected())}
                  stale={
                    state.current()?.revision !== choice().current.revision
                  }
                  reason={state.reason()}
                  onReason={state.setReason}
                  onPublish={props.onPublish}
                  onClose={() => state.setReview(undefined)}
                  onSuccess={state.close}
                />
              )}
            </Show>
            <DiscardDraft
              visible={state.discard()}
              onConfirm={state.close}
              onCancel={() => state.setDiscard(false)}
            />
          </Section>
        )}
      </Show>
    </Details>
  );
}
