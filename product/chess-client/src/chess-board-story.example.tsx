import { ReviewExample } from '@platform/chess-board-client/testing/examples';
import { AudioPlaybackProvider } from '@platform/sounds-client/solid';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withChessBoardContext = createJSXDecorator((Story) => (
  <AudioPlaybackProvider value={createInMemoryAudioPlaybackPort()}>
    <ReviewExample>
      <Story />
    </ReviewExample>
  </AudioPlaybackProvider>
));
