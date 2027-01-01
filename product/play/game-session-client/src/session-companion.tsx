import { t } from '@lingui/core/macro';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import {
  type CompanionPrompt,
  Guidance,
} from '@product/game-companion-client/guidance';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { FramePlaceProps } from './game-session-screen-view';

type PlaySession = Pick<
  FramePlaceProps,
  | 'status'
  | 'gameKey'
  | 'boardTip'
  | 'phase'
  | 'record'
  | 'ruleReminder'
  | 'goal'
  | 'mode'
  | 'viewerSide'
  | 'table'
  | 'companion'
  | 'companionFacts'
>;

function opening(session: PlaySession): boolean {
  const { boardTip, record } = session;
  return (
    boardTip?.opening ?? (record?.turns === true && record.moves.length === 0)
  );
}

function boardPrompt(session: PlaySession): CompanionPrompt | undefined {
  const { gameKey, boardTip, phase, record } = session;
  if (phase !== 'active' || !gameKey) return undefined;
  const facts = session.companionFacts ?? {};
  if (opening(session))
    return {
      scope: 'bot',
      key: `${gameKey}:start`,
      query: { concept: 'gameStarted', ...facts },
    };
  const ply = record?.moves.length ?? 0;
  const spoken = boardTip && !boardTip.quiet ? boardTip : null;
  return {
    scope: 'bot',
    key: [gameKey, ply, boardTip?.topic].join(':'),
    ...(spoken ? tipPrompt(spoken, facts) : QUIET),
  };
}

const QUIET: Pick<CompanionPrompt, 'query'> = {
  query: { concept: 'observing' },
};

function tipPrompt(
  tip: GameCompanionTip,
  facts: Partial<NonNullable<PlaySession['companionFacts']>>
): Pick<CompanionPrompt, 'query' | 'focus' | 'exactOnly'> {
  return {
    exactOnly: true,
    query: {
      concept: 'board',
      topic: tip.topic,
      urgent: !!tip.urgent,
      ...facts,
    },
    focus: tip.cells ? { cells: tip.cells } : undefined,
  };
}

export function waitingForChoices(
  session: Pick<PlaySession, 'phase' | 'viewerSide' | 'table'>
): boolean {
  const side = session.viewerSide;
  if (side === null || session.phase !== 'active') return false;
  const { near, others } = session.table;
  const viewer =
    near?.side === side ? near : others.find((seat) => seat.side === side);
  return viewer?.committed === true && !viewer.privateSetup;
}

function commentary(session: PlaySession) {
  if (session.mode !== 'vs-bot' || session.viewerSide === null) return null;
  if (waitingForChoices(session))
    return {
      message: t`Your choice is in. Waiting for others.`,
      mood: 'calm' as const,
    };
  return session.companion?.line;
}

export function SessionCompanion(props: {
  readonly session: PlaySession;
}): JSX.Element {
  const guidance = () => {
    if (props.session.mode !== 'vs-bot' || props.session.viewerSide === null)
      return undefined;
    if (props.session.boardTip) return props.session.boardTip.message;
    if (
      props.session.record?.turns &&
      props.session.status?.actor === 'opponent'
    )
      return t`Let’s see how they answer.`;
    if (props.session.record?.moves.length && props.session.ruleReminder)
      return props.session.ruleReminder;
    return (
      props.session.goal ||
      props.session.ruleReminder ||
      t`Select a move to see it on the board.`
    );
  };
  return (
    <Show
      when={commentary(props.session)}
      fallback={
        <Show when={guidance()}>
          {(message) => (
            <Guidance
              purpose="goal"
              prompt={boardPrompt(props.session)}
              mood={props.session.boardTip?.mood}
              message={message()}
              boardProvidesGoal={false}
            />
          )}
        </Show>
      }
    >
      {(line) => <Guidance purpose="move" commentary={line()} />}
    </Show>
  );
}

export function ReplayPrompt(props: {
  readonly ply: number;
  readonly total: number;
  readonly tip?: GameCompanionTip | null | undefined;
}): JSX.Element {
  const question = () => {
    if (props.tip) return props.tip.message;
    if (props.ply === 0) return t`Step through and I'll walk you through it.`;
    if (props.ply === props.total)
      return t`Great review. Carry one takeaway forward.`;
    return t`Stepping through. Notice how the threats shift here.`;
  };
  return (
    <Show when={props.total > 0}>
      <Guidance
        purpose="question"
        message={question()}
        mood={props.tip?.mood ?? 'curious'}
        prompt={{
          scope: 'review',
          key: [props.ply, props.total, props.tip?.topic].join(':'),
          exactOnly: Boolean(props.tip),
          query: props.tip
            ? { concept: 'boardReviewed', topic: props.tip.topic }
            : {
                concept:
                  props.ply === 0
                    ? 'reviewStarted'
                    : props.ply === props.total
                      ? 'reviewEnded'
                      : 'replayStep',
              },
        }}
      />
    </Show>
  );
}
