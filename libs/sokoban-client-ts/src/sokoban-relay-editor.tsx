import {
  type RelaySymbol,
  relayIssue,
  relaySymbols,
} from '@libs/sokoban-shared-ts/relay-rules';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { DepotBuilder } from '@pkgs/sokoban-board-client-ts/warehouse';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Region, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import { createMemo, createSignal, Show } from 'solid-js';

import { RelayReplay } from './relay-replay';
import { SokobanSizeControls } from './sokoban-size-controls';

type EditorProps = {
  initial: string[];
  cancel: () => void;
  save: (rows: string[]) => void;
  disabled: boolean;
};

function createDraft(initial: string[]) {
  const [history, setHistory] = createSignal([initial]);
  const [tool, setTool] = createSignal<RelaySymbol>('#');
  const rows = () => history().at(-1) ?? initial;
  const width = () => rows()[0]?.length ?? 0;
  const height = () => rows().length;
  function apply(next: string[]) {
    setHistory((before) => [...before.slice(-63), next]);
  }
  function paint(id: string) {
    const mark = tool();
    const flat = rows().join('').split('');
    if (mark === '1' || mark === '2') {
      const old = flat.indexOf(mark);
      if (old >= 0) flat[old] = ' ';
    }
    flat[Number(id)] = mark;
    apply(
      rows().map((_, i) => flat.slice(i * width(), (i + 1) * width()).join(''))
    );
  }
  function resize(w: number, h: number) {
    apply(
      Array.from({ length: h }, (_, i) =>
        (rows()[i] ?? '').slice(0, w).padEnd(w)
      )
    );
  }
  return {
    tool,
    setTool,
    rows,
    width,
    height,
    paint,
    resize,
    canUndo: () => history().length > 1,
    undo: () => setHistory((before) => before.slice(0, -1)),
    reset: () => apply(initial),
  };
}

export function RelayEditor(props: EditorProps) {
  const { t } = useLingui();
  const [checking, setChecking] = createSignal(false);
  const draft = createDraft(props.initial);
  const { issue, resize, feedback } = useValidation(draft);
  return (
    <Show
      when={!checking()}
      fallback={
        <RelayReplay rows={draft.rows()} close={() => setChecking(false)} />
      }
    >
      <Region purpose="boardEditor">
        <DepotBuilder
          rows={draft.rows()}
          allowed={relaySymbols}
          tool={draft.tool()}
          choose={draft.setTool}
          paint={draft.paint}
        />
        <SokobanSizeControls
          board={{ width: draft.width(), height: draft.height() }}
          disabled={props.disabled}
          onResize={resize}
        />
        <Narrative purpose="body" update="event">
          {feedback()}
        </Narrative>
        <Section purpose="responses">
          <Action
            purpose="alternative"
            label={t`Undo edit`}
            run={draft.undo}
            disabled={!draft.canUndo()}
          />
          <Action
            label={t`Check solution`}
            disabled={!!issue()}
            run={() => setChecking(true)}
          />
          <Action purpose="alternative" label={t`Restore`} run={draft.reset} />
          <Action purpose="alternative" label={t`Cancel`} run={props.cancel} />
          <Action
            label={t`Save and play`}
            disabled={props.disabled || !!issue()}
            run={() => props.save(draft.rows())}
          />
        </Section>
      </Region>
    </Show>
  );
}

function useValidation(draft: ReturnType<typeof createDraft>) {
  const { t } = useLingui();
  const [invalid, setInvalid] = createSignal(false);
  function resize(width: number, height: number) {
    const valid = width >= 3 && width <= 20 && height >= 2 && height <= 20;
    setInvalid(!valid);
    if (valid) draft.resize(width, height);
  }
  const issue = createMemo(() =>
    invalid() ? 'size' : relayIssue(draft.rows())
  );
  const feedback = () =>
    ({
      size: t`Choose a rectangle from 3 × 2 to 20 × 20.`,
      symbol: t`Unknown tile.`,
      workers: t`Place both robots.`,
      cargo: t`Match each crate with one goal. Include at least one crate.`,
      room: t`Pair each room with a center inside a 3 × 3 area surrounded by walls. Start with amber. Only mint can nest inside amber.`,
      portal: t`Place two ends for each portal.`,
      switch: t`Use switches and gates together.`,
      key: t`Place one key per lock.`,
      valid: t`Saving replaces this space’s custom board and starts a shared playtest. Check that it can be solved.`,
    })[issue() ?? 'valid'];
  return { issue, resize, feedback };
}
