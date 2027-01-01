import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useDocumentShortcuts } from '@platform/ui-client/use-document-shortcuts';
import {
  Action,
  type ActionTask,
  Command,
  type Continuation,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';

export type MoveChoice = {
  readonly id: keyof typeof TASKS;
  readonly label: string;
  readonly testId: string;
  readonly onPress: () => void;
  readonly disabled: boolean;
};

const TASKS = {
  submit: 'accept',
  'exchange-confirm': 'accept',
  shuffle: 'shuffle',
  'sort-alpha': 'list',
  'sort-points': 'list',
  'tile-bag': 'coordinates',
  recall: 'cancel',
  'exchange-cancel': 'cancel',
  undo: 'undo',
  redo: 'redo',
  pass: 'skip',
  exchange: 'exchange',
} satisfies Record<string, ActionTask>;

function MoveTool(props: { action: MoveChoice }): JSX.Element {
  return (
    <Command
      intent={QUICK_INTENTS[props.action.id] ?? 'edit-move'}
      label={props.action.label}
      disabled={props.action.disabled}
      dataSet={{ testid: props.action.testId, action: props.action.id }}
      run={() => props.action.onPress()}
    />
  );
}

function CommitMove(props: {
  action: MoveChoice;
  drawToAnswer: boolean;
}): JSX.Element {
  return (
    <Action
      purpose={props.drawToAnswer ? 'alternative' : 'primary'}
      scope="step"
      label={props.action.label}
      disabled={props.action.disabled}
      dataSet={{ testid: props.action.testId, action: props.action.id }}
      run={() => props.action.onPress()}
    />
  );
}

function AlternativeMove(props: {
  action: MoveChoice;
  onDone: () => void;
}): JSX.Element {
  return (
    <Action
      purpose="alternative"
      label={props.action.label}
      task={TASKS[props.action.id]}
      disabled={props.action.disabled}
      dataSet={{ testid: props.action.testId, action: props.action.id }}
      run={() => {
        props.action.onPress();
        props.onDone();
      }}
    />
  );
}

type MoveId = MoveChoice['id'];

const QUICK_INTENTS: Partial<Record<MoveId, 'shuffle-rack' | 'recall-tiles'>> =
  { shuffle: 'shuffle-rack', recall: 'recall-tiles' };
const QUICK_IDS: readonly MoveId[] = ['shuffle', 'recall'];
const TURN_IDS: readonly MoveId[] = ['exchange', 'pass'];

function isPrimary(action: MoveChoice): boolean {
  return action.id === 'submit' || action.id === 'exchange-confirm';
}

function exchanging(actions: readonly MoveChoice[]): boolean {
  return actions.some((action) => action.id === 'exchange-cancel');
}

function leadingIds(actions: readonly MoveChoice[]): readonly MoveId[] {
  return exchanging(actions) ? ['exchange-cancel'] : [];
}

function quickIds(actions: readonly MoveChoice[]): readonly MoveId[] {
  return exchanging(actions) ? [] : QUICK_IDS;
}

function toolIds(actions: readonly MoveChoice[]): readonly MoveId[] {
  const shown = [...leadingIds(actions), ...quickIds(actions), ...TURN_IDS];
  return actions
    .filter((action) => !isPrimary(action))
    .map((action) => action.id)
    .filter((id) => !shown.includes(id));
}

function turnIds(actions: readonly MoveChoice[]): readonly MoveId[] {
  return TURN_IDS.filter((id) => actions.some((action) => action.id === id));
}

function useActionsById(actions: () => readonly MoveChoice[]) {
  return createMemo(
    () => new Map(actions().map((action) => [action.id, action]))
  );
}

function ActionList(props: {
  readonly actions: readonly MoveChoice[];
  readonly ids: readonly MoveId[];
  readonly render: (action: () => MoveChoice) => JSX.Element;
}): JSX.Element {
  const byId = useActionsById(() => props.actions);
  return (
    <For each={props.ids}>
      {(id) => <Show when={byId().get(id)}>{props.render}</Show>}
    </For>
  );
}

function MoreList(props: {
  readonly actions: readonly MoveChoice[];
  readonly onDone: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const alternative = (action: () => MoveChoice) => (
    <AlternativeMove action={action()} onDone={props.onDone} />
  );
  return (
    <Section
      purpose="moreActions"
      name={t`More actions`}
      dataSet={{ 'panel-id': 'more' }}
    >
      <Section purpose="alternativeActions" name={t`Rack and draft tools`}>
        <ActionList
          actions={props.actions}
          ids={toolIds(props.actions)}
          render={alternative}
        />
      </Section>
      <Show when={turnIds(props.actions).length > 0}>
        <Narrative purpose="metadata">{t`Instead of playing a word`}</Narrative>
        <Section
          purpose="alternativeActions"
          name={t`Instead of playing a word`}
        >
          <ActionList
            actions={props.actions}
            ids={turnIds(props.actions)}
            render={alternative}
          />
        </Section>
      </Show>
    </Section>
  );
}

function useMoreDisclosure(more: Continuation) {
  const [open, setOpen] = createSignal(false);
  const close = (): void => {
    setOpen(false);
    more.resume();
  };
  useDocumentShortcuts({
    enabled: open,
    onKeyDown: (event) => {
      if (event.key !== 'Escape') return undefined;
      close();
      return true;
    },
  });
  createSteadyEffect(open, (shown) => {
    if (!shown) return undefined;
    const dismiss = (event: PointerEvent): void => {
      const inside =
        event.target instanceof Element &&
        event.target.closest('[data-panel-id="word-moves"]') !== null;
      if (!inside) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  });
  return { open, close, toggle: () => setOpen((value) => !value) };
}

function MoveRow(props: {
  readonly actions: readonly MoveChoice[];
  readonly drawToAnswer: boolean;
  readonly testId: string;
  readonly open: boolean;
  readonly more: Continuation;
  readonly onMore: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const tool = (action: () => MoveChoice) => <MoveTool action={action()} />;
  const hasExchangeConfirm = () =>
    props.actions.some((action) => action.id === 'exchange-confirm');
  return (
    <Section
      purpose="heading"
      dataSet={{
        'panel-id': hasExchangeConfirm()
          ? 'word-moves-exchange-row'
          : 'word-moves-row',
      }}
    >
      <ActionList
        actions={props.actions}
        ids={leadingIds(props.actions)}
        render={tool}
      />
      <Section purpose="workspace">
        <ActionList
          actions={props.actions}
          ids={props.actions.filter(isPrimary).map(({ id }) => id)}
          render={(action) => (
            <CommitMove action={action()} drawToAnswer={props.drawToAnswer} />
          )}
        />
      </Section>
      <ActionList
        actions={props.actions}
        ids={quickIds(props.actions)}
        render={tool}
      />
      <Command
        intent="more-moves"
        continuation={props.more}
        label={t`More actions`}
        expanded={props.open}
        dataSet={{ testid: `${props.testId}-more` }}
        run={props.onMore}
      />
    </Section>
  );
}

/**
 * The rack's commands: the move, then Shuffle and Recall as quiet tools, then More. More lists the rarer
 * tools and, apart from them, the two ways to end a turn without a word. Choosing one closes the list and
 * returns focus to its button, as does Escape; a press elsewhere closes it too.
 */
export function MoveChoices(props: {
  readonly actions: readonly MoveChoice[];
  readonly testId: string;
  readonly drawToAnswer?: boolean | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const more = useContinuation();
  const disclosure = useMoreDisclosure(more);
  return (
    <Show when={props.actions.length > 0}>
      <Section
        purpose="wordActions"
        name={t`Word actions`}
        dataSet={{ 'panel-id': 'word-moves' }}
      >
        <MoveRow
          actions={props.actions}
          drawToAnswer={props.drawToAnswer === true}
          testId={props.testId}
          open={disclosure.open()}
          more={more}
          onMore={disclosure.toggle}
        />
        <Show when={disclosure.open()}>
          <MoreList actions={props.actions} onDone={disclosure.close} />
        </Show>
      </Section>
    </Show>
  );
}
