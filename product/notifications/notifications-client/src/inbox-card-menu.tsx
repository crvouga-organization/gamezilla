import { useLingui } from '@platform/lingui-solid-client/macro';
import { Options } from '@platform/ui-semantic-client/semantic-collection';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

/**
 * The card's "…" menu at its top trailing corner, holding Archive (set
 * this inbox item aside; it stays in the archived inbox). One small
 * ellipsis in the same place on every card, so the card's own answers
 * (Join, Decline, Open) are the only controls that call for attention.
 * The menu is named "More" for assistive technology; Archive keeps the
 * card's archive test id.
 */
export function InboxCardMenu(props: {
  /** The card's test id; the trigger and Archive are addressed from it. */
  readonly cardTestId: string;
  readonly onArchive: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Options
      scope="entry"
      name={t`More`}
      actions={[
        {
          task: 'archive',
          label: t`Archive`,
          run: () => props.onArchive(),
          dataSet: { testid: Handles.notificationsArchive(props.cardTestId) },
        },
      ]}
      dataSet={{ testid: Handles.notificationsCardMenu(props.cardTestId) }}
    />
  );
}
