import type { JSX } from '@solidjs/web';
import { preloadSpaceEntry } from './preload-space-entry';
import { QuickPlayShelfView } from './quick-play-shelf-view';
import { useQuickPlay } from './use-quick-play';

/** The shelf of games on home, wired to the space each press plays in. */
export function QuickPlayShelf(): JSX.Element {
  const quick = useQuickPlay();
  return (
    <QuickPlayShelfView
      opening={quick.opening()}
      onPrepare={preloadSpaceEntry}
      onPlay={quick.play}
    />
  );
}
