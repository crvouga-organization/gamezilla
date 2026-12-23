import { t } from '@lingui/core/macro';
import { Guidance } from '@platform/game-companion-client/guidance';
import {
  type Competitor,
  Outcome,
  type SessionVerdict,
} from '@platform/game-ui-client/game-result/completion';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { CompanionReviewStatus, reviewRead } from './companion-review-view';
import { FrameHolderAvatar, FrameHolderName } from './game-frame-people';
import { rematchLine } from './game-frame-rematch-readiness';
import { FrameResultView } from './game-frame-result-view';
import type {
  FramePeople,
  FrameResult,
  FrameStanding,
} from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = FramePlaceProps;

function resultTip(verdict: SessionVerdict) {
  if (verdict === 'won')
    return t`Nice win. Everything came together cleanly there.`;
  if (verdict === 'lost')
    return t`Good effort. Let's look back at the key moment.`;
  if (verdict === 'drawn') return t`A fair draw. Both sides held steady.`;
  return t`Good game. Thanks for playing.`;
}

function drawn(result: Props['result']): boolean {
  const standings = result?.standings ?? [];
  return (
    standings.length > 1 && standings.every((standing) => standing.place === 1)
  );
}

function sessionVerdict(session: Props): SessionVerdict {
  if (session.phase === 'cancelled') return 'cancelled';
  if (session.result === null) return 'pending';
  if (session.result.team) return 'observed';
  if (session.result.stopped) return 'stopped';
  const own = session.result.standings.find((row) => row.you);
  if (drawn(session.result)) return own ? 'drawn' : 'observedDraw';
  if (!own) return 'observed';
  return own.place === 1 ? 'won' : 'lost';
}

function outcomeReason(props: Props): string {
  if (props.phase === 'cancelled')
    return t`Nobody won; the game was stopped before it finished.`;
  if (props.result === null) return '';
  if (props.result.stopped) return props.result.reason ?? '';
  const description = props.status?.description ?? '';
  if (!drawn(props.result)) return description;
  if (props.result.reason) return props.result.reason;
  return /^game drawn\.?$/i.test(description.trim()) ? '' : description;
}

function outcomeCaption(props: Props): string | undefined {
  const note = props.result?.note ?? '';
  const caption = [outcomeReason(props), note]
    .filter((part) => part !== '')
    .join(' ');
  return caption === '' ? undefined : caption;
}

function duelScore(standing: FrameStanding, tied: boolean): string {
  if (standing.score !== null) return standing.score;
  if (tied) return '½';
  return standing.place === 1 ? '1' : '0';
}

function duelists(
  result: FrameResult | null,
  people: FramePeople | undefined
): readonly [Competitor, Competitor] | null {
  if (!result) return null;
  const [one, two] = [...result.standings].sort(
    (a, b) => Number(b.you) - Number(a.you)
  );
  if (!one || !two || result.standings.length !== 2 || result.stopped)
    return null;
  const tied = one.place === two.place;
  const player = (standing: FrameStanding): Competitor => ({
    id: standing.id,
    name: (
      <FrameHolderName
        holder={standing.holder}
        plainName={standing.name}
        people={people}
      />
    ),
    avatar: (
      <FrameHolderAvatar
        holder={standing.holder}
        plainName={standing.name}
        purpose="result"
        people={people}
      />
    ),
    score: duelScore(standing, tied),
    winner: !tied && standing.place === 1,
  });
  return [player(one), player(two)];
}

function resultPrompt(
  session: Props,
  result: SessionVerdict,
  exactOnly = false
) {
  const outcome =
    result === 'won'
      ? 'win'
      : result === 'lost'
        ? 'lose'
        : result === 'drawn'
          ? 'draw'
          : null;
  if (!outcome || session.viewerSide === null) return undefined;
  return {
    scope: 'bot',
    key: session.gameKey + ':result',
    ...(exactOnly ? { exactOnly: true } : {}),
    query: { concept: 'gameEnded', outcome, ...session.companionFacts },
  };
}

function OutcomeReview(props: {
  readonly session: Props;
  readonly verdict: SessionVerdict;
}): JSX.Element {
  const space = useSpaceSessionStatus();
  return (
    <Show
      when={
        props.session.mode === 'vs-bot' &&
        props.session.viewerSide !== null &&
        !space?.following
      }
    >
      <Show
        when={props.session.companionReview}
        fallback={
          <Show when={props.session.result}>
            <Guidance
              prompt={resultPrompt(props.session, props.verdict)}
              message={resultTip(props.verdict)}
              purpose="outcome"
            />
          </Show>
        }
      >
        {(review) => (
          <CompanionReviewStatus review={review()}>
            <Guidance
              prompt={resultPrompt(props.session, props.verdict, true)}
              message={review().summary.message}
              mood={review().summary.mood}
              contextKey={`${review().id}:result`}
              purpose="summary"
              settled={reviewRead(review())}
            />
          </CompanionReviewStatus>
        )}
      </Show>
    </Show>
  );
}

export function FrameOutcomeCard(props: {
  readonly session: Props;
}): JSX.Element {
  const verdict = createMemo(() => sessionVerdict(props.session));
  const contest = () =>
    props.session.result?.team ? null : props.session.result;
  const title = (): string =>
    props.session.result?.headline ??
    (props.session.phase === 'cancelled'
      ? t`The game was cancelled`
      : (props.session.status?.description ?? t`Game finished`));
  return (
    <Outcome
      activity="session"
      verdict={verdict()}
      title={title()}
      explanation={outcomeCaption(props.session)}
      titleId="game-session-result-headline"
      testId="game-session-outcome"
      players={duelists(contest(), props.session.people)}
      review={<OutcomeReview session={props.session} verdict={verdict()} />}
      offer={rematchLine(props.session.next)}
      standings={
        <Show when={contest()}>
          {(result) => (
            <FrameResultView result={result()} people={props.session.people} />
          )}
        </Show>
      }
    />
  );
}
