import type { HarnessPanelRef } from '@platform/harness-console-shared/harness-windows';
import type { HarnessNodeKind } from '@platform/harness-console-shared/node';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

export type HarnessHomeTool = 'nodes' | 'snapshots' | 'commands';

export type HarnessHomeView = {
  readonly id: string;
  readonly title: string;
};

function ViewRow(props: {
  readonly view: HarnessHomeView;
  readonly topic: HarnessNodeKind | 'simulations';
  readonly onShow: (view: string) => void;
}): JSX.Element {
  return (
    <Entry
      behavior="open"
      title={props.view.title}
      topic={props.topic}
      dataSet={{ 'harness-part': 'home-view', 'view-id': props.view.id }}
      run={() => props.onShow(props.view.id)}
    />
  );
}

function SetUpWorldSection(props: {
  readonly onOpen: (tool: HarnessHomeTool) => void;
}): JSX.Element {
  return (
    <Collection scope="topic" title="Set up the world">
      <Entry
        behavior="open"
        title="Add or remove instances"
        description="Clients and servers, down to none of either"
        topic="server"
        dataSet={{ 'harness-part': 'home-tool', tool: 'nodes' }}
        run={() => props.onOpen('nodes')}
      />
      <Entry
        behavior="open"
        title="Snapshots"
        description="Save this world, or go back to a saved one"
        topic="snapshots"
        dataSet={{ 'harness-part': 'home-tool', tool: 'snapshots' }}
        run={() => props.onOpen('snapshots')}
      />
      <Entry
        behavior="open"
        title="Commands"
        description="Crash, restart and partition instances, and the clock"
        topic="commands"
        dataSet={{ 'harness-part': 'home-tool', tool: 'commands' }}
        run={() => props.onOpen('commands')}
      />
    </Collection>
  );
}

export function HarnessHome(props: {
  readonly panels: readonly HarnessPanelRef[];
  readonly emulators: readonly HarnessHomeView[];
  readonly onShow: (view: string) => void;
  readonly onOpen: (tool: HarnessHomeTool) => void;
}): JSX.Element {
  return (
    <Region purpose="workspace">
      <Section purpose="sequence">
        <Heading purpose="page">Instances</Heading>
      </Section>
      <Show when={props.panels.length > 0}>
        <Collection scope="topic" title="Instances added since startup">
          <For each={props.panels}>
            {(panel) => (
              <ViewRow view={panel} topic={panel.kind} onShow={props.onShow} />
            )}
          </For>
        </Collection>
      </Show>
      <Show when={props.emulators.length > 0}>
        <Collection
          scope="topic"
          title="Emulators added since startup"
          note="Each vendor's own dashboard: its state, journal, clock, latency and faults."
        >
          <For each={props.emulators}>
            {(emulator) => (
              <ViewRow
                view={emulator}
                topic="simulations"
                onShow={props.onShow}
              />
            )}
          </For>
        </Collection>
      </Show>
      <SetUpWorldSection onOpen={props.onOpen} />
    </Region>
  );
}
