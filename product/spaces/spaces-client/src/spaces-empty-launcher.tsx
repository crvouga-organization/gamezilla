import {
  SpaceLauncher,
  type SpaceLauncherMode,
} from '@product/space-ui-client/space-launcher';
import type { SpaceViewerCan } from '@product/space-ui-client/space-types';
import type {
  SpaceModeDefinition,
  SpaceModeOutline,
} from '@product/spaces-shared/space-mode';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import {
  useSpaceModeCatalog,
  useSpaceModeOutlineCatalog,
} from './space-modes-context';
import { preloadSpaceEntry } from './space-screen-module';

const CAN_START_ANY_MODE: SpaceViewerCan = {
  chooseGame: true,
  setUpGame: true,
  managePeople: true,
};

function outlineModes(
  modes: readonly SpaceModeOutline[]
): readonly SpaceLauncherMode[] {
  return modes.map((mode) => ({
    key: mode.id,
    group: mode.group,
    subject: mode.subject,
    title: mode.label(),
    caption: mode.caption?.(),
    disabled: false,
    testId: Handles.spaceMode(mode.id),
  }));
}

function liveModes(
  modes: readonly SpaceModeDefinition[],
  games: ReturnType<typeof useGamesRegistry>
): readonly SpaceLauncherMode[] {
  return modes.map((mode) => {
    const Status = mode.Status;
    return {
      key: mode.id,
      group: mode.group,
      subject: mode.subject,
      title: mode.label(),
      caption: mode.caption?.(),
      status: Status === undefined ? undefined : <Status games={games} />,
      disabled: false,
      testId: Handles.spaceMode(mode.id),
    };
  });
}

export type SpacesEmptyLauncherProps = {
  readonly onStartWithMode: (modeId: string) => void;
  readonly openingMode?: string | undefined;
  readonly fallback: JSX.Element;
};

/**
 * Mode-first empty state for `/`: renders the exact same mode launcher as an
 * open space so picking any mode creates a new space and jumps straight into
 * that mode in a single click.
 */
export function SpacesEmptyLauncher(
  props: SpacesEmptyLauncherProps
): JSX.Element {
  const games = useGamesRegistry();
  const catalog = useSpaceModeCatalog();
  const outlineCatalog = useSpaceModeOutlineCatalog();
  const modes = createMemo<readonly SpaceLauncherMode[]>(() => {
    if (games.length > 0) {
      const available = catalog().availableModes;
      if (available.length > 0) return liveModes(available, games);
    }
    return outlineModes(outlineCatalog().availableModes);
  });
  const prepare = (modeId: string): void => {
    void preloadSpaceEntry();
    const outlineEntry = outlineCatalog().entry(modeId);
    for (const outline of outlineEntry?.games ?? []) {
      void outline.preloadMenu?.().catch(() => undefined);
    }
  };
  return (
    <Show when={modes().length > 0} fallback={props.fallback}>
      <SpaceLauncher
        controlsPainted
        can={CAN_START_ANY_MODE}
        hostName=""
        modes={modes()}
        onPrepare={prepare}
        onChoose={props.onStartWithMode}
        opening={props.openingMode}
        testIds={{ modes: Handles.spaceModes }}
      />
    </Show>
  );
}
