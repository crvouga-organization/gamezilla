import { MonogramTile } from '@pkgs/ui-root-client-ts/monogram-tile';
import { OverflowMenuTrigger } from '@pkgs/ui-root-client-ts/overflow-menu-trigger';
import type { JSX } from '@solidjs/web';

export function AccountMenuTrigger(props: {
  readonly label: string;
  readonly testId?: string | undefined;
  readonly onOpen: () => void;
  readonly onPreload?: (() => void) | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <OverflowMenuTrigger
      aria-label={props.label}
      onClick={props.onOpen}
      onPreload={props.onPreload}
      dataSet={
        props.testId === undefined ? undefined : { testid: props.testId }
      }
    >
      {props.children}
    </OverflowMenuTrigger>
  );
}

export function Emblem(
  props:
    | {
        subject: 'space';
        spaceId: string;
        title: string;
        use?: 'presence' | 'directory';
      }
    | { subject: 'game'; gameId: string }
): JSX.Element {
  return (
    <MonogramTile
      seed={props.subject === 'space' ? props.spaceId : props.gameId}
      name={props.subject === 'space' ? props.title : props.gameId}
      size={props.subject === 'space' && props.use === 'presence' ? 'xs' : 'md'}
    />
  );
}
