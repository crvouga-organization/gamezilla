import { Collapsible } from '@pkgs/ui-root-client-ts/collapsible';
import { Pressable } from '@pkgs/ui-root-client-ts/pressable';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Narrative, Phrase } from '@pkgs/ui-root-client-ts/semantic-content';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import { Toolbar } from '@pkgs/ui-root-client-ts/toolbar';
import type { JSX } from '@solidjs/web';
import { For, Match, Switch } from 'solid-js';

import type { SchemaIndex } from './use-schema-index';

export function SqlSchemaDrawer(props: {
  readonly schema: SchemaIndex;
  readonly onInsertTable: (table: string) => void;
  readonly onInsertColumn: (column: string) => void;
}): JSX.Element {
  return (
    <Toolbar edge="top" kind="panel" aria-label="Schema">
      <StackVertical grow>
        <Collapsible title="Schema" defaultOpen={false}>
          <ScrollView maxHeight="sm" gap="sm" paddingEnd="sm">
            <Switch>
              <Match when={props.schema.status() === 'loading'}>
                <Loading scope="section" caption="Loading schema…" />
              </Match>
              <Match when={props.schema.status() === 'error'}>
                <Alert severity="error">
                  {props.schema.error() ?? 'Schema error'}
                </Alert>
              </Match>
              <Match
                when={
                  props.schema.status() === 'ready' &&
                  props.schema.tables().length === 0
                }
              >
                <Narrative purpose="annotation">{'No tables yet.'}</Narrative>
              </Match>
            </Switch>
            <For each={props.schema.tables()}>
              {(t) => (
                <TableBlock
                  name={t.name}
                  type={t.type}
                  columns={() => props.schema.columnsByTable()[t.name] ?? []}
                  onInsertTable={props.onInsertTable}
                  onInsertColumn={props.onInsertColumn}
                />
              )}
            </For>
          </ScrollView>
        </Collapsible>
      </StackVertical>
    </Toolbar>
  );
}

function TableBlock(props: {
  readonly name: string;
  readonly type: string;
  readonly columns: () => readonly string[];
  readonly onInsertTable: (table: string) => void;
  readonly onInsertColumn: (column: string) => void;
}): JSX.Element {
  return (
    <StackVertical gap="xs">
      <Pressable
        direction="horizontal"
        align="center"
        gap="sm"
        shape="chip"
        aria-label={`Insert query for ${props.name}`}
        onPress={() => props.onInsertTable(props.name)}
      >
        <Phrase purpose="identifier" meaning="active">
          {props.name}
        </Phrase>
        <Phrase purpose="detail">{props.type}</Phrase>
      </Pressable>
      <StackVertical paddingStart="md" gap="xs">
        <For each={props.columns()}>
          {(col) => (
            <Pressable
              shape="chip"
              self="start"
              aria-label={`Insert column ${col}`}
              onPress={() => props.onInsertColumn(col)}
            >
              <Phrase purpose="identifier" meaning="inactive">
                {col}
              </Phrase>
            </Pressable>
          )}
        </For>
      </StackVertical>
    </StackVertical>
  );
}
