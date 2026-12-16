import {
  LiveActivityHost,
  LiveSpacePill,
} from '@pkgs/ui-root-client-ts/app-bar';
import type { JSX } from '@solidjs/web';

export function Resume(props: {
  status?: 'live' | 'reconnecting';
  title: string;
  detail: string;
  label: string;
  testId?: string;
  open: () => void;
}): JSX.Element {
  return (
    <LiveActivityHost
      control={(placement) => (
        <LiveSpacePill
          title={props.title}
          detail={props.detail}
          label={props.label}
          testId={props.testId}
          placement={placement}
          status={props.status}
          onOpen={props.open}
        />
      )}
    />
  );
}
