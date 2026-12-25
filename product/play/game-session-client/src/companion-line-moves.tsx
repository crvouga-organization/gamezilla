import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show, untrack } from 'solid-js';
import type { AnalysisLine } from './companion-analysis';

const MOVES_PER_BATCH = 12;

export function LineMoves(props: {
  line: Pick<AnalysisLine, 'source' | 'position' | 'canPlay' | 'play'>;
}): JSX.Element {
  const [choices, setChoices] = createSignal<readonly string[] | null>(null);
  const [limit, setLimit] = createSignal(MOVES_PER_BATCH);
  const rules = untrack(() => props.line.source.rules);
  const toggle = () => {
    setLimit(MOVES_PER_BATCH);
    setChoices(choices() ? null : rules.legal(props.line.position()));
  };
  const label = (action: string) =>
    rules.play(props.line.position(), action, '', [])?.label ?? action;
  return (
    <Show when={props.line.canPlay()}>
      <Action
        scope="command"
        purpose="alternative"
        label={<Trans>Legal moves</Trans>}
        expanded={choices() !== null}
        run={toggle}
        dataSet={{ testid: 'companion-analysis-legal' }}
      />
      <Show when={choices()}>
        <Section purpose="commands">
          <For each={choices()?.slice(0, limit())}>
            {(action) => (
              <Action
                scope="command"
                purpose="alternative"
                label={label(action)}
                run={() => {
                  props.line.play(action);
                }}
                dataSet={{ testid: 'companion-analysis-choice' }}
              />
            )}
          </For>
          <Show when={(choices()?.length ?? 0) > limit()}>
            <Action
              scope="command"
              purpose="alternative"
              label={<Trans>More moves</Trans>}
              run={() => setLimit((count) => count + MOVES_PER_BATCH)}
            />
          </Show>
        </Section>
      </Show>
    </Show>
  );
}
