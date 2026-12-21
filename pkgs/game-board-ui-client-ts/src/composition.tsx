import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { EditorWorkbench } from '@pkgs/ui-root-client-ts/editor-workbench';
import { FilePicker } from '@pkgs/ui-root-client-ts/file-picker';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { PuzzleGrid, type PuzzleGridTile } from './puzzle-grid';

export { PuzzleScore } from './puzzle-grid/stars';

type Composition = { board: JSX.Element; instructions?: JSX.Element } & (
  | { operation: 'paint'; palette: JSX.Element }
  | { operation: 'define'; rules: JSX.Element }
);

/** Bind the position being composed to its available editing operations. */
export function ComposePosition(props: Composition): JSX.Element {
  return (
    <EditorWorkbench
      narrowOrder={
        props.operation === 'define' ? 'canvas-first' : 'tools-first'
      }
      canvas={props.board}
      tools={props.operation === 'define' ? props.rules : props.palette}
      notes={props.instructions}
    />
  );
}

/** Request a source file in one of the supported formats and report the selection. */
export function SourceMaterial(props: {
  label: JSX.Element;
  formats: string;
  selected: string | null;
  guidance: JSX.Element;
  select: (file: File | null) => void;
}) {
  const { t } = useLingui();
  return (
    <FilePicker
      label={props.label}
      accept={props.formats}
      chooseLabel={t`Choose file`}
      emptyLabel={t`No file chosen`}
      fileName={props.selected}
      hint={props.selected === null ? props.guidance : undefined}
      onSelect={props.select}
      dataSet={{ testid: 'puzzle-load-file' }}
      fileDataSet={{ testid: 'puzzle-source-chosen' }}
    />
  );
}

/** Offer the available challenges with completion progress and a resumable entry. */
export function Challenges(props: {
  entries: readonly {
    id: string;
    title: string;
    completed: boolean;
    started?: boolean | undefined;
    stars?: 1 | 2 | 3 | undefined;
    progress: string;
  }[];
  resume: string | undefined;
  open: (id: string) => void;
}) {
  const { t } = useLingui();
  const items = createMemo(() =>
    props.entries.map(
      (item, index): PuzzleGridTile => ({
        key: item.id,
        number: index + 1,
        stars: item.stars,
        label: t`${index + 1}. ${item.title}, ${item.progress}`,
        state: item.completed
          ? 'solved'
          : item.id === props.resume
            ? 'current'
            : item.started === true
              ? 'started'
              : 'open',
        capstone:
          props.entries.length >= 2 && index === props.entries.length - 1,
        onPress: () => props.open(item.id),
        dataSet: { testid: `content-pack-puzzle-${item.id}` },
      })
    )
  );
  return (
    <PuzzleGrid
      label={t`Puzzles in this pack`}
      dataSet={{ testid: 'content-pack-puzzles' }}
      tiles={items()}
    />
  );
}
