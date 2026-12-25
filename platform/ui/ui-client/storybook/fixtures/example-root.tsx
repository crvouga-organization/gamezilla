import { spaced } from '@platform/ui-client/layout-classes';
import { spacingClass } from '@platform/ui-client/space-classes';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { SpaceToken } from '@platform/ui-shared/token-names';
import type { JSX } from '@solidjs/web';
import styles from './example-root.module.css';

type ExampleRootMinHeight = 'sm' | 'md' | 'lg' | 'xl';

export type ExampleRootProps = {
  children: JSX.Element;
  gap?: SpaceToken | undefined;
  grow?: boolean | undefined;
  minHeight?: ExampleRootMinHeight | undefined;
  bounded?: boolean | undefined;
  dataSet?: ComponentDataSet | undefined;
};

const MIN_HEIGHT = {
  sm: styles['small'],
  md: styles['medium'],
  lg: styles['large'],
  xl: styles['extraLarge'],
};

export function ExampleRoot(props: ExampleRootProps): JSX.Element {
  return (
    <div
      class={spaced([
        'box',
        spacingClass({ gap: props.gap ?? 'lg' }),
        props.bounded === true ? undefined : styles['inset'],
        props.grow === true ? 'flex-1' : undefined,
        props.minHeight === undefined ? undefined : MIN_HEIGHT[props.minHeight],
        props.bounded === true ? styles['bounded'] : undefined,
      ])}
      {...dataAttrs({ component: 'ExampleRoot', ...props.dataSet })}
    >
      {props.children}
    </div>
  );
}
