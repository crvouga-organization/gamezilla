import { ART_STYLE } from '@platform/ui-shared/artwork';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { type IconProps, iconEdge } from '../create-icon/index';

type ArtProps = Pick<IconProps, 'size' | 'dataSet'>;

export function illustration(name: string, draw: () => JSX.Element) {
  return function Illustration(props: ArtProps): JSX.Element {
    const edge = () => iconEdge(props.size ?? 'xl');
    return (
      <svg
        {...componentDataAttrs('Illustration', props.dataSet)}
        data-icon-family="artwork"
        data-art={name}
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
        {draw()}
      </svg>
    );
  };
}
