import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import {
  type MultiplayerGameCommands,
  type MultiplayerGameView,
  mayClaim,
} from './multiplayer-game-view';
import type { MultiplayerPlaceFrame } from './multiplayer-place-frame';

type CommandsProps = Pick<MultiplayerPlaceFrame, 'stage'> & {
  readonly game: MultiplayerGameView;
  readonly commands: MultiplayerGameCommands;
  readonly onMoves: () => void;
  /** Closes the sheet, back to the game. */
  readonly onClose: () => void;
  readonly canCommand: boolean;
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
    readonly match: Pick<CommandsProps, 'game' | 'canCommand' | 'commands'>;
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
                title={<Trans>Abort the multiplayer game</Trans>}
                description={<Trans>No result and no rating change.</Trans>}
                consequence="destructive"
                disabled={props.busy || !props.match.canCommand}
                run={() => props.match.commands.ask('abort')}
                dataSet={{ testid: 'multiplayer-abort' }}
              />
            }
          >
            <Entry
              behavior="perform"
              topic="resign"
              title={<Trans>Resign multiplayer game</Trans>}
              description={
                <Show
                  when={props.match.game.seat === 'kept'}
                  fallback={<Trans>Ends the game now.</Trans>}
                >
                  <Trans>The others keep playing without you.</Trans>
                </Show>
              }
              consequence="destructive"
              disabled={props.busy || !props.match.canCommand}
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

function ClaimDrawRow(props: {
  readonly match: Pick<CommandsProps, 'game' | 'canCommand' | 'commands'>;
}): JSX.Element {
  return (
    <Show when={mayClaim(props.match.game)}>
      <Entry
        behavior="perform"
        topic="draw"
        title={<Trans>Claim a draw</Trans>}
        description={<Trans>Your opponent stayed away.</Trans>}
        disabled={!props.match.canCommand}
        run={() => props.match.commands.ask('claim-draw')}
        dataSet={{ testid: 'multiplayer-claim-draw-row' }}
      />
    </Show>
  );
}

function DrawRows(
  props: {
    readonly match: Pick<CommandsProps, 'game' | 'canCommand' | 'commands'>;
  } & { readonly draw: ReturnType<typeof useSending> }
): JSX.Element {
  return (
    <>
      <ClaimDrawRow match={props.match} />
      <Show
        when={
          props.match.game.draw === 'offer' &&
          mayClaim(props.match.game) === null
        }
      >
        <Entry
          behavior="perform"
          topic="draw"
          title={<Trans>Draw</Trans>}
          control={
            props.draw.sending() ? (
              <Loading scope="operation" label={t`Sending`} />
            ) : undefined
          }
          disabled={props.draw.sending() || !props.match.canCommand}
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
            mayClaim(props.game) !== null ||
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
        <LeaveRows match={props} busy={draw.sending()} />
      </Section>
    </Surface>
  );
}
