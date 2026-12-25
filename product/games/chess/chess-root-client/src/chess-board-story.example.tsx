import { ReviewExample } from '@product/chess-board-client/testing/examples';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withChessBoardContext = createJSXDecorator((Story) => (
  <ReviewExample>
    <Story />
  </ReviewExample>
));
