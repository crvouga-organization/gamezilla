import { Region } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withAppBehind = createJSXDecorator((Story) => (
  <Region purpose="recovery">
    <Empty
      scope="page"
      title="The app"
      body="Whatever was on screen when the bug report opened stays behind it."
    />
    <Story />
  </Region>
));
