import { ReviewExample } from '@pkgs/chess-board-root-client-ts/testing/examples';
import { AudioPlaybackProvider } from '@pkgs/sounds-client-ts/solid';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withChessBoardContext = createJSXDecorator((Story) => (
  <AudioPlaybackProvider value={createInMemoryAudioPlaybackPort()}>
    <ReviewExample>
      <Story />
    </ReviewExample>
  </AudioPlaybackProvider>
));
