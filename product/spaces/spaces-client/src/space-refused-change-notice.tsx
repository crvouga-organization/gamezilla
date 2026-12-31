import {
  RefusedChangeCard,
  RefusedChangeNotice,
  useRefusedChanges,
} from '@product/app-env-client/refused-change-notice';
import { SPACE_MUTATION_NAMES } from '@product/spaces-shared/space-mutation-names';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

const IN_SPACE_CHANGES: readonly string[] = [
  SPACE_MUTATION_NAMES.renameSpace,
  SPACE_MUTATION_NAMES.setSpaceDiscoverable,
  SPACE_MUTATION_NAMES.stopSpace,
  SPACE_MUTATION_NAMES.leaveSpace,
  SPACE_MUTATION_NAMES.addSpaceUser,
  SPACE_MUTATION_NAMES.removeSpaceUser,
];

const LOBBY_CHANGES: readonly string[] = [
  SPACE_MUTATION_NAMES.startSpace,
  SPACE_MUTATION_NAMES.stopSpace,
  SPACE_MUTATION_NAMES.leaveSpace,
];

/**
 * A refused change to this space, with its dismiss: the space's shell
 * floats it in its alerts (`ToastStack`), never a row in the body.
 */
export function SpaceRefusedChangeNotice(): JSX.Element {
  const changes = useRefusedChanges(
    (name) => name !== null && IN_SPACE_CHANGES.includes(name)
  );
  return (
    <Show when={changes.refusals()[0]} keyed>
      {(refusal) => (
        <RefusedChangeCard
          refusal={refusal}
          onDismiss={() => changes.dismiss(refusal)}
        />
      )}
    </Show>
  );
}

const TOLD_BY_HOSTING_INVITE: readonly string[] = ['limit_reached'];

/** A refused change that left the person outside a space, on the lobby. */
export function LobbyRefusedChangeNotice(): JSX.Element {
  return (
    <RefusedChangeNotice
      mutations={LOBBY_CHANGES}
      toldElsewhere={TOLD_BY_HOSTING_INVITE}
    />
  );
}
