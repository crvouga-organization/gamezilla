import type {
  HeldEntries,
  TailOptions,
} from '@platform/room-adapter-durable-object-shared/unsaved-tail';

export function connectionsThatHold(): TailOptions & { hasRoom: boolean } {
  let held: HeldEntries | null = null;
  const options = {
    hasRoom: true,
    createKey: () => 'the key of this room',
    holders: {
      hold: (next: HeldEntries) => {
        if (options.hasRoom) held = next;
        return options.hasRoom;
      },
      release: () => {
        held = null;
      },
      held: () => held,
    },
  };
  return options;
}
