import { FreshLandingShell } from '@libs/app-root-client-ts/fresh-landing-shell';
import { QuickPlayShelfView } from '@libs/quick-play-client-ts/quick-play-shelf-view';
import { SpacesScreenView } from '@libs/spaces-client-ts/spaces-screen-view';
import type { JSX } from '@solidjs/web';
import { APP_SUB_CLIENTS } from './app-sub-clients';
import { QuickPlayGames } from './quick-play-games';

const NOOP_START = (): Promise<void> => Promise.resolve();
const NOOP_OPEN = (): void => undefined;

/** Build-time fresh-visit `/` home screen rendered from the real components. */
export function FreshLandingHome(props: {
  readonly viewport?:
    | { readonly width: number; readonly height: number }
    | undefined;
}): JSX.Element {
  return (
    <FreshLandingShell
      subs={APP_SUB_CLIENTS}
      viewport={props.viewport}
      home={() => (
        <SpacesScreenView
          status="ready"
          hostedCount={0}
          spaces={[]}
          play={
            <QuickPlayGames>
              <QuickPlayShelfView onPlay={NOOP_OPEN} />
            </QuickPlayGames>
          }
          filter="active"
          showDiscover
          stoppedCount={0}
          onStartSpace={NOOP_START}
          onOpenSpace={NOOP_OPEN}
        />
      )}
    />
  );
}
