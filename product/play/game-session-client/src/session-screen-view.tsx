import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  Activity,
  useSpaceSessionStatus,
} from '@platform/ui-semantic-client/semantic-session';
import {
  type DenialView,
  Loading,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { useResultReveal } from '@product/game-ui-client/game-activity';
import { KeepBoardInView } from '@product/game-ui-client/game-result/completion';
import type { JSX } from '@solidjs/web';
import {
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
import type { FramePhase } from './game-frame-view-types';
import type {
  FramePlaceProps,
  FramePlayProps,
  GameSessionScreenViewProps,
} from './game-session-screen-view';
import { PlayBotsStagePlace } from './play-bots-stage-view';
import { PlayFriendStagePlace } from './play-friend-stage-view';
import { SessionSetup } from './session-setup';
import { useSetupReturn } from './setup-return';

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
      decision={null}
    >
      <Restriction denial={props.denial} />
    </Activity>
  );
}

function SessionOpening(props: { readonly title: JSX.Element }): JSX.Element {
  return (
    <Activity
      purpose="task"
      route="play-bots-opening"
      title={props.title}
      decision={null}
      dataSet={{ testid: 'game-session-opening' }}
    >
      <Loading scope="page" />
    </Activity>
  );
}

type SessionPages = {
  readonly mode: FramePlaceProps['mode'];
  readonly Stage: (props: { session: FramePlayProps }) => JSX.Element;
};
export function framePlays(phase: FramePhase): boolean {
  return phase === 'active' || phase === 'completed' || phase === 'cancelled';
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
    <KeepBoardInView>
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
    </KeepBoardInView>
  );
}

const sessions = {
  'vs-human': {
    mode: 'vs-human',
    Stage: PlayFriendStagePlace,
  },
  'vs-bot': {
    mode: 'vs-bot',
    Stage: PlayBotsStagePlace,
  },
} satisfies Record<FramePlaceProps['mode'], SessionPages>;

function SessionPlace(props: {
  readonly session: FramePlaceProps;
  readonly pages: SessionPages;
  readonly confirming: boolean;
}): JSX.Element {
  return (
    <Switch fallback={<SessionSetup session={props.session} />}>
      <Match when={props.session.phase === 'opening'}>
        <SessionOpening title={props.session.title} />
      </Match>
      <Match when={framePlays(props.session.phase)}>
        <SessionPlay
          session={props.session}
          pages={props.pages}
          confirming={props.confirming}
        />
      </Match>
    </Switch>
  );
}

type ScreenProps = {
  session: GameSessionScreenViewProps;
  mode: FramePlaceProps['mode'];
};

function useSessionPlace(props: ScreenProps) {
  const owner = untrack(() => props.session.confirm);
  const confirm = owner ?? createFrameConfirm();
  const exit = owner
    ? null
    : useSetupReturn({
        phase: () => props.session.phase,
        id: () => props.session.gameKey,
        snapshot: () => props.session.setup,
        choose: (input) => props.session.onChoose(input),
        menu: () => props.session.onBack(),
      });
  const device = useSpaceSessionStatus();
  createSteadyEffect(
    () => device?.readOnly,
    (locked) => {
      if (locked) confirm.close();
    }
  );
  const session = merge(withStableTable(props.session), {
    get mode() {
      return props.mode;
    },
    get phase(): FramePhase {
      return exit?.held() ? 'configuring' : props.session.phase;
    },
    get setup() {
      return exit?.held()?.value ?? props.session.setup;
    },
    onConfirm: confirm.ask,
  });
  return { session, confirm, exit };
}

/** Setup or Play, from the game's phase alone, with shared denial and confirmation controls. */
export function SessionScreenView(props: ScreenProps): JSX.Element {
  const { session, confirm, exit } = useSessionPlace(props);
  return (
    <>
      <Show
        when={props.session.denial}
        fallback={
          <SessionPlace
            session={session}
            pages={sessions[props.mode]}
            confirming={confirm.asked() !== null}
          />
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
      <Show when={exit}>
        <FrameConfirmDialog
          botTakeback={props.mode === 'vs-bot'}
          confirm={confirm}
          onChoose={props.session.onChoose}
          drawnByResigning={props.session.sides.length > 2}
        />
      </Show>
    </>
  );
}

/** Choose a game and bot opponent, then play the resulting session. */
export function PlayBotsScreenView(
  props: GameSessionScreenViewProps
): JSX.Element {
  return <SessionScreenView session={props} mode="vs-bot" />;
}

/** Choose a game to play with another person, then play the resulting session. */
export function PlayFriendScreenView(
  props: GameSessionScreenViewProps
): JSX.Element {
  return <SessionScreenView session={props} mode="vs-human" />;
}
