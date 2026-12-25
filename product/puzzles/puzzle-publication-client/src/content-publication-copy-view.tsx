import { t as message } from '@lingui/core/macro';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Loading,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { ContentPublicationCopyState } from './content-publication-copy-state';

export function publicationCopyLabel(
  state: ContentPublicationCopyState
): string {
  if (state.kind === 'reading') return message`Checking publication`;
  if (state.kind === 'pending')
    return state.connection === 'online'
      ? message`Awaiting confirmation`
      : message`Waiting for connection`;
  if (state.kind === 'edition')
    return state.current ? message`Published` : message`Previously published`;
  return message`Publish`;
}

export function PublicationCopyLead(props: {
  state: ContentPublicationCopyState;
  denial: DenialView | undefined;
  onView: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.denial}
      fallback={
        <Show
          when={props.state.kind === 'edition' && props.state.current}
          fallback={
            <Section purpose="attribute">
              <Show
                when={
                  props.state.kind === 'reading' ||
                  (props.state.kind === 'pending' &&
                    props.state.connection === 'online')
                }
              >
                <Loading scope="operation" announcedByParent />
              </Show>
              <Phrase
                purpose="annotation"
                update="event"
                testId="content-publication-status"
              >
                {publicationCopyLabel(props.state)}
              </Phrase>
            </Section>
          }
        >
          <Action
            purpose="primary"
            scope="workflow"
            label={t`View published edition`}
            run={() => props.onView()}
            dataSet={{ testid: 'content-view-publication' }}
          />
        </Show>
      }
    >
      {(denial) => <Restriction denial={denial()} scope="task" />}
    </Show>
  );
}
