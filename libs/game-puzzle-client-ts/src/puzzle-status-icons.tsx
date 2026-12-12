import type { PuzzleStatusKind } from '@libs/game-puzzle-shared-ts/status-kind';
import {
  ChevronsRightIcon,
  CircleCheckIcon,
  ClockIcon,
  SearchIcon,
  WifiOffIcon,
  XIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

const ICON_SIZE = 'md';

/**
 * The glyph for one status, leading the status row. The solver's own turn
 * has none: its prompt says it in words, and a play-shaped mark beside it
 * read as a button.
 */
export function PuzzleStatusIcon(props: {
  kind: PuzzleStatusKind;
}): JSX.Element {
  const kind = (): PuzzleStatusKind => props.kind;
  return (
    <Switch>
      <Match when={kind() === 'loading'}>
        <Loading scope="operation" />
      </Match>
      <Match when={kind() === 'empty' || kind() === 'limited'}>
        <SearchIcon size={ICON_SIZE} tone="secondary" />
      </Match>
      <Match when={kind() === 'offline'}>
        <WifiOffIcon size={ICON_SIZE} tone="secondary" />
      </Match>
      <Match when={kind() === 'waiting'}>
        <ClockIcon size={ICON_SIZE} tone="secondary" />
      </Match>
      <Match when={kind() === 'solved'}>
        <CircleCheckIcon size={ICON_SIZE} tone="success" bold />
      </Match>
      <Match when={kind() === 'failed'}>
        <XIcon size={ICON_SIZE} tone="destructive" bold />
      </Match>
      <Match when={kind() === 'skipped'}>
        <ChevronsRightIcon size={ICON_SIZE} tone="secondary" />
      </Match>
    </Switch>
  );
}
