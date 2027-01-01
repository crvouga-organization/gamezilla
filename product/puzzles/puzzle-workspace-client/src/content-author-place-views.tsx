import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { ContentAuthorScreenViewProps } from './content-author-screen-view';
import { ContentDraftMetadata } from './content-draft-metadata';

type View = ContentAuthorScreenViewProps;

function DoneButton(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      scope="step"
      purpose="alternative"
      label={t`Done`}
      run={() => props.view.onOpen({ screen: 'board' })}
      dataSet={{ testid: 'content-step-done' }}
    />
  );
}

/**
 * `details`: the draft's title, description and difficulty. Every change
 * is saved as it is typed (the shell's save line says so); Done returns to
 * the board.
 */
export function ContentAuthorDetailsView(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="draft">
      <Task dataSet={{ testid: 'content-author-details' }}>
        <ContentDraftMetadata
          body={props.view.body}
          disabled={props.view.metadataDisabled}
          onChange={props.view.onChangeBody}
        />
      </Task>
      <Action
        scope="step"
        purpose="alternative"
        label={t`Done`}
        run={() => props.view.onOpen({ screen: 'board' })}
        dataSet={{ testid: 'content-details-done' }}
      />
    </Section>
  );
}

/**
 * `board`: the game's own editor (a pack: its puzzles), the stage itself.
 * The shell heads it with the way back and the details, says where the
 * draft stands right above it, and keeps undo and redo in the bar under it.
 */
export function ContentAuthorBoardView(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="workflow" dataSet={{ testid: 'content-author-stage' }}>
      <Show
        when={props.view.recovery !== 'library'}
        fallback={
          <Section purpose="validation">
            <Alert severity="error">
              <Trans>
                This draft cannot be opened. No other saved copy is available.
              </Trans>
            </Alert>
            <Action
              purpose="primary"
              label={t`Return to puzzles`}
              run={props.view.onReturnToLibrary}
            />
          </Section>
        }
      >
        {props.view.stage}
      </Show>
      <Show
        when={
          props.view.kind === 'puzzle' &&
          props.view.playable === false &&
          props.view.recovery === undefined
        }
      >
        <Phrase
          purpose="annotation"
          meaning="warning"
          testId="content-author-board-unplayable"
        >
          <Trans>Cannot be played yet. Fix the board.</Trans>
        </Phrase>
      </Show>
    </Section>
  );
}

/** `preview`: the draft as a solver sees it; nothing here changes it. */
export function ContentAuthorPreviewView(props: { view: View }): JSX.Element {
  return (
    <Section purpose="article" dataSet={{ testid: 'content-author-preview' }}>
      {props.view.preview}
      <Show
        when={
          !(
            props.view.place.screen === 'preview' &&
            props.view.place.puzzleId !== null
          )
        }
      >
        <DoneButton view={props.view} />
      </Show>
    </Section>
  );
}

/**
 * `publish`: the one next action over the steps to publish (a puzzle's
 * playtest first among them), what the last check found, and viewing or
 * withdrawing what is published.
 */
export function ContentAuthorPublishView(props: { view: View }): JSX.Element {
  return (
    <Section purpose="draft" dataSet={{ testid: 'content-author-publish' }}>
      {props.view.publication}
    </Section>
  );
}

/** `copies`: the draft's kept copies; choosing one continues from it. */
export function ContentAuthorCopiesView(props: { view: View }): JSX.Element {
  return (
    <Section purpose="article" dataSet={{ testid: 'content-author-copies' }}>
      {props.view.keptCopies}
      <DoneButton view={props.view} />
    </Section>
  );
}
