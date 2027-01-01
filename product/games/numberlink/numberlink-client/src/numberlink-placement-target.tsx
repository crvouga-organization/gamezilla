import { useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { cellFromIndex } from '@product/numberlink-shared/numberlink-drawing-grid';
import { formatNotationCell } from '@product/numberlink-shared/numberlink-notation-records';
import type { NumberlinkDefinition } from '@product/numberlink-shared/numberlink-types';
import type { useNumberlinkEditor } from './use-numberlink-editor';

export function NumberlinkPlacementTarget(props: {
  editor: ReturnType<typeof useNumberlinkEditor>;
  board: NumberlinkDefinition;
}) {
  const { t } = useLingui();
  const start = {
    new: () => t`Pick the first tile of the new pair.`,
    portal: () => t`Pick the first portal tile.`,
    wall: () => t`Pick one side of a wall.`,
    hole: () => t`Pick an empty tile to cut out.`,
    gate: () => t`Pick a tile to add or rotate a gate.`,
    bridge: () => t`Pick an empty tile for a bridge.`,
    erase: () => t`Pick a feature or pair to erase.`,
  };
  const prompt = () => {
    const { tools, pair, endpoint } = props.editor;
    const selected = pair();
    const tool = tools.tool();
    const first = tools.pending();
    if (first !== undefined) {
      const at = formatNotationCell(cellFromIndex(props.board.width, first));
      if (tool === 'new') return t`Pick a partner. ${at} or Esc cancels.`;
      if (tool === 'portal') return t`Pick an exit. ${at} or Esc cancels.`;
      return t`Pick a neighbor. ${at} or Esc cancels.`;
    }
    if (tool !== 'pair' && tool !== 'lock') return start[tool]();
    if (!selected) return t`No pairs yet. Choose New pair.`;
    const label = selected.label;
    if (tool === 'lock') return t`Pick a waypoint for pair ${label}.`;
    const at = formatNotationCell(selected.endpoints[endpoint()]);
    return t`Pair ${label} at ${at}. Choose an empty cell.`;
  };
  return (
    <Narrative
      purpose="guidance"
      meaning={props.editor.error() ? 'failure' : undefined}
      update={props.editor.error() ? 'urgent' : 'event'}
      testId="numberlink-placement-target"
    >
      {props.editor.error() ?? prompt()}
    </Narrative>
  );
}
