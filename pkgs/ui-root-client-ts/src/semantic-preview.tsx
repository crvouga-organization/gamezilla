import {
  mountSystemHarness,
  type SystemHarness,
  type SystemSurface,
} from '@crvouga/mockingbird-ui/system';

import { type JSX, render } from '@solidjs/web';
import { createSignal, getOwner, onCleanup, untrack } from 'solid-js';
import { PreviewSurfacePicker } from './private-preview-picker';

export type PreviewShellProps = {
  readonly initial: string;
  readonly apps: readonly {
    readonly id: string;
    readonly label: string;
    readonly content: (preview: { readonly active: boolean }) => JSX.Element;
  }[];
};

export function PreviewShell(props: PreviewShellProps) {
  const owner = getOwner();
  const [active, setActive] = createSignal(props.initial);
  let shell: SystemHarness | undefined;
  let observer: MutationObserver | undefined;
  const surfaces: SystemSurface[] = untrack(() => props.apps).map((app) => ({
    id: app.id,
    label: app.label,
    mount(host) {
      const Content = app.content;
      host.classList.add('flex', 'flex-col');
      return render(
        () => <Content active={active() === app.id} />,
        host,
        undefined,
        { owner }
      );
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
