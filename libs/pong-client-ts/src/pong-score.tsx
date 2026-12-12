import type { PongState } from '@libs/pong-shared-ts/pong-state';
import { Heading, Phrase } from '@pkgs/ui-root-client-ts/semantic-content';

import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';

export function useCourtScore(read: () => PongState['score']) {
  const left = createMemo(() => read().left);
  const right = createMemo(() => read().right);
  const score = {
    get left() {
      return left();
    },
    get right() {
      return right();
    },
  };
  const digits = createMemo(() => ({
    first: String(left()),
    second: String(right()),
  }));
  return { score, digits };
}

export function Scoreline(props: {
  score: PongState['score'];
  testId: string;
}): JSX.Element {
  return (
    <StackHorizontal
      gap="md"
      align="center"
      justify="center"
      paddingY="md"
      aria-hidden
      testId={`${props.testId}-scoreline`}
    >
      <Heading purpose="score">{props.score.left}</Heading>
      <Phrase purpose="item" meaning="inactive">
        –
      </Phrase>
      <Heading purpose="score">{props.score.right}</Heading>
    </StackHorizontal>
  );
}
