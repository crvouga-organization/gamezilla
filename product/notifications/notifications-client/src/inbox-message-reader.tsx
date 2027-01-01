import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { Notification } from '@product/notifications-shared/notification';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/** Reading the complete, moderated text does not change the inbox or its filter. */
export function InboxMessageReader(props: {
  readonly visible: boolean;
  readonly close: () => void;
  readonly message: Notification;
  readonly markRead: () => Promise<void>;
}): JSX.Element {
  const markRead = () => {
    props.close();
    void props.markRead();
  };
  return (
    <Surface
      purpose="decision"
      title={<Trans>Full message</Trans>}
      visible={props.visible}
      onClose={props.close}
    >
      <Prompt
        outcome="choose"
        choices={
          <>
            <Action
              purpose="primary"
              label={<Trans>Back to inbox</Trans>}
              run={props.close}
            />
            <Show when={props.message.isUnread}>
              <Action
                purpose="alternative"
                label={<Trans>Mark as read</Trans>}
                run={markRead}
              />
            </Show>
          </>
        }
      >
        <Section purpose="setup">
          <Narrative purpose="record">{props.message.title}</Narrative>
          <Show when={props.message.subtitle}>
            {(text) => (
              <Narrative purpose="metadata">
                <Phrase purpose="name">{text()}</Phrase>
              </Narrative>
            )}
          </Show>
          <Show when={props.message.body}>
            {(text) => (
              <Narrative purpose="body">
                <Phrase purpose="name">{text()}</Phrase>
              </Narrative>
            )}
          </Show>
        </Section>
      </Prompt>
    </Surface>
  );
}
