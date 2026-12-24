import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { DraftEditDirection } from '@product/puzzle-draft-client/draft-edit-history';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
import type { DraftEditHistoryTools } from '@product/puzzle-draft-client/use-draft-edit-history';

import type { JSX } from '@solidjs/web';

type HistoryProps = {
  writer: ReturnType<typeof useContentDraftSave>;
  history: DraftEditHistoryTools;
  disabled: boolean;
};

function useDraftEditStep(props: HistoryProps, direction: DraftEditDirection) {
  const { t } = useLingui();
  return useOperation({
    operation: async () => {
      await props.writer.save();
      if (props.writer.dirty())
        throw explained(t`Keep the current changes first. Try saving again.`);
      props.writer.adopt(
        await props.history.step(direction, props.writer.draftId())
      );
    },
    labels:
      direction === 'undo'
        ? {
            get idle() {
              return t`Undo`;
            },
            get loading() {
              return t`Undoing…`;
            },
            get error() {
              return t`Couldn't undo the edit`;
            },
          }
        : {
            get idle() {
              return t`Redo`;
            },
            get loading() {
              return t`Redoing…`;
            },
            get error() {
              return t`Couldn't redo the edit`;
            },
          },
    get disabled() {
      return (
        props.disabled ||
        !props.history.choices(props.writer.draftId())[direction]
      );
    },
  });
}

/**
 * Undo and redo of this session's draft edits; each keeps a new draft copy.
 * Small ghost buttons with their icons, side by side in the board's command
 * bar under the stage, on a phone too; one that cannot run is disabled,
 * never removed, so the bar never shifts. A failed step says so in a toast
 * with its retry.
 */
export function ContentDraftHistory(props: HistoryProps): JSX.Element {
  const undo = useDraftEditStep(props, 'undo');
  const redo = useDraftEditStep(props, 'redo');
  return (
    <Section purpose="commands">
      <Action
        scope="item"
        purpose="support"
        operation={undo}
        task="undo"
        dataSet={{ testid: 'content-undo-draft-edit' }}
      />
      <Action
        scope="item"
        purpose="support"
        operation={redo}
        task="redo"
        dataSet={{ testid: 'content-redo-draft-edit' }}
      />
    </Section>
  );
}
