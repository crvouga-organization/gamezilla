import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Choice,
  Selection,
} from '@platform/ui-semantic-client/semantic-selection';
import { MARK_LIMIT, validMark } from '@product/chess-study-client/study-notes';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';

type Marks = {
  marks: readonly string[];
  onChange: (marks: readonly string[]) => void;
};

const squares = [...'abcdefgh'].flatMap((file) =>
  [...'12345678'].map((rank) => ({ value: file + rank, label: file + rank }))
);

function colors() {
  return [
    { key: 'G', label: t`Green` },
    { key: 'R', label: t`Red` },
    { key: 'Y', label: t`Yellow` },
    { key: 'B', label: t`Blue` },
  ];
}

function description(mark: string) {
  const color = colors().find((option) => option.key === mark[0])?.label;
  const from = mark.slice(1, 3);
  const to = mark.slice(3);
  return to
    ? t`${color} arrow from ${from} to ${to}`
    : t`${color} highlight on ${from}`;
}

function useMarkDraft(props: Marks) {
  const [kind, setKind] = createSignal<'highlight' | 'arrow'>('highlight');
  const [color, setColor] = createSignal('G');
  const [from, setFrom] = createSignal('');
  const [to, setTo] = createSignal('');
  const arrow = () => kind() === 'arrow';
  const mark = () => color() + from() + (arrow() ? to() : '');
  const existing = () =>
    props.marks.findIndex((saved) => saved.slice(1) === mark().slice(1));
  const recolor = () =>
    existing() >= 0 &&
    props.marks[existing()] !== mark() &&
    validMark(mark()) &&
    (!arrow() || !!to());
  const problem = () => {
    if (props.marks.length >= MARK_LIMIT && !recolor())
      return t`Remove a marking to add another. The limit is ${MARK_LIMIT}.`;
    if (!from() || (arrow() && !to()))
      return arrow()
        ? t`Choose both ends of the arrow.`
        : t`Choose a square to highlight.`;
    if (!validMark(mark())) return t`Choose two different squares.`;
    if (props.marks.includes(mark()))
      return t`This marking is already on the board.`;
    return undefined;
  };
  const add = () => {
    if (problem()) return;
    const next = [...props.marks];
    next[recolor() ? existing() : next.length] = mark();
    props.onChange(next);
  };
  return {
    kind,
    setKind,
    color,
    setColor,
    from,
    setFrom,
    to,
    setTo,
    arrow,
    mark,
    problem,
    recolor,
    add,
  };
}

function MarkFields(props: { draft: ReturnType<typeof useMarkDraft> }) {
  const draft = props.draft;
  return (
    <>
      <Choice<'highlight' | 'arrow'>
        purpose="mode"
        accessibleName={t`Marking type`}
        options={[
          { key: 'highlight', label: t`Highlight` },
          { key: 'arrow', label: t`Arrow` },
        ]}
        value={draft.kind()}
        change={draft.setKind}
      />
      <Choice
        purpose="classification"
        accessibleName={t`Marking color`}
        options={colors()}
        value={draft.color()}
        change={draft.setColor}
      />
      <Section purpose="tools">
        <Section purpose="field">
          <Selection
            purpose="coordinate"
            label={draft.arrow() ? t`From` : t`Square`}
            options={squares}
            value={draft.from()}
            change={draft.setFrom}
          />
        </Section>
        <Show when={draft.arrow()}>
          <Section purpose="field">
            <Selection
              purpose="coordinate"
              label={t`To`}
              options={squares}
              value={draft.to()}
              change={draft.setTo}
            />
          </Section>
        </Show>
      </Section>
    </>
  );
}

function MarkForm(props: Marks) {
  const draft = useMarkDraft(props);
  return (
    <Section purpose="sequence">
      <MarkFields draft={draft} />
      <Narrative purpose="metadata" update="event">
        {draft.problem() ??
          (draft.recolor()
            ? t`Change to ${description(draft.mark())}.`
            : t`Ready to add ${description(draft.mark())}.`)}
      </Narrative>
      <Section purpose="tools">
        <Action
          purpose="alternative"
          scope="item"
          label={
            draft.recolor()
              ? t`Change color`
              : draft.arrow()
                ? t`Add arrow`
                : t`Add highlight`
          }
          disabled={!!draft.problem()}
          run={draft.add}
        />
        <Show when={props.marks.length}>
          <Action
            scope="item"
            purpose="support"
            label={t`Clear markings`}
            run={() => props.onChange([])}
          />
        </Show>
      </Section>
    </Section>
  );
}

export function StudyMarkEditor(props: Marks): JSX.Element {
  const [open, setOpen] = createSignal(false);
  return (
    <Section purpose="sequence">
      <Action
        purpose="alternative"
        label={t`Board markings`}
        expanded={open()}
        run={() => setOpen((value) => !value)}
      />
      <Show when={open()}>
        <Details purpose="help" title={t`Marking shortcuts`}>
          <Narrative purpose="body">
            {t`On the board, right-click to mark a square or drag with the right button to draw an arrow. Repeat to remove it. Hold Shift for red, Alt for blue, or Ctrl for yellow.`}
          </Narrative>
        </Details>
        <MarkForm marks={props.marks} onChange={props.onChange} />
        <For each={props.marks}>
          {(mark) => (
            <Section purpose="pair">
              <Narrative purpose="instruction">{description(mark)}</Narrative>
              <Action
                scope="item"
                purpose="support"
                label={t`Remove`}
                name={t`Remove ${description(mark)}`}
                run={() =>
                  props.onChange(props.marks.filter((m) => m !== mark))
                }
              />
            </Section>
          )}
        </For>
      </Show>
    </Section>
  );
}
