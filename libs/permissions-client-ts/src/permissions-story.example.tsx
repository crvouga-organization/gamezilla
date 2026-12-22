import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Heading, Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withToolbar = createJSXDecorator((Story) => (
  <Section purpose="inspector">
    <Task>
      <Section purpose="unit">
        <Heading purpose="topic">Play with friends</Heading>
        <Phrase purpose="description">
          Join an open space or host one and invite your friends.
        </Phrase>
      </Section>
      <Section purpose="heading">
        <Action
          label="Browse spaces"
          purpose="alternative"
          run={() => undefined}
        />
        <Story />
      </Section>
    </Task>
    <Task>
      <Section purpose="unit">
        <Heading purpose="topic">Recent spaces</Heading>
        <Phrase purpose="listing">Friday game night</Phrase>
        <Phrase purpose="description">Chess · 2 players</Phrase>
      </Section>
      <Section purpose="unit">
        <Phrase purpose="listing">Weekend word club</Phrase>
        <Phrase purpose="description">Word Tiles · 4 players</Phrase>
      </Section>
    </Task>
  </Section>
));

export function StoryHostButton(): JSX.Element {
  return (
    <Action purpose="primary" label="Host a space" run={() => undefined} />
  );
}
