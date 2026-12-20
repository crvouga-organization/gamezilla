import { t } from '@lingui/core/macro';
import {
  GameInformation,
  PendingPlayfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import {
  GameCommand,
  MatchDecisions,
  TurnActions,
} from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { MultiplayerBoardSlot } from './matchmaking-screen-view';
import type {
  MultiplayerGameCommands,
  MultiplayerGameView,
} from './multiplayer-game-view';
import { MultiplayerMoveList } from './multiplayer-move-list';
import {
  type MultiplayerPlaceFrame,
  MultiplayerStagePlace,
} from './multiplayer-place-frame';
import type { MultiplayerStage } from './use-multiplayer-stage';

type PlayProps = MultiplayerPlaceFrame & {
  readonly title: string;
  readonly goal?: string | undefined;
  readonly menuOpen: boolean;
  /** The seats around the board on the live position, with its information. */
  readonly board: MultiplayerBoardSlot | undefined;
  /** The line that says whose turn it is. */
  readonly status: JSX.Element;
  /** A refused move, drawn on the board. */
  readonly actionFeedback?: JSX.Element;
  readonly game: MultiplayerGameView;
  readonly commands: MultiplayerGameCommands;
  readonly onMenu: () => void;
  readonly onMoves: () => void;
  /** The moves sheet is open over the board, with its own list. */
  readonly movesOpen?: boolean | undefined;
  /**
   * No connection: offering a draw and resigning stay in their places, held
   * back, as the game-session stage holds them, under the line that says why.
   */
  readonly offline?: boolean | undefined;
  readonly over?: boolean | undefined;
};

export function multiplayerHasCommands(
  game: MultiplayerGameView,
  stage: MultiplayerStage
): boolean {
  return (
    game.leave !== null ||
    game.draw === 'offer' ||
    game.draw === 'offered' ||
    game.flip !== null ||
    (stage === 'playing' && game.moves !== null)
  );
}

/** The one way to the game's commands, where there are any. */
export function MultiplayerCommandsControl(props: {
  readonly game: MultiplayerGameView;
  readonly stage: MultiplayerStage;
  readonly onMenu: () => void;
}): JSX.Element {
  return (
    <Show when={multiplayerHasCommands(props.game, props.stage)}>
      <Action
        purpose="alternative"
        label={<Trans>Game menu</Trans>}
        task="more"
        run={() => props.onMenu()}
        dataSet={{ testid: 'multiplayer-open-commands' }}
      />
    </Show>
  );
}

const heldBack = (match: Pick<PlayProps, 'offline' | 'over'>): boolean =>
  match.offline === true || match.over === true;

function DrawAcceptAction(props: {
  readonly match: Pick<PlayProps, 'game' | 'commands' | 'offline' | 'over'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.draw === 'answer'}>
      <GameCommand
        intent="accept-draw"
        run={props.match.commands.acceptDraw}
        disabled={heldBack(props.match)}
        label={
          <Trans>
            Accept
            <Supplement purpose="description"> the multiplayer draw</Supplement>
          </Trans>
        }
        dataSet={{ testid: 'multiplayer-accept-draw' }}
      />
    </Show>
  );
}

function DrawDeclineAction(props: {
  readonly match: Pick<PlayProps, 'game' | 'commands' | 'offline' | 'over'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.draw === 'answer'}>
      <GameCommand
        intent="decline-draw"
        run={props.match.commands.declineDraw}
        disabled={heldBack(props.match)}
        label={
          <Trans>
            Decline
            <Supplement purpose="description"> the multiplayer draw</Supplement>
          </Trans>
        }
        dataSet={{ testid: 'multiplayer-decline-draw' }}
      />
    </Show>
  );
}

function DrawOfferedAction(props: {
  readonly match: Pick<PlayProps, 'game'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.draw === 'offered'}>
      <Action
        purpose="alternative"
        task="accept"
        disabled
        label={
          <Show
            when={props.match.game.drawVotes}
            fallback={<Trans>Draw offered</Trans>}
          >
            {(votes) => (
              <Trans>
                Draw offered ({votes().agreed}/{votes().total})
              </Trans>
            )}
          </Show>
        }
        dataSet={{ testid: 'multiplayer-draw-offered' }}
      />
    </Show>
  );
}

type QuickProps = {
  match: PlayProps;
  response: { more: boolean; leave: MultiplayerGameView['leave'] };
};

