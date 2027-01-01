import type { RoomPuzzlePack } from '@platform/ui-semantic-client/semantic-session';

export type { RoomPuzzlePack };

import type { GameCues } from '@platform/turn-game-shared/game-cue';
import type { Component } from 'solid-js';
import { useContentGame } from './game-context';

export function usePuzzleLibraryNavigation(): () => void {
  const game = useContentGame();
  return () => game.open({ kind: 'library' });
}

export type PuzzlePackPlayContext = {
  readonly kind: 'pack' | 'playtest' | 'standalone';
  readonly shellOffersWayOn: boolean;
  readonly onOpenPack?: (() => void) | undefined;
};

export type PuzzlePackPlayerProps = {
  readonly definition: string;
  readonly state: string;
  readonly actions?: readonly string[] | undefined;
  readonly disabled: boolean;
  /** True when the viewer is spectating and must never steer or queue moves. */
  readonly readOnly?: boolean | undefined;
  readonly onAction: (action: string) => void;
  readonly onUndo?: (() => void) | undefined;
  readonly pathPreview?:
    | {
        readonly action: string | null;
        readonly show: (action: (() => string) | null) => void;
      }
    | undefined;
  /** Where the attempt is played; read-only, and games may ignore it. */
  readonly context?: PuzzlePackPlayContext | undefined;
};

export type PuzzleEditorProps = {
  readonly definition: string;
  readonly disabled: boolean;
  readonly onChange: (definition: string) => void;
  /**
   * Opens the draft's kept copies, so an editor that cannot read the
   * draft can offer the way to an earlier copy right where it says so.
   */
  readonly onChooseCopy?: (() => void) | undefined;
};

export type PuzzlePreviewProps = { readonly definition: string };

export type PuzzlePacksFrame = {
  readonly explainHint?: (step: {
    readonly definition: string;
    readonly before: string;
    readonly action: string;
    readonly after: string;
  }) => string | null;
  readonly stats: Readonly<Record<string, () => string>>;
  readonly statTotals?: Readonly<Record<string, string>> | undefined;
  readonly figuresPlacement?: 'panel' | 'board' | undefined;
  readonly turnStatus: (definition: string, state: string) => string | null;
  readonly controls?: Component<PuzzlePackPlayerProps>;
};

export type PuzzlePacksClient = {
  readonly useRoomPack?: (identity: () => string) => RoomPuzzlePack;
  readonly cues: GameCues;
  readonly livePathPreview?: true;
  readonly Player: Component<PuzzlePackPlayerProps>;
  readonly Support?: Component<PuzzlePackPlayerProps>;
  readonly frame: PuzzlePacksFrame;
  readonly authoring?: {
    readonly initialDefinition: () => string;
    readonly Editor: Component<PuzzleEditorProps>;
    readonly editable?: ((definition: string) => boolean) | undefined;
    readonly readable?: ((definition: string) => boolean) | undefined;
  };
  readonly Preview?: Component<PuzzlePreviewProps>;
};
