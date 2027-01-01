import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { DecisionSubject } from '@platform/ui-semantic-client/semantic-state';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import type { JSX } from '@solidjs/web';
import { createContext, createMemo, createSignal, Show } from 'solid-js';
import { useInboxCard } from './inbox-card-display';
import { sameItem, stillOffered } from './inbox-choice-failure';
import { rememberInboxItem } from './inbox-return';
import { type TurnClock, useTurnReminder } from './turn-reminder';

type Reading = {
  readonly item: Notification;
  readonly actions: NotificationCardActions;
  readonly clock: () => TurnClock | undefined;
};

export const OpenInboxMessage = createContext<
  ((message: Reading) => void) | null
>(null);

/** A refreshed row can leave the virtual list without ending the reading session. */
export function InboxReaderHost(props: {
  readonly items: readonly Notification[];
  readonly children: JSX.Element;
}): JSX.Element {
  const [reading, setReading] = createSignal<Reading | null>(null);
  const current = createMemo(() => {
    const selected = reading();
    if (!selected) return;
    return props.items.find(
      (item) => sameItem(item, selected.item) && !item.isDismissed
    );
  });
  let restore: (() => void) | undefined;
  const close = () => {
    setReading(null);
    restore?.();
    restore = undefined;
  };
  const open = (message: Reading) => {
    restore = rememberInboxItem(message.item.id);
    setReading(message);
  };
  createSteadyEffect(
    () => reading() !== null && !current(),
    (removed) => {
      if (removed) close();
    }
  );
  return (
    <OpenInboxMessage value={open}>
      {props.children}
      <DecisionSubject subject={reading()}>
        {(selected, visible) => {
          const { shown } = useInboxCard(() => current() ?? selected.item);
          const reminder = useTurnReminder(shown, selected.clock);
          const markRead = async () => {
            if (
              reading() !== selected ||
              !stillOffered(current(), selected.item, 'read')
            )
              return;
            await selected.actions.markRead(selected.item.id);
          };
          return (
            <InboxMessageReader
              visible={visible()}
              close={close}
              message={reminder()?.message ?? shown()}
              markRead={markRead}
            />
          );
        }}
      </DecisionSubject>
    </OpenInboxMessage>
  );
}

function MessageText(props: { readonly message: Notification }) {
  return (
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
  );
}

/** Reading the complete, moderated text does not change the inbox or its filter. */
export function InboxMessageReader(props: {
  readonly visible: boolean;
  readonly close: () => void;
  readonly message: Notification;
  readonly markRead: () => Promise<void>;
}): JSX.Element {
  const back = useContinuation({ reveal: true });
  const canMarkRead = () =>
    props.message.isActive &&
    !props.message.isDismissed &&
    props.message.isUnread;
  createSteadyEffect(
    () => (props.visible ? canMarkRead() : undefined),
    (unread, before) => {
      if (
        before &&
        unread === false &&
        document.activeElement === document.body
      )
        back.resume();
    }
  );
  const markRead = () => {
    if (!props.visible || !canMarkRead()) return;
    void props.markRead();
    props.close();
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
              continuation={back}
              label={<Trans>Back to inbox</Trans>}
              run={props.close}
            />
            <Show when={canMarkRead()}>
              <Action
                purpose="alternative"
                label={<Trans>Mark as read</Trans>}
                run={markRead}
              />
            </Show>
          </>
        }
      >
        <MessageText message={props.message} />
      </Prompt>
    </Surface>
  );
}
