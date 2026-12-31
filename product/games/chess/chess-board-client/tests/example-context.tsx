import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import type { JSX } from '@solidjs/web';
import { BoardMotionProvider } from '../src/board-motion-context';
export function ReviewExample(props: { children: JSX.Element }): JSX.Element {
  return (
    <AudioPlaybackProvider value={createInMemoryAudioPlaybackPort()}>
      <BoardMotionProvider
        value={{
          animate: null,
          prefersReducedMotion: () => true,
          lowEnd: false,
          hidden: () => false,
          paintedTransform: () => '',
        }}
      >
        {props.children}
      </BoardMotionProvider>
    </AudioPlaybackProvider>
  );
}
