import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import type { PushState, PushSwitch } from './push-switch';
import { PushSwitchRow } from './push-switch-row';

export function storyPush(start: PushState, failed = false): PushSwitch {
  const [zone, setZone] = createSignal<string | undefined>(undefined);
  const [state, setState] = createSignal(start);
  return {
    quiet: {
      zone,
      change: async (next) => {
        setZone(next ?? undefined);
      },
    },
    state,
    on: () => state() === 'on',
    neverAsked: () => state() === 'off',
    failed: () => failed && state() === 'off',
    change: (on) => {
      setState(on ? 'on' : 'off');
      return Promise.resolve();
    },
    look: () => Promise.resolve(),
  };
}

export default function Example(): JSX.Element {
  const off = storyPush('off');
  const on = storyPush('on');
  const checking = storyPush('checking');
  const failed = storyPush('off', true);
  const blocked = storyPush('blocked');
  const needsInstall = storyPush('needs-install');
  return (
    <Collection scope="sequence">
      <PushSwitchRow push={off} testId="notify-off" />
      <PushSwitchRow push={on} testId="notify-on" />
      <PushSwitchRow push={checking} testId="notify-checking" />
      <PushSwitchRow push={failed} testId="notify-failed" />
      <PushSwitchRow push={blocked} testId="notify-blocked" />
      <PushSwitchRow push={needsInstall} testId="notify-needs-install" />
    </Collection>
  );
}
