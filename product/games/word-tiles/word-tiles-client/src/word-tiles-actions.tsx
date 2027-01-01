import { t } from '@lingui/core/macro';
import type { MoveChoice } from '@product/game-board-ui-client/letters';
import {
  type GameCuePort,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import {
  candidateProposal,
  recallAll,
  redoEdit,
  shuffleRack,
  sortRackAlpha,
  sortRackPoints,
  toggleExchange,
  undoEdit,
} from './word-tiles-candidate';
import { tilesText } from './word-tiles-counts';
import type { WordTilesDraft } from './word-tiles-draft';

type RackAction = Pick<MoveChoice, 'id' | 'label'> & {
  enabled: boolean;
  run: () => void;
};
function propose(draft: WordTilesDraft, cues: GameCuePort): void {
  const candidate = draft.candidate();
  const proposal = candidateProposal(candidate);
  if (proposal === null) return;
  if (candidate.exchange === null && candidate.placed.length === 7)
    cues.play('combo');
  draft.submit(proposal);
}

function exchangeActions(
  draft: WordTilesDraft,
  cues: GameCuePort
): readonly RackAction[] {
  const interactive = draft.props.interactive && !draft.submitting();
  const chosen = draft.candidate().exchange;
  if (chosen === null)
    return [
      {
        id: 'exchange',
        label: t`Exchange tiles`,
        enabled: interactive && (draft.position()?.bag ?? 0) >= 7,
        run: () => draft.update(toggleExchange),
      },
    ];
  return [
    {
      id: 'exchange-confirm',
      label:
        chosen.length === 0
          ? t`Exchange tiles`
          : t`Exchange ${tilesText(chosen.length)}`,
      enabled: interactive && candidateProposal(draft.candidate()) !== null,
      run: () => propose(draft, cues),
    },
    {
      id: 'exchange-cancel',
      label: t`Cancel exchange`,
      enabled: true,
      run: () => draft.update(toggleExchange),
    },
  ];
}

function rackOrderActions(
  draft: WordTilesDraft,
  random: () => number,
  onOpenTileBag?: () => void
): readonly RackAction[] {
  const canSort = draft.candidate().order.length > 1;
  return [
    {
      id: 'shuffle',
      label: t`Shuffle rack`,
      enabled: true,
      run: () => draft.update((c) => shuffleRack(c, random)),
    },
    {
      id: 'sort-alpha',
      label: t`Sort A–Z`,
      enabled: canSort,
      run: () => draft.update(sortRackAlpha),
    },
    {
      id: 'sort-points',
      label: t`Sort by points`,
      enabled: canSort,
      run: () => draft.update(sortRackPoints),
    },
    ...(onOpenTileBag
      ? [
          {
            id: 'tile-bag' as const,
            label: t`Tile bag`,
            enabled: true,
            run: onOpenTileBag,
          },
        ]
      : []),
  ];
}

export function wordTilesActions(
  draft: WordTilesDraft,
  random: () => number,
  options?: { readonly onOpenTileBag?: () => void }
): readonly RackAction[] {
  const cues = useGameCuePort();
  if (!draft.editable()) return [];
  const candidate = draft.candidate();
  const interactive = draft.props.interactive && !draft.submitting();
  return [
    {
      id: 'submit',
      label: t`Play word`,
      enabled:
        interactive &&
        candidate.exchange === null &&
        (draft.preview()?.playable ?? false) &&
        candidateProposal(candidate) !== null,
      run: () => propose(draft, cues),
    },
    {
      id: 'recall',
      label: t`Recall tiles`,
      enabled: candidate.placed.length > 0,
      run: () => draft.update(recallAll),
    },
    {
      id: 'undo',
      label: t`Undo`,
      enabled: candidate.undo.length > 0,
      run: () => draft.update(undoEdit),
    },
    {
      id: 'redo',
      label: t`Redo`,
      enabled: candidate.redo.length > 0,
      run: () => draft.update(redoEdit),
    },
    ...rackOrderActions(draft, random, options?.onOpenTileBag),
    {
      id: 'pass',
      label: t`Pass`,
      enabled: interactive,
      run: () => draft.submit('pass'),
    },
    ...exchangeActions(draft, cues),
  ];
}
