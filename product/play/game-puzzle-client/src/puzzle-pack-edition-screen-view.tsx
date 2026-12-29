import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Alert,
  Alerts,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { ContentKind } from '@product/game-puzzle-shared/content-types';
import { ContentUnavailable } from '@product/puzzle-publication-client/content-unavailable';

import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';

export type ContentEditionSummary = {
  readonly id: string;
  readonly documentId: string;
  readonly kind: ContentKind;
  readonly title: string;
  readonly difficulty: string;
  readonly description: string;
};

export type ContentEditionScreenViewProps = {
  /** Null when the edition has not reached this device. */
  readonly edition: ContentEditionSummary | null;
  /** False once the publication is withdrawn: saved attempts continue. */
  readonly available: boolean;
  /** The person may edit the document's working draft. */
  readonly canEdit: boolean;
  /** Set when the person may not play; replaces the picture and the start. */
  readonly playDenial?: DenialView | undefined;
  /** Continue the saved attempt, or start a new one (puzzles). */
  readonly startAttempt?: JSX.Element;
  /** The puzzle's picture, or the pack's progress and puzzles. */
  readonly body?: JSX.Element;
  readonly onEditWorkingDraft: () => void;
  readonly onReturnToLibrary: () => void;
};

function OwnerRows(props: {
  readonly collection: Pick<
    ContentEditionScreenViewProps,
    'canEdit' | 'onEditWorkingDraft'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.collection.canEdit}>
      <Collection scope="topic" title={<Trans>Yours</Trans>}>
        <Entry
          behavior="open"
          topic="editDraft"
          title={t`Edit working draft`}
          description={t`Published editions stay as they are`}
          run={() => props.collection.onEditWorkingDraft()}
          dataSet={{ testid: 'content-edit-working-draft' }}
        />
      </Collection>
    </Show>
  );
}

function WithdrawnNotice(props: {
  available: boolean;
  inline: boolean;
}): JSX.Element {
  const notice = () => (
    <Show when={!props.available}>
      <Alert
        severity="neutral"
        dataSet={{ testid: 'content-edition-withdrawn' }}
      >
        <Trans>
          Its author withdrew this, so it cannot be started again. What you
          already started stays in your history.
        </Trans>
      </Alert>
    </Show>
  );
  return (
    <Show
      when={props.inline}
      fallback={
        <Alerts scope="session" lifetime="condition">
          {notice()}
        </Alerts>
      }
    >
      {notice()}
    </Show>
  );
}

/**
 * One published puzzle or pack, presentational, as one small screen: what
 * it is (its title, difficulty, description and picture; a pack: its
 * progress, the next puzzle and its puzzles) and editing the working draft
 * for its owner, over the screen's command, which continues or starts an
 * attempt — or withdrawn (said in place, before the start it disables),
 * denied and not-on-this-device states. The start control and the body
 * arrive as slots.
 */
export function ContentEditionScreenView(
  props: ContentEditionScreenViewProps
): JSX.Element {
  const withdrawnInitially = createMemo(() => {
    const id = props.edition?.id;
    return id !== undefined && untrack(() => !props.available);
  });
  return (
    <Show
      when={props.edition}
      fallback={<UnavailableEdition onReturn={props.onReturnToLibrary} />}
    >
      {(edition) => (
        <Activity
          purpose="task"
          route="puzzle-pack-edition"
          title={edition().title}
          description={
            edition().kind === 'puzzle'
              ? edition().difficulty || undefined
              : edition().description || undefined
          }
          recordId={`puzzle-edition:${edition().id}`}
          decision={
            <Show
              when={
                edition().kind === 'puzzle' && props.playDenial === undefined
              }
            >
              {props.startAttempt}
            </Show>
          }
          dataSet={{
            testid: 'content-edition',
            revisionid: edition().id,
            documentid: edition().documentId,
          }}
        >
          <Show when={edition().kind === 'puzzle' && edition().description}>
            {(description) => (
              <Narrative purpose="body">{description()}</Narrative>
            )}
          </Show>
          <WithdrawnNotice
            available={props.available}
            inline={withdrawnInitially()}
          />
          <Show when={props.playDenial} fallback={props.body}>
            {(denial) => <Restriction denial={denial()} />}
          </Show>
          <OwnerRows collection={props} />
        </Activity>
      )}
    </Show>
  );
}

function UnavailableEdition(props: { onReturn: () => void }): JSX.Element {
  const { t } = useLingui();
  return (
    <ContentUnavailable
      cause="missing"
      title={t`This has not reached this device`}
      onReturnToLibrary={props.onReturn}
    />
  );
}
