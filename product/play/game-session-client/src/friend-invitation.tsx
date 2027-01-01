import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { PreparationStep } from '@product/game-ui-client/game-menu-screen';
import { SetupDecision } from '@product/game-ui-client/game-subject';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  createUniqueId,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { primaryRuleOption } from './game-frame-agreed-view';
import { FramePersonName } from './game-frame-people';
import type {
  FrameSetup,
  FrameSetupSeat,
  FrameStatus,
} from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = {
  readonly session: FramePlaceProps & { readonly setup: FrameSetup };
  readonly seat: FrameSetupSeat;
};

function invitationClock(status: FrameStatus | null) {
  if (!status || status.minutes <= 0) return '';
  const { minutes, increment } = status;
  return increment > 0
    ? t`${minutes} min + ${increment} sec`
    : t`${minutes} min`;
}

function invitationTerms({ session, seat }: Props) {
  const { setup, status } = session;
  const options = setup.options;
  const primary = primaryRuleOption(options);
  const target = status?.target?.split(' · ') ?? [];
  const rules =
    options?.groups.map((group) => {
      const { id } = group;
      if (group.kind === 'count') {
        const value = group.read(options.position);
        return { id, value, label: t`${group.label()} ${value}` };
      }
      const selected = group.read(options.position);
      const option = group.options.find((each) => each.value === selected);
      const label = option?.label();
      const name = label?.split(' · ')[0];
      if (group === primary && name && target.includes(name))
        return { id, value: selected, label: name };
      return {
        id,
        value: option?.value,
        label:
          label && group !== primary ? t`${group.label()} · ${label}` : label,
      };
    }) ?? [];
  const variant =
    status?.variant || rules.find((rule) => rule.id === primary?.id)?.label;
  const clock = invitationClock(status);
  const recipient =
    seat.holder.kind === 'invitation' ? seat.holder.person : null;
  const identity = JSON.stringify([
    session.gameKey,
    seat.participant.gameId,
    seat.invitation?.inviter,
    recipient,
  ]);
  return {
    identity,
    side: seat.side,
    seat: seat.sideLabel,
    variant,
    clock,
    players: setup.seats.length,
    target,
    rules,
  };
}

type Terms = ReturnType<typeof invitationTerms>;

function changedRules(terms: Terms, other: Terms) {
  const scores = terms.target
    .filter((fact) => !other.target.includes(fact))
    .flatMap((fact) => fact.split(' '));
  return terms.rules
    .filter((rule) =>
      other.rules.some((old) => old.id === rule.id && old.value !== rule.value)
    )
    .filter(
      (rule) =>
        typeof rule.value !== 'number' || !scores.includes(String(rule.value))
    )
    .map((rule) => rule.label);
}

function currentTerms(terms: Terms, previous: Terms) {
  const facts = [
    terms.variant,
    terms.clock || (previous.clock && t`Now untimed`),
    (terms.players !== previous.players || terms.players > 2) &&
      t`${terms.players} players`,
    ...terms.target,
    ...changedRules(terms, previous),
  ];
  return [...new Set(facts.filter(Boolean))].join(' · ');
}

function previousTerms(terms: Terms, previous: Terms) {
  const was = [
    previous.seat !== terms.seat && previous.seat,
    previous.variant !== terms.variant && previous.variant,
    terms.clock &&
      previous.clock !== terms.clock &&
      (previous.clock || t`Untimed`),
    previous.players !== terms.players && t`${previous.players} players`,
    ...previous.target.filter((fact) => !terms.target.includes(fact)),
    ...changedRules(previous, terms),
  ];
  return [...new Set(was.filter(Boolean))].join(' · ');
}

