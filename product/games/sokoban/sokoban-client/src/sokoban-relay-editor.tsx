import { assert } from '@platform/assert-shared/singleton';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';
import {
  DepotBuilder,
  RelayReplay,
} from '@product/sokoban-board-client/warehouse';
import {
  type RelaySymbol,
  relayIssue,
  relaySymbols,
} from '@product/sokoban-shared/relay-rules';

import {
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
  Show,
  untrack,
} from 'solid-js';

import { SokobanSizeControls } from './sokoban-size-controls';

export type PublishPuzzle = (
  rows: string[],
  signal: AbortSignal
) => Promise<'committed' | 'refused' | 'unknown'>;

type EditorProps = {
  initial: string[];
  cancel: () => void;
  registerClose?: ((request: () => void) => void) | undefined;
  save: PublishPuzzle;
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
    assert.inRange(
      w,
      1,
      64,
      'sokoban editor width must be within board bounds'
    );
    assert.inRange(
      h,
      1,
      64,
      'sokoban editor height must be within board bounds'
    );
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
    edited: () => rows().join('\n') !== initial.join('\n'),
    undo: () => setHistory((before) => before.slice(0, -1)),
    reset: () => apply(initial),
  };
}

function Feedback(props: { warning: boolean; children: string }) {
  return (
    <Show
      when={props.warning}
      fallback={
        <Narrative purpose="annotation" update="event">
          {props.children}
        </Narrative>
      }
    >
      <Alert severity="warning" dataSet={{ testid: 'relay-editor-issue' }}>
        {props.children}
      </Alert>
    </Show>
  );
}

function EditorActions(props: {
  draft: ReturnType<typeof createDraft>;
  blocked: boolean;
  disabled: boolean;
  check: () => void;
  save: () => void;
  cancel: () => void;
}) {
  const { t } = useLingui();
  return (
    <Section purpose="responses">
      <Action
        purpose="primary"
        label={t`Save and play`}
        disabled={props.disabled || props.blocked}
        run={props.save}
      />
      <Action
        purpose="alternative"
        label={t`Check solution`}
        disabled={props.blocked}
        run={props.check}
      />
      <Action
        purpose="alternative"
        label={t`Undo edit`}
        run={props.draft.undo}
        disabled={!props.draft.canUndo()}
      />
      <Action
        purpose="alternative"
        label={t`Restore original`}
        run={props.draft.reset}
        disabled={!props.draft.edited()}
      />
      <Action purpose="alternative" label={t`Cancel`} run={props.cancel} />
    </Section>
  );
}

function DiscardConfirmation(props: {
  visible: boolean;
  unconfirmed: boolean;
  keep: () => void;
  discard: () => void;
}) {
  return (
    <Confirmation
      consequence="destructive"
      visible={props.visible}
      onCancel={props.keep}
      title={<Trans>Discard your edits?</Trans>}
      message={
        <Show
          when={props.unconfirmed}
          fallback={
            <Trans>Any unsaved changes to this copy will be lost.</Trans>
          }
        >
          <Trans>
            The room hasn’t confirmed your save. Leaving discards local changes
            but won’t cancel the save you sent.
          </Trans>
        </Show>
      }
      confirmLabel={<Trans>Discard edits</Trans>}
      cancelLabel={<Trans>Keep editing</Trans>}
      onConfirm={props.discard}
    />
  );
}

function usePublish(props: EditorProps, draft: ReturnType<typeof createDraft>) {
  const { t } = useLingui();
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  const [state, setState] = createSignal<
    'saving' | 'refused' | 'unknown' | 'changed'
  >();
  const pending = () => state() === 'saving';
  const message = () => {
    switch (state()) {
      case 'saving':
        return t`Saving to the room…`;
      case 'refused':
        return t`The room couldn’t save this puzzle. Your edits are here. Try saving again.`;
      case 'unknown':
        return t`The room hasn’t confirmed this save. Your edits are here.`;
      case 'changed':
        return t`The room saved your earlier version. Save again to include your latest edits.`;
      default:
        return null;
    }
  };
  const save = async () => {
    if (pending() || props.disabled) return;
    const rows = draft.rows();
    setState('saving');
    try {
      const outcome = await props.save(rows, controller.signal);
      if (controller.signal.aborted) return;
      if (outcome !== 'committed') setState(outcome);
      else if (draft.rows() !== rows) setState('changed');
      else props.cancel();
    } catch {
      if (!controller.signal.aborted) setState('unknown');
    }
  };
  return {
    message,
    pending,
    save,
    unconfirmed: () => pending() || state() === 'unknown',
  };
}

export function RelayEditor(props: EditorProps) {
  const [checking, setChecking] = createSignal(false);
  const [leaving, setLeaving] = createSignal(false);
  const draft = createDraft(untrack(() => props.initial));
  const publish = usePublish(props, draft);
  const { issue, resize, feedback } = useValidation(draft);
  const cancel = () => {
    if (checking()) setChecking(false);
    else if (draft.edited()) setLeaving(true);
    else props.cancel();
  };
  onSettled(() => props.registerClose?.(cancel));
  return (
    <Show
      when={!checking()}
      fallback={
        <RelayReplay rows={draft.rows()} close={() => setChecking(false)} />
      }
    >
      <Region purpose="levelEditor">
        <DepotBuilder
          rows={draft.rows()}
          allowed={relaySymbols}
          tool={draft.tool()}
          choose={draft.setTool}
          paint={draft.paint}
        >
          <SokobanSizeControls
            board={{ width: draft.width(), height: draft.height() }}
            disabled={props.disabled}
            onResize={resize}
          />
          <Feedback
            warning={!!issue() || (!!publish.message() && !publish.pending())}
          >
            {issue() ? feedback() : (publish.message() ?? feedback())}
          </Feedback>
          <EditorActions
            draft={draft}
            blocked={!!issue()}
            disabled={props.disabled || publish.pending()}
            check={() => setChecking(true)}
            save={() => void publish.save()}
            cancel={cancel}
          />
        </DepotBuilder>
        <DiscardConfirmation
          visible={leaving()}
          unconfirmed={publish.unconfirmed()}
          keep={() => setLeaving(false)}
          discard={props.cancel}
        />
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
