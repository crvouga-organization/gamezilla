import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';

export type OverflowMenuTriggerProps = {
  readonly 'aria-label': string;
  readonly onClick: () => void;
  readonly onPreload?: (() => void) | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
  readonly children: JSX.Element;
};

export function OverflowMenuTrigger(
  props: OverflowMenuTriggerProps
): JSX.Element {
  return (
    <div class="box shrink max-w-full" data-component="OverflowMenuButton">
      <SdkButton
        class="clickable clickableTint rounded-full overflow-hidden"
        {...dataAttrs(props.dataSet)}
        type="button"
        aria-label={props['aria-label']}
        aria-haspopup="menu"
        aria-expanded="false"
        onClick={() => props.onClick()}
        onPointerEnter={() => props.onPreload?.()}
        onFocus={() => props.onPreload?.()}
      >
        {props.children}
      </SdkButton>
    </div>
  );
}
