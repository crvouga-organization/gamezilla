import type { JSX } from '@solidjs/web';
import { DismissibleBannerPortalProvider } from './dismissible-top-banner/index';
import { OverlayPortalProvider } from './overlay-portal/index';
import { StackVertical } from './stack/index';
import { SurfaceStackProvider } from './surface-stack/index';
import { ThemeProvider } from './theme-context/index';
import { ToastProvider } from './toaster/index';
export function Application(props: { children: JSX.Element }): JSX.Element {
  return (
    <ThemeProvider>
      <OverlayPortalProvider>
        <SurfaceStackProvider>
          <ToastProvider>
            <DismissibleBannerPortalProvider>
              <StackVertical grow>{props.children}</StackVertical>
            </DismissibleBannerPortalProvider>
          </ToastProvider>
        </SurfaceStackProvider>
      </OverlayPortalProvider>
    </ThemeProvider>
  );
}
