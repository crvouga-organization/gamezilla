import { StackVertical } from '@platform/ui-client/stack';
import { P } from '@platform/ui-client/text';
import type { TextLinkTone } from '@platform/ui-client/text-link';
import { TextLink } from '@platform/ui-client/text-link';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import { ExampleSection } from '../../storybook/fixtures/example-section';

const TONES: readonly TextLinkTone[] = [
  'tint',
  'default',
  'secondary',
  'destructive',
];

export default function TextLinkExample(): JSX.Element {
  return (
    <ExampleRoot>
      <ExampleSection title="Inline, in a sentence">
        <P>
          {'By continuing you accept the '}
          <TextLink href="#terms">{'terms'}</TextLink>
          {'.'}
        </P>
      </ExampleSection>
      <ExampleSection title="Standalone, every tone">
        <StackVertical>
          <For each={TONES}>
            {(tone) => (
              <TextLink href={`#${tone}`} variant="standalone" tone={tone}>
                {`Tone ${tone}`}
              </TextLink>
            )}
          </For>
        </StackVertical>
      </ExampleSection>
      <ExampleSection title="External (new tab, outward arrow)">
        <TextLink href="https://example.com" external variant="standalone">
          {'Read the guide'}
        </TextLink>
      </ExampleSection>
      <ExampleSection title="Download">
        <TextLink
          href={`data:text/plain;charset=utf-8,${encodeURIComponent('Hello')}`}
          download="hello.txt"
          variant="standalone"
        >
          {'Download a file'}
        </TextLink>
      </ExampleSection>
      <ExampleSection title="Download that is still being made">
        <TextLink href={null} download="hello.txt" variant="standalone">
          {'Download a file'}
        </TextLink>
      </ExampleSection>
      <ExampleSection title="Handled in place (onPress)">
        <TextLink href="#intercepted" onPress={() => undefined}>
          {'Handled in place'}
        </TextLink>
      </ExampleSection>
    </ExampleRoot>
  );
}
