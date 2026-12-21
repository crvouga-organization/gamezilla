import type { HeadingProps } from '@pkgs/ui-root-client-ts/heading';
import { H1, H2, H3, H4 } from '@pkgs/ui-root-client-ts/heading';
import { useOutlineLevel } from '@pkgs/ui-root-client-ts/outline-heading';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { Outline } from './content-policy';

const levels = { 1: H1, 2: H2, 3: H3, 4: H4 };

/** A heading at the level its surroundings give it, so an outline never skips one. */
export function PlacedHeading(props: {
  readonly plan: Outline;
  readonly testId?: string | undefined;
  readonly children: HeadingProps['children'];
}): JSX.Element {
  const inherited = useOutlineLevel();
  const level = () => (props.plan.outline === 'place' ? 1 : inherited());
  return (
    <Show when={levels[level()]} keyed>
      {(Host) => (
        <Host
          size={props.plan.size}
          lines={props.plan.lines}
          numeral={props.plan.numeral}
          align={props.plan.align}
          tone={props.plan.tone}
          testId={props.testId}
        >
          {props.children}
        </Host>
      )}
    </Show>
  );
}
