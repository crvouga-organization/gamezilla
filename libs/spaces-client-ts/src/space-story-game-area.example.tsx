import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';

export function GameAreaExample(props: {
  readonly title: string;
}): JSX.Element {
  return (
    <Empty
      subject="games"
      scope="section"
      title={props.title}
      body="The chosen game's own screen renders here."
    />
  );
}
