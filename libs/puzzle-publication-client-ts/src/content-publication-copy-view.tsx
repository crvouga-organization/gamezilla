import type { DenialView } from '@libs/permissions-client-ts/denial-surface-view';
import { DenialSurfaceView } from '@libs/permissions-client-ts/denial-surface-view';
import { t as message } from '@lingui/core/macro';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-root-client-ts/semantic-content';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';

import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';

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
            <StackHorizontal gap="xs" align="center">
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
            </StackHorizontal>
          }
        >
          <Action
            scope="workflow"
            label={t`View published edition`}
            run={() => props.onView()}
            dataSet={{ testid: 'content-view-publication' }}
          />
        </Show>
      }
    >
      {(denial) => <DenialSurfaceView denial={denial()} variant="compact" />}
    </Show>
  );
}
