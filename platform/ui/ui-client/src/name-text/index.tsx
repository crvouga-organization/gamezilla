import { componentId } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

export type NameTextProps = {
  /** The name, shown in full. */
  readonly name: string;
};

export type NameRun = { readonly text: string; readonly breakAfter: boolean };

const SEPARATORS = new Set(['_', '.', '-']);

function separatedTexts(name: string): readonly string[] {
  const texts: string[] = [];
  let start = 0;
  for (let i = 0; i < name.length; i++) {
    if (SEPARATORS.has(name[i] ?? '') && !SEPARATORS.has(name[i + 1] ?? '')) {
      texts.push(name.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < name.length) texts.push(name.slice(start));
  return texts.length > 0 ? texts : [name];
}

export function nameBreakRuns(name: string): readonly NameRun[] {
  const runs = separatedTexts(name);
  return runs.map((text, index) => ({
    text,
    breakAfter: index < runs.length - 1,
  }));
}

/**
 * A name that wraps after `_`, `.` or `-` before breaking mid-word, and stays
 * whole where text keeps to one line: a `<wbr>` would break it even there.
 */
export function NameText(props: NameTextProps): JSX.Element {
  const runs = createMemo(() => nameBreakRuns(props.name));
  return (
    <span title={props.name} data-component={componentId('NameText')}>
      <For keyed={false} each={runs()}>
        {(run) => (
          <>
            {run().text}
            <Show when={run().breakAfter}>
              <span class="nameBreak" aria-hidden="true" />
            </Show>
          </>
        )}
      </For>
    </span>
  );
}
