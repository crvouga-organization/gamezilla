import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Empty, Loading } from '@platform/ui-semantic-client/semantic-state';
import {
  type GameToStart,
  gameToStart,
  startAlone,
} from '@product/spaces-client/space-home-actions';
import { useSpaceOpenRooms } from '@product/spaces-client/space-open-rooms-store';
import { quickPlayHref } from '@product/spaces-client/space-routes';
import { useOwnSpace } from '@product/spaces-client/use-quick-play';
import type { JSX } from '@solidjs/web';
import { createMemo, onCleanup, Show, untrack } from 'solid-js';
import { GAME_OUTLINES } from './game-outlines';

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
  readonly onGoHome: () => void;
}): JSX.Element {
  return (
    <Page
      purpose="document"
      route="play-link"
      trail={[{ name: <Trans>Play</Trans> }]}
    >
      <Show
        when={props.game}
        fallback={<NoSuchGame onGoHome={props.onGoHome} />}
      >
        {(game) => (
          <Loading scope="page" caption={<Trans>Opening {game()}…</Trans>} />
        )}
      </Show>
    </Page>
  );
}

function useLinkedGame(): () => GameToStart | undefined {
  const params = useLocalSearchParams<{ gameId?: string | undefined }>();
  const { recentActions } = useSpaceOpenRooms();
  return createMemo(() => {
    const id = params().gameId;
    if (id === undefined)
      return gameToStart(GAME_OUTLINES, recentActions.getSnapshot());
    const named = GAME_OUTLINES.find((game) => game.id === id);
    return named && startAlone(named);
  });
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
  const game = useLinkedGame();
  let left = false;
  onCleanup(() => {
    left = true;
  });
  const goHome = (): void => router.replace('/');
  const open = async ({ id, kind }: GameToStart): Promise<void> => {
    const spaceId = await ownSpace();
    if (left) return;
    if (spaceId === null) goHome();
    else router.replace(quickPlayHref(spaceId, id, kind));
  };
  createSteadyEffect(game, (start) => {
    if (start === undefined) return;
    void untrack(() => open(start)).catch(() => {
      if (left) return;
      report({ result: 'failed', message: t`Couldn't start a game` });
      goHome();
    });
  });
  return <PlayLinkScreenView game={game()?.name} onGoHome={goHome} />;
}
