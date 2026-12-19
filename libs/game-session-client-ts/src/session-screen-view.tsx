import { useResultReveal } from '@pkgs/game-ui-client-ts/game-activity';
import {
  Activity,
  useSpaceSessionStatus,
} from '@pkgs/ui-semantic-client-ts/semantic-session';
import {
  type DenialView,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createSignal,
  Match,
  merge,
  onCleanup,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import { FrameMovesPlace } from './game-frame-moves-view';
import { FrameResultPlace } from './game-frame-result-place-view';
import { createFrameConfirm, FrameConfirmDialog } from './game-frame-shell';
import { withStableTable } from './game-frame-stable-table';
import type { FramePhase, FrameSetup } from './game-frame-view-types';
import type {
  FramePlaceProps,
  FramePlayProps,
  GameSessionScreenViewProps,
} from './game-session-screen-view';
import { PlayBotsEntryPlace } from './play-bots-entry-view';
import { PlayBotsSetupPlace } from './play-bots-setup-view';
import { PlayBotsStagePlace } from './play-bots-stage-view';
import { PlayFriendSetupPlace } from './play-friend-setup-view';
import { PlayFriendStagePlace } from './play-friend-stage-view';
import { PlaySetupEntry } from './play-setup-entry';

export function SessionDenial(props: {
  mode: FramePlaceProps['mode'];
  title: JSX.Element;
  denial: DenialView;
}): JSX.Element {
  return (
    <Activity
      purpose="task"
      route={
        props.mode === 'vs-bot' ? 'play-bots-denied' : 'play-friend-denied'
      }
      title={props.title}
    >
      <Restriction denial={props.denial} />
    </Activity>
  );
}

type SessionPages = {
  readonly mode: FramePlaceProps['mode'];
  readonly Entry: (props: { session: FramePlaceProps }) => JSX.Element;
  readonly Setup: (props: {
    session: FramePlaceProps & { readonly setup: FrameSetup };
  }) => JSX.Element;
  readonly Stage: (props: { session: FramePlayProps }) => JSX.Element;
};
export function framePlays(phase: FramePhase): boolean {
  return phase === 'active' || phase === 'completed' || phase === 'cancelled';
}

function SessionSetup(props: {
  session: FramePlaceProps;
  pages: SessionPages;
}): JSX.Element {
  return (
    <Show
      when={props.session.phase === 'configuring' ? props.session.setup : null}
      fallback={<props.pages.Entry session={props.session} />}
    >
      {(setup) => {
        const preparing = merge(props.session, {
          get setup() {
            return setup();
          },
        });
        return <props.pages.Setup session={preparing} />;
      }}
    </Show>
  );
}
function SessionPlay(props: {
  session: FramePlaceProps;
  pages: SessionPages;
  confirming: boolean;
}): JSX.Element {
  const [moves, setMoves] = createSignal(false);
  const reveal = useResultReveal(
    () => props.session.phase === 'completed',
    () => props.confirming || moves()
  );
  const showMoves = (shown: boolean): void => {
    setMoves(shown);
    props.session.onReviewing?.(shown);
  };
  const closeMoves = (): void => {
    showMoves(false);
    props.session.onReturnLive();
  };
  onCleanup(() => {
    props.session.onReviewing?.(false);
    props.session.onReturnLive();
  });
  const active = merge(props.session, { onOpenMoves: () => showMoves(true) });
  return (
    <Switch>
      <Match when={moves() ? props.session.record : null}>
        {(record) => {
          const review = merge(props.session, {
            get record() {
              return record();
            },
          });
          return <FrameMovesPlace session={review} onClose={closeMoves} />;
        }}
      </Match>
      <Match
        when={
          props.session.phase === 'active' ||
          (props.session.phase === 'completed' && !reveal())
        }
      >
        <props.pages.Stage session={active} />
      </Match>
      <Match when={framePlays(props.session.phase)}>
        <FrameResultPlace session={active} confirming={props.confirming} />
      </Match>
    </Switch>
  );
}

const sessions = {
  'vs-human': {
    mode: 'vs-human',
    Entry: PlaySetupEntry,
    Setup: PlayFriendSetupPlace,
    Stage: PlayFriendStagePlace,
  },
  'vs-bot': {
    mode: 'vs-bot',
    Entry: PlayBotsEntryPlace,
    Setup: PlayBotsSetupPlace,
    Stage: PlayBotsStagePlace,
  },
} satisfies Record<FramePlaceProps['mode'], SessionPages>;
/** Setup or Play, from the game's phase alone, with shared denial and confirmation controls. */
export function SessionScreenView(props: {
  session: GameSessionScreenViewProps;
  mode: FramePlaceProps['mode'];
}): JSX.Element {
  const owner = untrack(() => props.session.confirm);
  const confirm = owner ?? createFrameConfirm();
  const device = useSpaceSessionStatus();
  createEffect(
    () => device?.readOnly,
    (locked) => {
      if (locked) confirm.close();
    }
  );
  const session = merge(withStableTable(props.session), {
    get mode() {
      return props.mode;
    },
    onConfirm: confirm.ask,
  });
  return (
    <>
      <Show
        when={props.session.denial}
        fallback={
          <Show
            when={framePlays(props.session.phase)}
            fallback={
              <SessionSetup session={session} pages={sessions[props.mode]} />
            }
          >
            <SessionPlay
              session={session}
              pages={sessions[props.mode]}
              confirming={confirm.asked() !== null}
            />
          </Show>
        }
      >
        {(denial) => (
          <SessionDenial
            mode={props.mode}
            title={props.session.title}
            denial={denial()}
          />
        )}
      </Show>
      <Show when={owner === undefined}>
        <FrameConfirmDialog
          botTakeback={props.mode === 'vs-bot'}
          confirm={confirm}
          onChoose={props.session.onChoose}
          beforeGame={props.session.phase === 'configuring'}
          drawnByResigning={props.session.sides.length > 2}
        />
      </Show>
    </>
  );
}
