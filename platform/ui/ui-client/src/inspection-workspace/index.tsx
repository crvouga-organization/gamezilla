import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { Tabs } from '../tabs/index';
import { useLayoutMode } from '../use-layout-mode';

type InspectionTool = {
  readonly key: string;
  readonly label: string;
  readonly content: JSX.Element;
};

export type InspectionWorkspaceProps = {
  readonly primary: JSX.Element;
  readonly primaryLabel: string;
  readonly tools: readonly InspectionTool[];
  readonly toolsLabel: string;
  readonly selected: string;
  readonly onSelect: (key: string) => void;
  readonly dataSet?: ComponentDataSet;
};

type InspectionSidebarProps = Pick<
  InspectionWorkspaceProps,
  'primary' | 'primaryLabel' | 'tools' | 'toolsLabel' | 'selected' | 'onSelect'
> & { readonly wide: boolean };

function InspectionSidebar(props: InspectionSidebarProps) {
  const selectedTool = () =>
    props.tools.find((tool) => tool.key === props.selected) ?? props.tools[0];
  const primaryVisible = () =>
    props.wide || !props.tools.some((tool) => tool.key === props.selected);
  const activeTab = () => {
    if (props.wide) return selectedTool()?.key ?? '';
    return primaryVisible() ? 'primary' : props.selected;
  };
  const tabs = () => [
    ...(!props.wide ? [{ value: 'primary', label: props.primaryLabel }] : []),
    ...props.tools.map((tool) => ({ value: tool.key, label: tool.label })),
  ];
  return (
    <div
      class={[
        'box min-h-0 min-w-0',
        { 'w-80 shrink-0': props.wide, 'flex-1': !props.wide },
      ]}
    >
      <Tabs
        aria-label={props.toolsLabel}
        items={tabs()}
        value={activeTab()}
        onValueChange={props.onSelect}
        fill
      >
        {(key) => (
          <Show
            when={props.tools.find((each) => each.key === key)}
            fallback={
              <InspectionPane
                label={props.primaryLabel}
                content={props.primary}
              />
            }
          >
            {(tool) => (
              <InspectionPane
                label={tool().label}
                content={tool().content}
                scroll
              />
            )}
          </Show>
        )}
      </Tabs>
    </div>
  );
}

/** A primary surface with inspection tools; compact screens select one pane at a time from the one tab row. */
export function InspectionWorkspace(props: InspectionWorkspaceProps) {
  const mode = useLayoutMode();
  const tools = createMemo(() => props.tools);
  const wide = () => mode() === 'wide';
  return (
    <div
      class={['box flex-1 min-h-0 min-w-0 gap-4', { 'flex-row': wide() }]}
      {...dataAttrs({ component: 'InspectionWorkspace', ...props.dataSet })}
    >
      <Show when={tools().length > 0}>
        <InspectionSidebar
          wide={wide()}
          primary={props.primary}
          primaryLabel={props.primaryLabel}
          tools={tools()}
          toolsLabel={props.toolsLabel}
          selected={props.selected}
          onSelect={props.onSelect}
        />
      </Show>
      <Show when={wide() || tools().length === 0}>
        <InspectionPane label={props.primaryLabel} content={props.primary} />
      </Show>
    </div>
  );
}

function InspectionPane(props: {
  label: string;
  content: JSX.Element;
  scroll?: boolean;
}) {
  return (
    <section
      aria-label={props.label}
      class={[
        'box flex-1 min-h-0 min-w-0',
        {
          'overflow-auto': props.scroll === true,
          'overflow-hidden': props.scroll !== true,
        },
      ]}
    >
      {props.content}
    </section>
  );
}
