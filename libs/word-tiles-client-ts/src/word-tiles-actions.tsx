import { t } from '@lingui/core/macro';
import type { MoveChoice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import {
  candidateProposal,
  recallAll,
  redoEdit,
  shuffleRack,
  toggleExchange,
  undoEdit,
} from './word-tiles-candidate';
import type { WordTilesDraft } from './word-tiles-draft';

type RackAction = Pick<MoveChoice, 'id' | 'label'> & {
  enabled: boolean;
  run: () => void;
};
function propose(draft: WordTilesDraft): void {
  const proposal = candidateProposal(draft.candidate());
  if (proposal !== null) draft.props.onAction(proposal);
}

function exchangeActions(draft: WordTilesDraft): readonly RackAction[] {
  const interactive = draft.props.interactive;
  if (draft.candidate().exchange === null)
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
      label: t`Exchange chosen tiles`,
      enabled: interactive && candidateProposal(draft.candidate()) !== null,
      run: () => propose(draft),
    },
    {
      id: 'exchange-cancel',
      label: t`Cancel exchange`,
      enabled: true,
      run: () => draft.update(toggleExchange),
    },
  ];
}

export function wordTilesActions(
  draft: WordTilesDraft,
  random: () => number
): readonly RackAction[] {
  if (!draft.editable()) return [];
  const candidate = draft.candidate();
  const interactive = draft.props.interactive;
  return [
    {
      id: 'submit',
      label: t`Play word`,
      enabled:
        interactive &&
        candidate.exchange === null &&
        (draft.preview()?.playable ?? false) &&
        candidateProposal(candidate) !== null,
      run: () => propose(draft),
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
    {
      id: 'shuffle',
      label: t`Shuffle rack`,
      enabled: true,
      run: () => draft.update((c) => shuffleRack(c, random)),
    },
    {
      id: 'pass',
      label: t`Pass`,
      enabled: interactive,
      run: () => draft.props.onAction('pass'),
    },
    ...exchangeActions(draft),
  ];
}
