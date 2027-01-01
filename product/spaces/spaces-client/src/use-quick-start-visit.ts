import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type QuickPlayKind,
  quickPlayKind,
} from '@product/quick-play-client/quick-play-kind';
import type { QuickStart } from '@product/quick-play-client/quick-start-context';
import { type Accessor, createMemo, untrack } from 'solid-js';
import { useQuickMatchVisit } from './quick-match-visit';
import {
  SPACE_GAME_PARAM,
  SPACE_PLAY_PARAM,
  spaceDetailHref,
} from './space-routes';
import { useSpaceSessionUi } from './space-session-ui-context';
import type { GameScreen } from './use-game-screen';
import { useSpaceCan } from './use-space-can';

export function useQuickStartVisit(args: {
  readonly gameId: Accessor<string>;
  readonly screenFor: (kind: QuickPlayKind) => string | undefined;
  readonly startsOnceShown: (screen: string) => boolean;
  readonly navigation: Pick<GameScreen, 'screen' | 'show'>;
}): QuickStart {
  const params = useLocalSearchParams<{
    game?: string | undefined;
    play?: string | undefined;
  }>();
  const router = useRouter();
  const session = useSpaceSessionUi();
  const device = useSpaceSessionStatus();
  const visit = useQuickMatchVisit();
  const showsScreen = useSpaceCan(
    () => session.spaceId,
    PERMISSION.spacesShowScreen
  );
  const [answered, setAnswered] = createSteadySignal(params, () => false);
  const [forwarded, setForwarded] = createSteadySignal(params, () => false);
  const asked = createMemo((): QuickPlayKind | null => {
    if (answered() || device?.checking === true || device?.readOnly === true)
      return null;
    if (params()[SPACE_GAME_PARAM] !== args.gameId()) return null;
    return showsScreen() ? quickPlayKind(params()[SPACE_PLAY_PARAM]) : null;
  });
  const settle = (): void => {
    if (untrack(answered) || untrack(asked) === null) return;
    setAnswered(true);
    untrack(() => router.replace(spaceDetailHref(session.spaceId)));
  };
  const requested = () => ({
    kind: asked(),
    match: visit?.target(session.spaceId, args.gameId()),
    lostControl: device?.readOnly === true && !device.checking,
  });
  createSteadyEffect(requested, ({ kind, match, lostControl }) => {
    if (match && lostControl) visit?.drop(match);
    if (kind === null) return;
    if (untrack(forwarded)) {
      if (!match) settle();
      return;
    }
    const screen = untrack(() => args.screenFor(kind));
    if (screen === undefined) {
      settle();
      return;
    }
    if (untrack(args.navigation.screen) !== screen)
      untrack(() => args.navigation.show(screen));
    if (match) {
      setForwarded(true);
      visit?.arrive(match);
    } else if (!args.startsOnceShown(screen)) settle();
  });
  return { wants: (kind) => asked() === kind, settle };
}
