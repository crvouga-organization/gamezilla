import type { IconComponent } from '@pkgs/ui-root-client-ts/create-icon';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';

import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';

import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import {
  StateBlock,
  StateBlockIcon,
  type StateBlockTone,
} from '@pkgs/ui-root-client-ts/state-block';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SpaceRecoveryBar } from './space-recovery-bar';

export type SpaceRecoveryStateProps = {
  readonly icon?: IconComponent | undefined;
  readonly tone?: StateBlockTone | undefined;
  readonly title: JSX.Element;
  readonly body?: string | undefined;
  readonly role?: 'alert' | 'status' | undefined;
  readonly testId?: string | undefined;
  readonly children?: JSX.Element | undefined;
};

function OpeningIcon(): JSX.Element {
  return <Loading scope="preview" announcedByParent />;
}

export function SpaceRecoveryState(
  props: SpaceRecoveryStateProps
): JSX.Element {
  return (
    <StateBlock
      anchored
      role={props.role}
      dataSet={{
        component: 'SpaceRecoveryState',
        ...(props.testId === undefined ? {} : { testid: props.testId }),
      }}
    >
      <StateBlockIcon icon={props.icon ?? OpeningIcon} tone={props.tone} />
      <StackVertical width="full">
        <Heading purpose="recovery">{props.title}</Heading>
      </StackVertical>
      <Show when={props.body}>
        <Narrative purpose="overview">{props.body}</Narrative>
      </Show>
      <Show when={props.icon !== undefined}>
        <StackVertical width="full" paddingTop="md">
          <SpaceRecoveryBar>{props.children}</SpaceRecoveryBar>
        </StackVertical>
      </Show>
    </StateBlock>
  );
}
