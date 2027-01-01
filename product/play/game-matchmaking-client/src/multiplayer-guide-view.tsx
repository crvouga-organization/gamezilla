import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';

/** What a search does, available from setup. */
export function MultiplayerGuideView(props: {
  children: JSX.Element;
  readonly onOpen?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Details
      purpose="help"
      onHelpOpen={props.onOpen}
      title={t`How it works`}
      toggleTestId="multiplayer-guide"
    >
      <Section purpose="description">
        {props.children}
        <Collection
          scope="topic"
          dataSet={{ testid: 'multiplayer-guide-points' }}
        >
          <Entry
            behavior="read"
            topic="takeBreak"
            title={<Trans>Cancel a search</Trans>}
            description={
              <Trans>You can cancel any time before the game starts.</Trans>
            }
          />
          <Entry
            behavior="read"
            topic="playTogether"
            title={<Trans>Blocked players</Trans>}
            description={
              <Trans>
                You won’t be matched if either of you blocked the other.
              </Trans>
            }
          />
        </Collection>
      </Section>
    </Details>
  );
}
