import { t } from '@lingui/core/macro';
import {
  GameCommand,
  GameResponse,
  TurnActions,
  type TurnOperation,
} from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Perspective } from '@pkgs/space-ui-client-ts/visit';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { FrameGameMenu, useBarFacts } from './game-frame-commands-view';
import { showPlayers } from './game-frame-stage';
import {
  FrameStageConditionLine,
  FrameStatusView,
  frameStageHeldUp,
} from './game-frame-status-view';
import type { FramePlaySeat } from './game-frame-view-types';
import {
  FrameFacts,
  GameSessionBoardLayout,
} from './game-session-board-layout';
import type { FramePlayProps } from './game-session-screen-view';

type Props = FramePlayProps;

function moverName(props: Props): string | null {
  const seats = [props.table.near, ...props.table.others].filter(
    (seat): seat is FramePlaySeat => seat !== null && seat.deciding
  );
  return seats.length === 1 ? (seats[0]?.plainName ?? null) : null;
}

function PlayLine(props: { readonly session: Props }): JSX.Element {
  const status = (): Props['status'] => {
    const line = props.session.status;
    if (line === null || !line.plainTurn) return line;
    if (line.actor === 'viewer') return { ...line, description: t`Your turn.` };
    return { ...line, description: t`Bot to move.` };
  };
  return (
    <Show
      when={
        props.session.phase === 'active' && props.session.viewerSide === null
      }
      fallback={
        <FrameStatusView
          status={status()}
          context={props.session.record?.turns === false ? 'real-time' : 'play'}
        />
      }
    >
      <Narrative
        purpose="guidance"
        meaning="inactive"
        testId="game-session-watching"
      >
        <Show
          when={props.session.status?.plainTurn ? props.session.status : null}
          fallback={
            <Show
              when={props.session.status?.description}
              fallback={
                <Trans>You're watching. Moves appear as they're played.</Trans>
              }
            >
              {props.session.status?.description}
            </Show>
          }
        >
          {(line) => (
            <Show
              when={moverName(props.session)}
              fallback={<Trans>You're watching. {line().description}</Trans>}
            >
              {(name) => <Trans>You're watching. {name()} to move.</Trans>}
            </Show>
          )}
        </Show>
      </Narrative>
    </Show>
  );
}

function commandsOffered(props: Props): boolean {
  return (
    props.play.canResign ||
    (props.play.canCancel && !props.play.heldResign) ||
    props.record?.history === true
  );
}

function ClaimWinAction(props: {
  readonly session: Pick<Props, 'play' | 'onChoose'>;
}): JSX.Element {
  return (
    <Show when={props.session.play.canClaimWin}>
      <GameCommand
        intent="claim-win"
        label={<Trans>Claim the win</Trans>}
        dataSet={{ testid: 'play-bots-claim-win' }}
        run={() => props.session.onChoose({ operation: 'claimWin' })}
      />
    </Show>
  );
}

function companionItems(
  companion: Props['companion'],
  spent: boolean
): readonly TurnOperation[] {
  const hint = {
    id: 'hint',
    label: t`Hint`,
    intent: 'companion-hint',
  } as const;
  if (spent)
    return [
      {
        ...hint,
        testId: 'play-bots-hint-spent',
        run: () => undefined,
        enabled: false,
      },
    ];
  if (companion === null || companion === undefined) return [];
  return [
    {
      ...hint,
      testId: 'play-bots-hint',
      run: companion.onHint,
      enabled: companion.canHint,
    },
  ];
}

function companionExplainsTurn(props: Props): boolean {
  return (
    props.companion != null &&
    props.status?.plainTurn === true &&
    !frameStageHeldUp(props)
  );
}

function PlayMenuOrPerspective(props: {
  readonly session: Props;
  readonly bar: ReturnType<typeof useBarFacts>;
}): JSX.Element {
  const hasMenu = () => commandsOffered(props.session) || props.bar.spent();
  return (
    <>
      <Show
        when={hasMenu()}
        fallback={
          props.session.viewerSide === null ? (
            <Perspective viewer="spectator" />
          ) : (
            <Perspective
              viewer="player"
              reversible={props.session.canFlip === true}
            />
          )
        }
      >
        <FrameGameMenu session={props.session} facts={props.bar.facts()} />
      </Show>
      <Show when={props.session.viewerSide === null && hasMenu()}>
        <Perspective viewer="spectator" />
      </Show>
    </>
  );
}

function PlayActions(props: { readonly session: Props }): JSX.Element {
  const bar = useBarFacts(props);
  return (
    <Show
      when={!(props.session.stopped && props.session.onReopen !== undefined)}
      fallback={
        <TurnActions scope="session" name={t`Game actions`}>
          <Action
            label={<Trans>Reopen game</Trans>}
            task="play"
            run={() => props.session.onReopen?.()}
            dataSet={{ testid: 'play-bots-reopen' }}
          />
        </TurnActions>
      }
    >
      <TurnActions
        scope="session"
        name={t`Game actions`}
        operations={[
          ...props.session.play.sessionActions,
          ...companionItems(props.session.companion, bar.hintSpent()),
        ]}
      >
        <ClaimWinAction session={props.session} />
        <PlayMenuOrPerspective session={props.session} bar={bar} />
        <GameResponse
          facts={bar.facts()}
          spent={bar.spent()}
          resign={() => props.session.onConfirm('resign')}
        />
        <Show when={props.session.play.heldResign}>
          <Action
            purpose="alternative"
            label={<Trans>Resign</Trans>}
            task="resign"
            disabled
            dataSet={{ testid: 'play-bots-resign-held' }}
          />
        </Show>
      </TurnActions>
    </Show>
  );
}

function unseatedBot(session: Props): string | null {
  if (showPlayers(session)) return null;
  const bot = session.table.others.find((seat) => seat.holder.kind === 'bot');
  return bot?.plainName ?? null;
}

/**
 * Play Bots' board. The host plays against a bot while space guests watch.
 */
export function PlayBotsStagePlace(props: {
  readonly session: Props;
}): JSX.Element {
  return (
    <GameSessionBoardLayout
      session={props.session}
      facts={
        <FrameFacts
          status={props.session.status}
          watchers={props.session.watchers}
          opponent={unseatedBot(props.session)}
        />
      }
      turnExplained={companionExplainsTurn(props.session)}
      statusLine={
        <Show
          when={!frameStageHeldUp(props.session)}
          fallback={
            <FrameStageConditionLine
              stopped={props.session.stopped}
              connection={props.session.connection}
              play={props.session.play}
              people={props.session.people}
            />
          }
        >
          <PlayLine session={props.session} />
        </Show>
      }
      actions={<PlayActions session={props.session} />}
    />
  );
}
