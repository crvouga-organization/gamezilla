import { ART_STYLE } from '@platform/ui-shared/artwork';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { type IconProps, iconEdge } from '../create-icon/index';

export type ArtProps = Pick<IconProps, 'size' | 'dataSet'>;

/** The room an illustration takes, with or without its drawing. */
export function ArtFrame(
  props: ArtProps & {
    readonly name?: string;
    readonly children?: JSX.Element;
  }
): JSX.Element {
  const edge = () => iconEdge(props.size ?? 'xl');
  return (
    <svg
      {...componentDataAttrs('Illustration', props.dataSet)}
      data-icon-family="artwork"
      data-art={props.name}
      aria-hidden="true"
      width={edge()}
      height={edge()}
      viewBox={ART_STYLE.viewBox}
      fill="none"
      stroke={ART_STYLE.stroke}
      stroke-width={ART_STYLE.weight}
      stroke-linecap="round"
      stroke-linejoin="round"
      class="shrink-0"
    >
      {props.children}
    </svg>
  );
}

export function illustration(name: string, draw: () => JSX.Element) {
  return function Illustration(props: ArtProps): JSX.Element {
    return (
      <ArtFrame size={props.size} dataSet={props.dataSet} name={name}>
        {draw()}
      </ArtFrame>
    );
  };
}
