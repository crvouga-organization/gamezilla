import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withBannerHost = createJSXDecorator((Story) => (
  <ExampleContext subject="notifications">
    <Story />
  </ExampleContext>
));
