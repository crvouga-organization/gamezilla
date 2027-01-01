import { createArrival } from '@platform/async-client/live-read';
import { deferredModule } from '@platform/async-shared/deferred';
import { type IconProps, iconEdge } from '@platform/ui-client/create-icon';
import type { JSX } from '@solidjs/web';
import { type Component, dynamicComponent } from 'solid-js';

type IllustrationProps = Pick<IconProps, 'size' | 'dataSet'>;
type IllustrationComponent = Component<IllustrationProps>;

/** Keeps a picture's room until its module has loaded. Style rules that size the picture size this too. */
export function ArtPlaceholder(props: IllustrationProps): JSX.Element {
  const edge = (): number => iconEdge(props.size ?? 'xl');
  return (
    <svg
      data-icon-family="artwork"
      aria-hidden="true"
      width={edge()}
      height={edge()}
      class="shrink-0"
    />
  );
}

type IllustrationModule = typeof import('@platform/ui-client/illustration');
type IllustrationName = {
  [K in keyof IllustrationModule]: IllustrationModule[K] extends IllustrationComponent
    ? K
    : never;
}[keyof IllustrationModule];

const ILLUSTRATION_MODULE = deferredModule(
  () => import('@platform/ui-client/illustration')
);

export const art = (name: IllustrationName): IllustrationComponent =>
  function DeferredArt(props: IllustrationProps): JSX.Element {
    const illustrations = createArrival(ILLUSTRATION_MODULE);
    const Mark = dynamicComponent(
      () => illustrations()?.[name] ?? ArtPlaceholder
    );
    return <Mark {...props} />;
  };
