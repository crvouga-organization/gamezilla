import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import type { PaletteRow } from '../command-palette-filter';
import { CommandPaletteRow } from '../command-palette-row/index';

import { ScrollView } from '../scroll-view/index';

export function commandPaletteRowId(
  listboxId: string,
  commandId: string
): string {
  return `${listboxId}-${commandId}`;
}

export type CommandPaletteListProps = {
  listboxId: string;
  rows: readonly PaletteRow[];
  /** Selected index within the item rows (headers excluded). */
  selectedIndex: number;
  query: string;
  runningId: string | null;
  getError: (id: string) => string | undefined;
  onSelectIndex: (index: number) => void;
  onActivate: (commandId: string) => void;
};

function scrollRowIntoView(host: HTMLElement | undefined, rowId: string): void {
  if (host === undefined) return;
  const el = host.querySelector<HTMLElement>(`#${CSS.escape(rowId)}`);
  if (el !== null && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ block: 'nearest' });
  }
}

function itemOrdinals(rows: readonly PaletteRow[]): number[] {
  let n = 0;
  return rows.map((row) => (row.kind === 'item' ? n++ : -1));
}

function selectedItemCommandId(
  rows: readonly PaletteRow[],
  selectedIndex: number
): string | undefined {
  const row = rows.filter((r) => r.kind === 'item')[selectedIndex];
  return row?.kind === 'item' ? row.command.id : undefined;
}

function CommandPaletteListEntry(props: {
  list: CommandPaletteListProps;
  row: PaletteRow;
  ordinal: number;
}): JSX.Element {
  return (
    <Show
      when={props.row.kind === 'item' ? props.row : undefined}
      fallback={
        <CommandPaletteSection
          title={props.row.kind === 'header' ? props.row.title : ''}
        />
      }
    >
      {(item) => (
        <CommandPaletteRow
          id={commandPaletteRowId(props.list.listboxId, item().command.id)}
          command={item().command}
          query={props.list.query}
          selected={props.ordinal === props.list.selectedIndex}
          running={props.list.runningId === item().command.id}
          error={props.list.getError(item().command.id)}
          onSelect={() => props.list.onActivate(item().command.id)}
          onHover={() => props.list.onSelectIndex(props.ordinal)}
        />
      )}
    </Show>
  );
}

/**
 * Result list for {@link CommandPalette}: a scrollable `role="listbox"` of
 * section headers and {@link CommandPaletteRow}s. Keeps the keyboard-selected
 * row in view.
 */
export function CommandPaletteList(
  props: CommandPaletteListProps
): JSX.Element {
  const { t } = useLingui();
  let hostEl: HTMLElement | undefined;
  const ordinals = createMemo(() => itemOrdinals(props.rows));
  const selectedRowId = (): string | undefined => {
    const id = selectedItemCommandId(props.rows, props.selectedIndex);
    return id === undefined
      ? undefined
      : commandPaletteRowId(props.listboxId, id);
  };
  createSteadyEffect(selectedRowId, (rowId) => {
    if (rowId !== undefined) scrollRowIntoView(hostEl, rowId);
  });
  return (
    <ScrollView maxHeight="md">
      <div
        class="box"
        data-component="CommandPaletteList"
        ref={(el) => {
          hostEl = el;
        }}
        id={props.listboxId}
        role="listbox"
        aria-label={t`Available commands`}
      >
        <For each={props.rows}>
          {(row, index) => (
            <CommandPaletteListEntry
              list={props}
              row={row}
              ordinal={ordinals()[index()] ?? -1}
            />
          )}
        </For>
      </div>
    </ScrollView>
  );
}

type CommandPaletteSectionProps = {
  title: string;
  id?: string | undefined;
};

/**
 * `CommandPaletteSection` -- sticky-looking group header inside the palette
 * list (`Recent`, category names). Rendered as `role="presentation"` so the
 * listbox option count stays clean for assistive tech.
 */
function CommandPaletteSection(
  props: CommandPaletteSectionProps
): JSX.Element {
  return (
    <div
      class="box px-3 pt-2 pb-1"
      data-component="CommandPaletteSection"
      id={props.id}
      role="presentation"
    >
      <label class="text textCaption">{props.title}</label>
    </div>
  );
}