function OfferDrawAction(props: {
  readonly match: PlayProps;
  readonly more: boolean;
}): JSX.Element {
  return (
    <Show when={props.match.game.draw === 'offer'}>
      <GameCommand
        intent="offer-draw"
        run={props.match.commands.offerDraw}
        label={
          <Trans>
            Offer<Supplement purpose="description"> a multiplayer</Supplement>{' '}
            draw
          </Trans>
        }
        disabled={heldBack(props.match)}
        dataSet={{
          testid: props.more
            ? 'multiplayer-offer-draw-now'
            : 'multiplayer-offer-draw',
        }}
      />
    </Show>
  );
}

function QuickCommands(props: QuickProps): JSX.Element {
  return (
    <>
      <OfferDrawAction match={props.match} more={props.response.more} />
      <DrawOfferedAction match={props.match} />
      <Show when={props.response.leave}>
        {(leave) => (
          <Action
            purpose={
              props.match.offline === true ? 'alternative' : 'request-removal'
            }
            label={
              <Show
                when={leave() === 'abort'}
                fallback={
                  <Trans>
                    Resign
                    <Supplement purpose="description">
                      {' '}
                      the multiplayer game
                    </Supplement>
                  </Trans>
                }
              >
                <Trans>
                  Abort
                  <Supplement purpose="description">
                    {' '}
                    the multiplayer game
                  </Supplement>
                </Trans>
              </Show>
            }
            task={leave() === 'abort' ? 'cancel' : 'resign'}
            disabled={heldBack(props.match)}
            run={() => props.match.commands.ask(leave())}
            dataSet={{
              testid: props.response.more
                ? 'multiplayer-leave-now'
                : 'multiplayer-' + leave(),
              leave: leave(),
            }}
          />
        )}
      </Show>
    </>
  );
}

function allMovesLink(props: PlayProps) {
  return (props.game.moves?.moves.length ?? 0) > 0
    ? () => props.onMoves()
    : undefined;
}

function MatchCommandBar(props: { readonly match: PlayProps }): JSX.Element {
  return (
    <TurnActions
      scope="session"
      name={t`Game actions`}
      dataSet={{ answering: String(props.match.game.draw === 'answer') }}
    >
      <DrawAcceptAction match={props.match} />
      <DrawDeclineAction match={props.match} />
      <MatchDecisions
        facts={{
          draw: props.match.game.draw,
          leave: props.match.game.leave,
          canFlip: !!props.match.game.flip,
          recorded: !!props.match.game.moves,
          choosing: !!props.match.menuOpen,
        }}
        flip={
          <Action
            purpose="alternative"
            label={<Trans>Flip board</Trans>}
            task="flip-board"
            selected={props.match.game.flip?.flipped}
            run={props.match.commands.flip}
            dataSet={{ testid: 'multiplayer-flip-board' }}
          />
        }
        moves={
          <Action
            purpose="alternative"
            label={<Trans>Moves</Trans>}
            task="list"
            run={() => props.match.onMoves()}
            dataSet={{ testid: 'multiplayer-open-moves' }}
          />
        }
        response={(state) => (
          <QuickCommands match={props.match} response={state} />
        )}
        other={
          <MultiplayerCommandsControl
            game={props.match.game}
            stage={props.match.stage}
            onMenu={props.match.onMenu}
          />
        }
      />
    </TurnActions>
  );
}

function MatchHistory(props: {
  readonly match: Pick<PlayProps, 'game' | 'commands' | 'onMoves'>;
}): JSX.Element {
  return (
    <Show when={props.match.game.moves}>
      {(moves) => (
        <GameInformation topic="match-moves">
          <MultiplayerMoveList
            moves={moves()}
            perTurn={props.match.game.players}
            onChoose={(ply) => {
              props.match.commands.chooseMove(ply);
              props.match.onMoves();
            }}
          />
        </GameInformation>
      )}
    </Show>
  );
}

export function MatchmakingStageView(props: PlayProps): JSX.Element {
  const device = useSpaceSessionStatus();
  return (
    <MultiplayerStagePlace
      stage={props.stage}
      clock={props.clock}
      target={props.target}
      title={props.title}
    >
      <PlaySession
        task="match"
        canFlip={props.game.flip !== null}
        seats={props.game.players}
        notices={props.notices}
        status={device?.readOnly ? undefined : props.status}
        review={device?.readOnly ? undefined : allMovesLink(props)}
        commands={
          device?.readOnly ? undefined : <MatchCommandBar match={props} />
        }
        history={props.movesOpen ? undefined : <MatchHistory match={props} />}
      >
        {props.board?.({ feedback: props.actionFeedback }) ?? (
          <PendingPlayfield />
        )}
      </PlaySession>
    </MultiplayerStagePlace>
  );
}
