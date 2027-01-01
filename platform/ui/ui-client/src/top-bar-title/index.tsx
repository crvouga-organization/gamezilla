import type { JSX } from '@solidjs/web';

export type TopBarTitleProps = {
  label: JSX.Element;
  /**
   * `regular` (default): the `heading` role beside a back control. `large`:
   * the `title` role (26/30), for a root screen with nothing before it, so a
   * tab opens with the same title size as a screen's own `ScreenIntro`.
   */
  size?: 'regular' | 'large' | undefined;
};

/**
 * Screen heading (`h1`). The in-flow `TopBar` grows to fit wrapped titles.
 */
export function TopBarTitle(props: TopBarTitleProps): JSX.Element {
  return (
    <h1
      class={[
        'text min-w-0 max-w-full',
        {
          textHeading: props.size !== 'large',
          textTitle: props.size === 'large',
        },
      ]}
    >
      {props.label}
    </h1>
  );
}
