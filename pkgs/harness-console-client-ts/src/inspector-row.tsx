import { Divider } from '@pkgs/ui-root-client-ts/divider';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';

export function InspectorRow(props: {
  readonly label: string;
  readonly leading?: JSX.Element;
  readonly trailing?: JSX.Element;
  readonly secondary?: boolean;
}): JSX.Element {
  return (
    <StackVertical>
      <StackHorizontal align="center" gap="sm" paddingY="xs">
        {props.leading}
        <StackHorizontal grow>
          <Narrative
            purpose="command"
            meaning={props.secondary === true ? 'inactive' : undefined}
          >
            {props.label}
          </Narrative>
        </StackHorizontal>
        {props.trailing}
      </StackHorizontal>
      <Divider />
    </StackVertical>
  );
}

export function InspectorSection(props: {
  readonly title: string;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <StackVertical gap="xs">
      <Narrative purpose="detail">{props.title}</Narrative>
      <StackVertical>{props.children}</StackVertical>
    </StackVertical>
  );
}
