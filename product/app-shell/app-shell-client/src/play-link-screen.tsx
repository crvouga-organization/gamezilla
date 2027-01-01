import { createTimedValue, useClock } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import {
  useLocalSearchParams,
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Empty, Loading } from '@platform/ui-semantic-client/semantic-state';
import { PLAY_PATH } from '@product/quick-play-client/quick-play-kind';
import {
  gameToStart,
  startAlone,
} from '@product/spaces-client/space-home-actions';
import { useSpaceOpenRooms } from '@product/spaces-client/space-open-rooms-store';
import { quickPlayHref } from '@product/spaces-client/space-routes';
import { useOwnSpace } from '@product/spaces-client/use-quick-play';
import type { JSX } from '@solidjs/web';
import { Match, Switch, untrack } from 'solid-js';
import { GAME_OUTLINES } from './game-outlines';

const HISTORY_DEADLINE_MS = 5_000;

function NoSuchGame(props: { readonly onGoHome: () => void }): JSX.Element {
  return (
    <Empty
      scope="page"
      subject="games"
      title={<Trans>This game isn’t here</Trans>}
      body={<Trans>The link names a game you can’t play on your own.</Trans>}
      action={{ label: <Trans>Go to home</Trans>, onClick: props.onGoHome }}
      dataSet={{ testid: 'play-link-unavailable' }}
    />
  );
}

/** What a play link shows while its board opens, or when no such game is played alone. */
export function PlayLinkScreenView(props: {
  readonly game: string | undefined;
  readonly pending?: boolean;
  readonly onGoHome: () => void;
}): JSX.Element {
  return (
    <Page
      purpose="document"
      route="play-link"
      trail={[{ name: <Trans>Play</Trans> }]}
    >
      <Switch fallback={<NoSuchGame onGoHome={props.onGoHome} />}>
        <Match when={props.pending}>
          <Loading scope="page" />
        </Match>
        <Match when={props.game}>
          {(game) => (
            <Loading scope="page" caption={<Trans>Opening {game()}…</Trans>} />
          )}
        </Match>
      </Switch>
    </Page>
  );
}

function useLinkedGame() {
  const pathname = usePathname();
  const params = useLocalSearchParams<{ gameId?: string | undefined }>();
  const { recentActions } = useSpaceOpenRooms();
  const deadline = useClock().now() + HISTORY_DEADLINE_MS;
  return createTimedValue(
    (now) => {
      if (pathname() !== PLAY_PATH) {
        const id = params().gameId;
        const named = GAME_OUTLINES.find((game) => game.id === id);
        return { pending: false, game: named && startAlone(named) };
      }
      if (!recentActions.ready() && now < deadline)
        return { pending: true, game: undefined };
      return {
        pending: false,
        game: gameToStart(GAME_OUTLINES, recentActions.getSnapshot()),
      };
    },
    ({ pending }) => (pending ? deadline : null)
  );
}

/**
 * `/play` and `/play/:gameId`: an address that is a board ready to play, for a
 * shared link or the icon of the installed app. It opens in the person's own
 * space and never replaces a game under way there.
 */
export function PlayLinkScreen(): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  const report = useOutcome();
  const ownSpace = useOwnSpace();
  const link = useLinkedGame();
  let opening: Promise<string | null> | undefined;
  const goHome = (): void => router.replace('/');
  createSteadyEffect(
    () => link().game !== undefined,
    (playable) => {
      if (!playable) return;
      let current = true;
      opening ??= untrack(ownSpace);
      void opening
        .then((spaceId) => {
          if (!current) return;
          const start = untrack(link).game;
          if (start === undefined) return;
          if (spaceId === null) goHome();
          else router.replace(quickPlayHref(spaceId, start.id, start.kind));
        })
        .catch(() => {
          if (!current) return;
          report({ result: 'failed', message: t`Couldn't start a game` });
          goHome();
        });
      return () => {
        current = false;
      };
    }
  );
  return (
    <PlayLinkScreenView
      game={link().game?.name}
      pending={link().pending}
      onGoHome={goHome}
    />
  );
}
