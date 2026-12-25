import { ChipGroup } from '@platform/ui-client/chip-group';
import type { FloatingMenuPlacement } from '@platform/ui-client/floating-menu-position';
import type {
  PopoverSize,
  PopoverTriggerProps,
} from '@platform/ui-client/popover';
import { Popover } from '@platform/ui-client/popover';
import { Pressable } from '@platform/ui-client/pressable';
import { StackHorizontal } from '@platform/ui-client/stack';
import { P, Text } from '@platform/ui-client/text';
import type { JSX } from '@solidjs/web';
import { createSignal, For } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import { ExampleSection } from '../../storybook/fixtures/example-section';

const PLACEMENTS: readonly FloatingMenuPlacement[] = [
  'bottom-start',
  'bottom-end',
  'top-start',
  'top-end',
];
const SIZES: readonly PopoverSize[] = ['sm', 'md', 'lg'];

function Trigger(props: {
  trigger: PopoverTriggerProps;
  label: string;
}): JSX.Element {
  return (
    <Pressable
      {...props.trigger}
      paddingX="md"
      minHeight="control"
      shape="control"
      justify="center"
    >
      <Text variant="label">{props.label}</Text>
    </Pressable>
  );
}

function FilterBody(): JSX.Element {
  const [sort, setSort] = createSignal('recent');
  return (
    <ChipGroup
      label="Sort games"
      options={[
        { key: 'recent', label: 'Most recent' },
        { key: 'longest', label: 'Longest' },
      ]}
      selected={sort()}
      onSelect={setSort}
    />
  );
}

function Controlled(): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <StackHorizontal gap="md" align="center">
      <Popover
        label="Controlled"
        open={open()}
        onOpenChange={setOpen}
        trigger={(trigger) => <Trigger trigger={trigger} label="Controlled" />}
      >
        <P>{'The caller owns the open state.'}</P>
      </Popover>
      <P variant="caption">{open() ? 'Open' : 'Closed'}</P>
    </StackHorizontal>
  );
}

export default function PopoverExample(): JSX.Element {
  return (
    <ExampleRoot>
      <ExampleSection title="With interactive content">
        <Popover
          label="Filters"
          trigger={(trigger) => <Trigger trigger={trigger} label="Filters" />}
        >
          <FilterBody />
        </Popover>
      </ExampleSection>
      <ExampleSection title="Placements">
        <StackHorizontal gap="sm" wrap>
          <For each={PLACEMENTS}>
            {(placement) => (
              <Popover
                label={placement}
                placement={placement}
                size="sm"
                trigger={(trigger) => (
                  <Trigger trigger={trigger} label={placement} />
                )}
              >
                <P>{`Placed ${placement}.`}</P>
              </Popover>
            )}
          </For>
        </StackHorizontal>
      </ExampleSection>
      <ExampleSection title="Sizes">
        <StackHorizontal gap="sm" wrap>
          <For each={SIZES}>
            {(size) => (
              <Popover
                label={`Size ${size}`}
                size={size}
                trigger={(trigger) => (
                  <Trigger trigger={trigger} label={`Size ${size}`} />
                )}
              >
                <P>
                  {'A short explanation that wraps inside the panel width.'}
                </P>
              </Popover>
            )}
          </For>
        </StackHorizontal>
      </ExampleSection>
      <ExampleSection title="Controlled">
        <Controlled />
      </ExampleSection>
    </ExampleRoot>
  );
}
