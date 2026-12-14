import type { JSX } from '@solidjs/web';
import { BoardMotionProvider } from '../src/board-motion-context';
export function ReviewExample(props: { children: JSX.Element }): JSX.Element {
  return (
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
  );
}
