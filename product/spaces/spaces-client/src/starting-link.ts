import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import {
  type QuickPlayKind,
  quickPlayKind,
} from '@product/quick-play-client/quick-play-kind';
import { type Accessor, createMemo } from 'solid-js';
import { SPACE_GAME_PARAM, SPACE_PLAY_PARAM } from './space-routes';

type StartingLink = { readonly game: string; readonly kind: QuickPlayKind };

/**
 * The game this visit's link is about to start, or null. A link that this
 * person (`allowed`) or device may not act on starts nothing.
 */
export function useStartingLink(
  allowed: Accessor<boolean>
): Accessor<StartingLink | null> {
  const params = useLocalSearchParams<{
    game?: string | undefined;
    play?: string | undefined;
  }>();
  const device = useSpaceSessionStatus();
  return createMemo(() => {
    const kind = quickPlayKind(params()[SPACE_PLAY_PARAM]);
    const game = params()[SPACE_GAME_PARAM];
    if (kind === null || game === undefined || !allowed()) return null;
    if (device?.readOnly === true && device.checking !== true) return null;
    return { game, kind };
  });
}
