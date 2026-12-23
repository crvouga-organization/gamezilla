import {
  type GameSession,
  gameSessionTerminal,
  type PlayMode,
} from '@product/game-session-shared/game-session-state';
import {
  DefineSpaceTitle,
  useGameChoicesName,
} from '@product/spaces-client/spaces-nav-context';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Alert } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, Show } from 'solid-js';

function OtherGameNotice(props: {
  readonly game: string;
  readonly active: boolean;
  readonly onRead: () => void;
}): JSX.Element {
  const opened = useGameChoicesName();
  return (
    <Alert severity="info" onDismiss={props.onRead}>
      <Narrative
        purpose="citation"
        update="event"
        testId="game-session-other-game"
      >
        <Show
          when={props.active}
          fallback={
            <Trans>
              A game of {props.game} is still being set up in this space.
            </Trans>
          }
        >
          <Trans>
            A game of {props.game} is still under way in this space.
          </Trans>
        </Show>{' '}
        <Show
          when={opened()}
          fallback={
            <Trans>
              It has to be finished or cancelled before another game can start.
            </Trans>
          }
        >
          {(wanted) => (
            <Trans>
              It has to be finished or cancelled before a game of {wanted()} can
              start.
            </Trans>
          )}
        </Show>
      </Narrative>
    </Alert>
  );
}

function ElsewhereNotice(props: {
  readonly mode: PlayMode;
  readonly onRead: () => void;
}): JSX.Element {
  return (
    <Alert severity="info" onDismiss={props.onRead}>
      <Narrative
        purpose="citation"
        update="event"
        testId="game-session-elsewhere"
      >
        <Show
          when={props.mode === 'vs-human'}
          fallback={
            <Trans>
              A bot game is still being set up in this space. It has to be
              finished or cancelled before a table for friends can open.
            </Trans>
          }
        >
          <Trans>
            A table for playing a friend is still being set up in this space. It
            has to be finished or cancelled before a bot game can start.
          </Trans>
        </Show>
      </Narrative>
    </Alert>
  );
}

export function useOtherGame(
  model: {
    readonly current: Accessor<GameSession | null>;
    readonly otherGame: Accessor<boolean>;
    readonly elsewhere: Accessor<GameSession | null>;
  },
  name: Accessor<string | undefined>
) {
  const [read, setRead] = createSignal<string | null>(null);
  const game = () => (model.otherGame() ? name() : undefined);
  const unread = () => {
    const session = model.current();
    return session === null ||
      gameSessionTerminal(session) ||
      session.id === read()
      ? null
      : session;
  };
  const unreadElsewhere = () => {
    const session = model.elsewhere();
    return session === null || session.id === read() ? null : session;
  };
  return {
    title: (): JSX.Element => (
      <Show when={game()} keyed>
        {(shown) => <DefineSpaceTitle title={shown} />}
      </Show>
    ),
    notice: (): JSX.Element => (
      <>
        <Show when={unreadElsewhere()}>
          {(session) => (
            <ElsewhereNotice
              mode={session().mode}
              onRead={() => setRead(session().id)}
            />
          )}
        </Show>
        <Show when={game()} keyed>
          {(shown) => (
            <Show when={unread()}>
              {(session) => (
                <OtherGameNotice
                  game={shown}
                  active={session().status === 'active'}
                  onRead={() => setRead(session().id)}
                />
              )}
            </Show>
          )}
        </Show>
      </>
    ),
  };
}
