import { ExampleContext } from '@pkgs/ui-semantic-client-ts/testing/examples';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withBannerHost = createJSXDecorator((Story) => (
  <ExampleContext subject="notifications">
    <Story />
  </ExampleContext>
));
