import { IconButton } from '@platform/ui-client/icon-button';
import { PlayIcon, PlusIcon } from '@platform/ui-client/icons';
import { StackHorizontal } from '@platform/ui-client/stack';
import { Surface } from '@platform/ui-client/surface';
import { P } from '@platform/ui-client/text';
import { Toolbar } from '@platform/ui-client/toolbar';
import type { JSX } from '@solidjs/web';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import { ExampleSection } from '../../storybook/fixtures/example-section';

function Actions(): JSX.Element {
  return (
    <>
      <IconButton label="Run all" size="xs">
        <PlayIcon size="sm" />
      </IconButton>
      <IconButton label="Add cell" size="xs">
        <PlusIcon size="sm" />
      </IconButton>
    </>
  );
}

export default function ToolbarExample(): JSX.Element {
  return (
    <ExampleRoot>
      <ExampleSection title="Compact, muted, above its pane">
        <Surface border radius="card" overflow="hidden">
          <Toolbar aria-label="Notebook">
            <StackHorizontal grow>
              <P variant="caption" lines={1}>
                {'SQL notebook · sqlite'}
              </P>
            </StackHorizontal>
            <Actions />
          </Toolbar>
          <Surface padding="lg">
            <P variant="caption">{'Pane content'}</P>
          </Surface>
        </Surface>
      </ExampleSection>
      <ExampleSection title="Regular, panel, hairline on top">
        <Surface border radius="card" overflow="hidden">
          <Surface padding="lg">
            <P variant="caption">{'Pane content'}</P>
          </Surface>
          <Toolbar edge="top" kind="panel" density="regular" justify="end">
            <Actions />
          </Toolbar>
        </Surface>
      </ExampleSection>
    </ExampleRoot>
  );
}
