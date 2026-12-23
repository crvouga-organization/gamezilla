import { useContentGame } from '@product/puzzle-draft-client/game-context';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
import { present } from '@platform/assert-shared/present';

import type { JSX } from '@solidjs/web';
import { dynamicComponent } from 'solid-js';

/** A puzzle draft's board: the game's own editor on the working copy. */
export function ContentAuthorStage(props: {
  writer: ReturnType<typeof useContentDraftSave>;
  disabled: boolean;
  /** Opens the draft's kept copies. */
  onChooseCopy: () => void;
}): JSX.Element {
  const game = useContentGame();
  const Editor = dynamicComponent(
    () =>
      present(game.client.authoring, 'the editor of a game with puzzle drafts')
        .Editor
  );
  return (
    <Editor
      definition={props.writer.body().definition}
      disabled={props.disabled}
      onChange={(definition) =>
        props.writer.change({ ...props.writer.body(), definition })
      }
      onChooseCopy={props.onChooseCopy}
    />
  );
}
