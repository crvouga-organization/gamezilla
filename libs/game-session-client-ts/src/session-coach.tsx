import { t } from '@lingui/core/macro';
import {
  type CoachPrompt,
  Guidance,
} from '@pkgs/game-coach-client-ts/guidance';
import type { GameCoachTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { FramePlaceProps } from './game-session-screen-view';
import type { CoachFacts } from './session-coach-facts';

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
  | 'coach'
  | 'coachFacts'
>;

function opening(session: PlaySession): boolean {
  const { boardTip, record } = session;
  return (
    boardTip?.opening ?? (record?.turns === true && record.moves.length === 0)
  );
}

type PromptFacts = Partial<CoachFacts>;

function tipWords(tip: GameCoachTip, turns: boolean, facts: PromptFacts) {
  return {
    query: {
      concept: 'board',
      topic: tip.topic,
      urgent: !!tip.urgent,
      ...facts,
    },
    focus: tip.cells ? { cells: tip.cells } : undefined,
    idle: turns ? { concept: 'botIdle', ...facts } : undefined,
  };
}

function movePrompt(
  session: PlaySession,
  gameKey: string,
  facts: PromptFacts
): CoachPrompt {
  const { boardTip, record } = session;
  const ply = record?.moves.length ?? 0;
  return {
    scope: 'bot',
    key: [gameKey, ply, boardTip?.topic].join(':'),
    ...(boardTip && !boardTip.quiet
      ? tipWords(boardTip, !!record?.turns, facts)
      : { query: { concept: 'observing' } }),
  };
}

function boardPrompt(session: PlaySession): CoachPrompt | undefined {
  const { gameKey, phase } = session;
  if (phase !== 'active' || !gameKey) return undefined;
  const facts: PromptFacts = session.coachFacts ?? {};
  if (!opening(session)) return movePrompt(session, gameKey, facts);
  return {
    scope: 'bot',
    key: `${gameKey}:start`,
    query: { concept: 'gameStarted', ...facts },
  };
}

export function SessionCoach(props: {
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
      when={
        props.session.mode === 'vs-bot' &&
        props.session.viewerSide !== null &&
        props.session.coach
      }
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
      {(coach) => <Guidance purpose="move" commentary={coach().line} />}
    </Show>
  );
}

export function ReplayPrompt(props: {
  readonly ply: number;
  readonly total: number;
  readonly tip?: GameCoachTip | null | undefined;
}): JSX.Element {
  const question = () => {
    if (props.tip) return props.tip.message;
    if (props.ply === 0)
      return t`Try to predict the next move before you reveal it.`;
    if (props.ply === props.total)
      return t`Where did the game turn? Step back to that moment.`;
    return t`What changed here? Go back one step to compare.`;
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
