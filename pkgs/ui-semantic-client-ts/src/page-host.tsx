import { AppRouterProvider } from '@pkgs/ui-root-client-ts/app-router';
import { OverlayPortalProvider } from '@pkgs/ui-root-client-ts/overlay-portal';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { ToastProvider } from '@pkgs/ui-root-client-ts/toaster';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export function Journey(props: {
  readonly history: 'document' | 'local';
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <AppRouterProvider documentHistory={props.history === 'document'}>
      {props.children}
    </AppRouterProvider>
  );
}

type InteractionHostProps = { readonly children: JSX.Element } & (
  | { readonly scope: 'application' | 'embedded' }
  | { readonly scope: 'recovery' }
  | { readonly scope: 'simulation' }
);

export function InteractionHost(props: InteractionHostProps): JSX.Element {
  return (
    <Show
      when={props.scope !== 'simulation'}
      fallback={
        <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
          <SurfaceStackProvider>
            <ToastProvider>{props.children}</ToastProvider>
          </SurfaceStackProvider>
        </ThemeProvider>
      }
    >
      <Show
        when={props.scope !== 'recovery'}
        fallback={<ToastProvider>{props.children}</ToastProvider>}
      >
        <OverlayPortalProvider containFixedPortals={props.scope === 'embedded'}>
          <SurfaceStackProvider>
            <ToastProvider>{props.children}</ToastProvider>
          </SurfaceStackProvider>
        </OverlayPortalProvider>
      </Show>
    </Show>
  );
}
