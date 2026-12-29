import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { SavedResultsNotice } from '@platform/sync-engine-snapshots-client/query-region';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';

function SavedResultsLine(props: {
  readonly notice: SavedResultsNotice;
}): JSX.Element {
  const { i18n } = useLingui();
  const date = createMemo(() =>
    dateTimeFormat(i18n().locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(props.notice.validatedAt))
  );
  return (
    <Phrase purpose="metadata" testId="profile-saved-results">
      <Switch>
        <Match when={props.notice.kind === 'offline'}>
          <Trans>Showing results saved {date()}.</Trans>
        </Match>
        <Match when={props.notice.kind === 'failed'}>
          <Trans>Couldn’t refresh. Showing results saved {date()}.</Trans>
        </Match>
      </Switch>
    </Phrase>
  );
}

export function SavedResultsCaption(props: {
  readonly notice: SavedResultsNotice | null;
}): JSX.Element {
  return (
    <Show when={props.notice}>
      {(notice) => <SavedResultsLine notice={notice()} />}
    </Show>
  );
}
