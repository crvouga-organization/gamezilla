import { StackVertical } from '@platform/ui-client/stack';
import { Surface } from '@platform/ui-client/surface';
import { P, Text } from '@platform/ui-client/text';
import type { JSX } from '@solidjs/web';

export function ExampleSection(props: {
  title: string;
  children: JSX.Element;
}): JSX.Element {
  return (
    <StackVertical gap="sm">
      <P variant="caption" tone="secondary">
        {props.title}
      </P>
      {props.children}
    </StackVertical>
  );
}

export function ExampleTile(props: {
  label: string;
  tall?: boolean | undefined;
  grow?: boolean | undefined;
}): JSX.Element {
  return (
    <Surface
      tone="tint-subtle"
      radius="sm"
      paddingX="sm"
      paddingY={props.tall === true ? 'lg' : 'xs'}
      grow={props.grow}
      align="center"
      justify="center"
    >
      <Text variant="caption" tone="tint">
        {props.label}
      </Text>
    </Surface>
  );
}
