import { t } from '@lingui/core/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { ResponseField } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import {
  COMMENT_LIMIT,
  EMPTY_NOTE,
  GLYPHS,
  type MoveNote,
  NAG_LIMIT,
  validComment,
} from './study-notes';
import type { StudyState } from './study-session';

export function moveLabel(
  position: string,
  index: number,
  san: string,
  note?: MoveNote
) {
  const fields = position.trim().split(/\s+/);
  const ply = Number(fields[1] === 'b') + index;
  const number =
    Number(fields[5]) + Math.floor(ply / 2) + (ply % 2 ? '...' : '.');
  const glyphs =
    note?.nags
      .map((nag, i) => {
        const glyph = GLYPHS[nag - 1];
        return glyph ? (i ? ' ' : '') + glyph : ' $' + nag;
      })
      .join('') ?? '';
  const move = number + ' ' + san + glyphs;
  return note?.comment ? t`${move} · Note` : move;
}

function glyphNames() {
  return [
    t`Good move`,
    t`Mistake`,
    t`Brilliant move`,
    t`Blunder`,
    t`Interesting move`,
    t`Dubious move`,
  ];
}

type EditorProps = { state: StudyState; move: string };

function useComment(s: StudyState) {
  const note = () => s.branch()?.notes?.[s.moves().length] ?? EMPTY_NOTE;
  const [draft, setDraft] = createSignal<string>();
  const text = () => draft() ?? note().comment;
  const edit = (comment: string) => {
    setDraft(comment);
    if (validComment(comment))
      s.annotate({ ...note(), comment: comment.trim() });
  };
  return { note, edit, text };
}

export function StudyAnnotation(props: EditorProps): JSX.Element {
  const s = props.state;
  const { note, edit, text } = useComment(s);
  const other = () => note().nags.filter((n) => n < 1 || n > GLYPHS.length);
  const toggle = (nag: number) => {
    const current = note().nags;
    const nags = current.includes(nag)
      ? current.filter((value) => value !== nag)
      : [nag, ...other()];
    s.annotate({ ...note(), nags });
  };
  return (
    <Section purpose="form">
      <ResponseField
        meaning="comment"
        label={t`Comment on ${props.move}`}
        value={text()}
        onEdit={edit}
        limit={COMMENT_LIMIT}
        placeholder={t`What is the idea behind this move?`}
        help={t`Changes save automatically on all lines that share this move.`}
        invalid={!validComment(text())}
        error={
          !validComment(text())
            ? t`Remove curly braces to save this comment.`
            : undefined
        }
      />
      <Section purpose="tools">
        <For each={GLYPHS}>
          {(glyph, i) => (
            <Action
              scope="item"
              purpose="alternative"
              label={glyph}
              name={glyph + ' ' + glyphNames()[i()]}
              disabled={other().length >= NAG_LIMIT}
              selected={note().nags.includes(i() + 1)}
              run={() => toggle(i() + 1)}
            />
          )}
        </For>
        <Show when={note().nags.length}>
          <Action
            scope="item"
            purpose="support"
            label={t`Clear symbols`}
            run={() => s.annotate({ ...note(), nags: [] })}
          />
        </Show>
      </Section>
    </Section>
  );
}
