import { componentDataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import bellImage from '../../assets/fluent-emoji/bell.webp?inline';
import identificationCardImage from '../../assets/fluent-emoji/identification-card.webp?inline';
import magnifyingGlassTiltedLeftImage from '../../assets/fluent-emoji/magnifying-glass-tilted-left.webp?inline';
import robotImage from '../../assets/fluent-emoji/robot.webp?inline';
import videoGameImage from '../../assets/fluent-emoji/video-game.webp?inline';
import { type IconProps, iconEdge } from '../create-icon/index';

function NavArt(
  props: Pick<IconProps, 'size' | 'dataSet'> & { readonly src: string }
): JSX.Element {
  return (
    <img
      {...componentDataAttrs('Illustration', props.dataSet)}
      src={props.src}
      decoding="sync"
      data-icon-family="artwork"
      alt=""
      aria-hidden="true"
      width={iconEdge(props.size ?? 'xl')}
      height={iconEdge(props.size ?? 'xl')}
      class="shrink-0"
    />
  );
}

export function AutomationArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={robotImage} />;
}

export function GamesArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={videoGameImage} />;
}

export function NotificationsArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={bellImage} />;
}

export function ProfileArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={identificationCardImage} />;
}

export function SearchArt(
  props: Pick<IconProps, 'size' | 'dataSet'>
): JSX.Element {
  return <NavArt {...props} src={magnifyingGlassTiltedLeftImage} />;
}
