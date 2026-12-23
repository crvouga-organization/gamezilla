import { type Accessor, createSignal } from 'solid-js';

export type SetAsidePuzzle = {
  readonly feed: Accessor<string | null>;
  readonly set: (feed: string | null) => void;
  readonly offeredRoomPuzzleId: Accessor<string | null>;
};

export function useSetAside(
  roomPuzzleId: Accessor<string | null>,
  initialFeed: string | null = null
): SetAsidePuzzle {
  const [feed, setFeed] = createSignal<string | null>(initialFeed);
  return {
    feed,
    set: (next) => setFeed(next),
    offeredRoomPuzzleId: () => (feed() === null ? roomPuzzleId() : null),
  };
}

export type SetAsideControls = {
  setAside: (feed: string) => void;
  isWaiting: (feed: string) => boolean;
  pickUp: () => void;
  isArriving: () => boolean;
};

export function setAsideControls(
  aside: SetAsidePuzzle,
  board: {
    readonly activePuzzleId: Accessor<string | null>;
    readonly roomPuzzleId: Accessor<string | null>;
    readonly takeOffBoard: () => void;
  }
): SetAsideControls {
  return {
    setAside: (feed) => {
      aside.set(feed);
      board.takeOffBoard();
    },
    isWaiting: (feed) => aside.feed() === feed && board.roomPuzzleId() !== null,
    pickUp: () => aside.set(null),
    isArriving: () =>
      board.activePuzzleId() === null && aside.offeredRoomPuzzleId() !== null,
  };
}
