import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withToolbar = createJSXDecorator((Story) => (
  <Section purpose="inspector">
    <Section purpose="heading">
      <Action
        label="Browse spaces"
        purpose="alternative"
        run={() => undefined}
      />
      <Story />
    </Section>
  </Section>
));

export function StoryHostButton(): JSX.Element {
  return <Action label="Host a space" run={() => undefined} />;
}
