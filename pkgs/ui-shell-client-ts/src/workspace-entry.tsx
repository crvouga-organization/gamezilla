import { contentHost } from './private-content-host';
import './browser-entry';
import './private-workspace.css';
import {
  mountSystemHarness,
  type SystemHarness,
  type SystemSurface,
} from '@crvouga/mockingbird-ui/system';
import { DismissibleBannerPortalProvider } from '@pkgs/ui-root-client-ts/dismissible-top-banner';
import { OverlayPortalProvider } from '@pkgs/ui-root-client-ts/overlay-portal';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { ToastProvider } from '@pkgs/ui-root-client-ts/toaster';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, untrack } from 'solid-js';
import { PreviewSurfacePicker } from './private-preview-picker';

export { renderApplication } from './browser-entry';

/** Establish the shared workspace for the active application. */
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

export type PreviewShellProps = {
  readonly initial: string;
  readonly apps: readonly {
    readonly id: string;
    readonly label: string;
    readonly content: (preview: { readonly active: boolean }) => JSX.Element;
  }[];
};

/** Host a preview with its own navigation and environment. */
export function PreviewShell(props: PreviewShellProps) {
  const mountContent = contentHost();
  const [active, setActive] = createSignal(props.initial);
  let shell: SystemHarness | undefined;
  let observer: MutationObserver | undefined;
  const surfaces: SystemSurface[] = untrack(() => props.apps).map((app) => ({
    id: app.id,
    label: app.label,
    mount(host) {
      const Content = app.content;
      host.classList.add('flex', 'flex-col');
      return mountContent(host, () => <Content active={active() === app.id} />);
    },
  }));
  const items = [
    { value: 'system', label: 'System' },
    ...surfaces.map(({ id, label }) => ({ value: id, label })),
  ];
  const mount = (root: HTMLDivElement) => {
    const mounted = mountSystemHarness(root, surfaces, {
      initial: props.initial,
      syncUrl: true,
    });
    shell = mounted;
    setActive(mounted.active());
    observer = new MutationObserver(() => setActive(mounted.active()));
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['hidden'],
      subtree: true,
    });
  };
  onCleanup(() => {
    observer?.disconnect();
    shell?.destroy();
  });
  return (
    <PreviewSurfacePicker
      ref={mount}
      class="flex-1 min-h-0"
      aria-label="Preview surfaces"
      items={items}
      value={active()}
      onValueChange={(id) => {
        if (shell) {
          void shell.show(id);
          setActive(shell.active());
        }
      }}
    />
  );
}
