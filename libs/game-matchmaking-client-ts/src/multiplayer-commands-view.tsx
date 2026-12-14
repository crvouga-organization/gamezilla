import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type {
  MultiplayerGameCommands,
  MultiplayerGameView,
} from './multiplayer-game-view';
import type { MultiplayerPlaceFrame } from './multiplayer-place-frame';

type CommandsProps = MultiplayerPlaceFrame & {
  readonly game: MultiplayerGameView;
  readonly commands: MultiplayerGameCommands;
  readonly onMoves: () => void;
  /** Closes the sheet, back to the game. */
  readonly onClose: () => void;
  readonly onBrowse: () => void;
  /** No connection: draw, resign and abort stay held back. */
  readonly offline?: boolean | undefined;
  readonly visible?: boolean | undefined;
};

function useSending(onAccepted: () => void) {
  const [sending, setSending] = createSignal(false);
  const send = (operation: () => Promise<void>): void => {
    if (sending()) return;
    setSending(true);
    void operation()
      .then(onAccepted, () => undefined)
      .finally(() => setSending(false));
  };
  return { sending, send };
}

function LeaveRows(
  props: {
    readonly match: Pick<CommandsProps, 'game' | 'offline' | 'commands'>;
  } & { readonly busy: boolean }
): JSX.Element {
  return (
    <Show when={props.match.game.leave}>
      {(leave) => (
        <Collection scope="topic">
          <Show
            when={leave() === 'resign'}
            fallback={
              <Entry
                behavior="perform"
                topic="abortMatch"
                title={
                  <Trans>
                    Abort
                    <Supplement purpose="description">
                      {' '}
                      the multiplayer game
                    </Supplement>
                  </Trans>
                }
                description={<Trans>No result and no rating change.</Trans>}
                consequence="destructive"
                disabled={props.busy || props.match.offline === true}
                run={() => props.match.commands.ask('abort')}
                dataSet={{ testid: 'multiplayer-abort' }}
              />
            }
          >
            <Entry
              behavior="perform"
              topic="resign"
              title={
                <Trans>
                  Resign
                  <Supplement purpose="description">
                    {' '}
                    multiplayer game
                  </Supplement>
                </Trans>
              }
              description={<Trans>Ends the game now.</Trans>}
              consequence="destructive"
              disabled={props.busy || props.match.offline === true}
              run={() => props.match.commands.ask('resign')}
              dataSet={{ testid: 'multiplayer-resign' }}
            />
          </Show>
        </Collection>
      )}
    </Show>
  );
}

function BoardRows(
  props: {
    readonly match: Pick<
      CommandsProps,
      'game' | 'commands' | 'onClose' | 'stage' | 'onMoves'
    >;
  } & { readonly busy: boolean }
): JSX.Element {
  return (
    <>
      <Show when={props.match.game.flip}>
        {(flip) => (
          <Entry
            behavior="perform"
            topic="changeSides"
            title={<Trans>Flip board</Trans>}
            value={
              <Show when={flip().flipped} fallback={<Trans>Your side</Trans>}>
                <Trans>Other side</Trans>
              </Show>
            }
            disabled={props.busy}
            run={() => {
              props.match.commands.flip();
              props.match.onClose();
            }}
            dataSet={{ testid: 'multiplayer-flip-board' }}
          />
        )}
      </Show>
      <Show when={props.match.stage === 'playing' && props.match.game.moves}>
        {(moves) => (
          <Entry
            behavior="open"
            topic="moveHistory"
            title={<Trans>Review moves</Trans>}
            value={moves().moves.length}
            disabled={props.busy}
            run={() => props.match.onMoves()}
            dataSet={{ testid: 'multiplayer-open-moves' }}
          />
        )}
      </Show>
    </>
  );
}

function DrawRows(
  props: {
    readonly match: Pick<CommandsProps, 'game' | 'offline' | 'commands'>;
  } & { readonly draw: ReturnType<typeof useSending> }
): JSX.Element {
  return (
    <>
      <Show when={props.match.game.draw === 'offer'}>
        <Entry
          behavior="perform"
          topic="draw"
          title={
            <Trans>
              Offer a<Supplement purpose="description"> multiplayer</Supplement>{' '}
              draw
            </Trans>
          }
          control={
            props.draw.sending() ? (
              <Loading scope="operation" label={t`Sending`} />
            ) : undefined
          }
          disabled={props.draw.sending() || props.match.offline === true}
          run={() => props.draw.send(props.match.commands.offerDraw)}
          dataSet={{ testid: 'multiplayer-offer-draw' }}
        />
      </Show>
      <Show when={props.match.game.draw === 'offered'}>
        <Entry
          behavior="read"
          topic="draw"
          title={<Trans>Draw offered</Trans>}
          description={
            <Show
              when={props.match.game.drawVotes}
              fallback={<Trans>Waiting for your opponent to answer.</Trans>}
            >
              {(votes) => (
                <Trans>
                  {votes().agreed} of {votes().total} players agreed.
                </Trans>
              )}
            </Show>
          }
          disabled
          dataSet={{ testid: 'multiplayer-draw-offered-row' }}
        />
      </Show>
    </>
  );
}

/**
 * The matched game's commands, one row each: offering a draw, turning the
 * board around, stepping through the moves, then, apart, the one that ends
 * the game. A row that sends a command shows it going and returns to the
 * game once it is accepted.
 */
export function MultiplayerCommandsView(props: CommandsProps): JSX.Element {
  const draw = useSending(() => props.onClose());
  const reviewable = () =>
    props.stage === 'playing' && props.game.moves !== null;
  return (
    <Surface
      purpose="commands"
      visible={props.visible ?? true}
      onClose={() => props.onClose()}
      title={<Trans>Game menu</Trans>}
      closeDataSet={{ testid: 'multiplayer-commands-close' }}
      dataSet={{ screen: 'matchmaking-stage-menu' }}
    >
      <Section purpose="workflow">
        <Show
          when={
            props.game.draw === 'offer' ||
            props.game.draw === 'offered' ||
            props.game.flip !== null ||
            reviewable()
          }
        >
          <Collection scope="topic">
            <DrawRows match={props} draw={draw} />
            <BoardRows match={props} busy={draw.sending()} />
          </Collection>
        </Show>
        <Show when={props.game.leave !== null}>
          <Collection scope="topic">
            <Entry
              behavior="open"
              topic="gameChoices"
              title={<Trans>Game choices</Trans>}
              description={<Trans>Keep this game to return to later.</Trans>}
              disabled={draw.sending()}
              run={props.onBrowse}
              dataSet={{ testid: 'multiplayer-browse-games' }}
            />
          </Collection>
        </Show>
        <LeaveRows match={props} busy={draw.sending()} />
      </Section>
    </Surface>
  );
}
