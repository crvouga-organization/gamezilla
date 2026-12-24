import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import { ModerationProvider } from './moderation-context';

export const withShippedModeration = createJSXDecorator((Story) => (
  <ModerationProvider rules={shippedModerationRules()}>
    <Story />
  </ModerationProvider>
));
