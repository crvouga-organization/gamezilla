import { ApplicationNavigation } from '@pkgs/ui-root-client-ts/activity-location';
import { AppFrame } from '@pkgs/ui-root-client-ts/app-frame';
import {
  AppFrameChromeProvider,
  useSetAppFrameHeader,
} from '@pkgs/ui-root-client-ts/app-frame-chrome';
import type { JSX } from '@solidjs/web';
import { Section } from './semantic-section';

export function Application(
  props:
    | { readonly scope: 'administration'; readonly children: JSX.Element }
    | {
        readonly scope?: 'product';
        readonly navigation: JSX.Element;
        readonly status: JSX.Element;
        readonly account: JSX.Element;
        readonly notifications: JSX.Element;
        readonly children: JSX.Element;
      }
): JSX.Element {
  if (props.scope === 'administration')
    return (
      <AppFrameChromeProvider screenNavigation={false}>
        <AppFrame>{props.children}</AppFrame>
      </AppFrameChromeProvider>
    );
  return (
    <ApplicationNavigation value="application">
      <AppFrameChromeProvider
        screenNavigation
        globalStatus={props.status}
        notifications={props.notifications}
        globalTrailing={
          <Section purpose="heading">
            {props.status}
            {props.account}
          </Section>
        }
      >
        <AppFrame header={props.navigation}>{props.children}</AppFrame>
      </AppFrameChromeProvider>
    </ApplicationNavigation>
  );
}

export function useActivityNavigation(): void {
  useSetAppFrameHeader(false);
}