function summary(terms: Terms, previous: Terms) {
  if (previous.identity !== terms.identity) {
    const current = currentTerms(terms, terms);
    return current ? t`New invitation. ${current}` : t`New invitation.`;
  }
  const current = currentTerms(terms, previous);
  if (previous === terms) return current;
  const earlier = previousTerms(terms, previous);
  if (previous.clock && !terms.clock && !earlier) return current;
  const change = earlier
    ? t`Previously ${earlier}.`
    : t`Game settings changed.`;
  return [current, change].filter(Boolean).join('. ');
}

export function OwnInvitation(props: {
  readonly session: Pick<FramePlaceProps, 'people'>;
  readonly seat: FrameSetupSeat;
  readonly id?: string;
}): JSX.Element {
  return (
    <Show when={props.seat.invitation?.mine ? props.seat.invitation : null}>
      {(invitation) => (
        <Narrative
          purpose="body"
          update="event"
          id={props.id}
          testId={`game-session-${props.seat.side}-invitation`}
        >
          <FramePersonName
            person={invitation().inviter}
            plainName={invitation().inviterName}
            people={props.session.people}
            player
          />{' '}
          <Trans>invites you to play {props.seat.sideLabel}.</Trans>
        </Narrative>
      )}
    </Show>
  );
}

function useInvitationReview(props: Props) {
  const id = createUniqueId();
  const termsId = createUniqueId();
  const current = createMemo(() => invitationTerms(props), {
    equals: (before, after) => JSON.stringify(before) === JSON.stringify(after),
  });
  const first = untrack(current);
  const [review, setReview] = createSignal({ offer: first, previous: first });
  const details = createMemo(() => {
    const { offer, previous } = review();
    return summary(current(), offer === current() ? previous : offer);
  });
  const available = () =>
    props.session.connection === 'online' &&
    props.session.status &&
    !props.session.status.sending &&
    props.seat.invitation?.canAnswer
      ? current()
      : null;
  return {
    id,
    termsId,
    details,
    available,
    description: () => (details() ? `${id} ${termsId}` : id),
    reviewed: () => review().offer,
    acknowledge: (offer: Terms) =>
      setReview({ offer, previous: review().offer }),
    answer: (offer: Terms, operation: 'accept' | 'decline') =>
      props.session.onChoose({ operation, side: offer.side }),
  };
}

function invitationActions(
  shown: Terms,
  review: ReturnType<typeof useInvitationReview>
): JSX.Element {
  let active = true;
  onCleanup(() => {
    active = false;
  });
  const valid = () => active && review.available() === shown;
  return (
    <Show
      when={review.reviewed() === shown}
      fallback={
        <Action
          purpose="primary"
          scope="lobby"
          label={<Trans>Review changes</Trans>}
          describedBy={review.description()}
          run={() => {
            if (valid() && review.reviewed() !== shown)
              review.acknowledge(shown);
          }}
          dataSet={{ testid: 'game-session-review-invitation' }}
        />
      }
    >
      <SetupDecision
        task="invitation"
        side={shown.side}
        describedBy={review.description()}
        answer={async (operation) => {
          if (valid() && review.reviewed() === shown)
            await review.answer(shown, operation);
        }}
      />
    </Show>
  );
}

export function InvitationAnswer(props: Props): JSX.Element {
  const review = useInvitationReview(props);
  return (
    <PreparationStep
      task="start"
      progress={
        <>
          <OwnInvitation
            session={props.session}
            seat={props.seat}
            id={review.id}
          />
          <Show when={review.details()}>
            <Narrative
              purpose="metadata"
              update="event"
              id={review.termsId}
              testId="game-session-invitation-terms"
            >
              {review.details()}
            </Narrative>
          </Show>
        </>
      }
    >
      <Show
        when={review.available()}
        keyed
        fallback={
          <Narrative purpose="instruction" update="event">
            {props.session.connection === 'online'
              ? t`Waiting for confirmation…`
              : t`Reconnect to answer.`}
          </Narrative>
        }
      >
        {(shown) => invitationActions(shown, review)}
      </Show>
    </PreparationStep>
  );
}
