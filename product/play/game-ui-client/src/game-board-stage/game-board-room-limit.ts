const SMALLEST_BOARD = 200;

const FILLED_WITHIN = 2;

export function boardRoomLimit(room: {
  width: number;
  height: number;
  chrome: number;
  boardWidth: number;
  boardHeight: number;
  smallest?: number | undefined;
}): number | undefined {
  if (room.boardWidth <= 0 || room.boardHeight <= 0) return undefined;
  const tall = room.height - room.chrome;
  const spare = tall - room.boardHeight;
  if (spare >= 0 && spare < FILLED_WITHIN) {
    const leftOver =
      room.boardHeight <= room.boardWidth ? Math.floor(spare) : 0;
    return Math.max(
      room.smallest ?? SMALLEST_BOARD,
      Math.min(Math.floor(room.width), Math.ceil(room.boardWidth) + leftOver)
    );
  }
  const fitted = Math.floor((tall * room.boardWidth) / room.boardHeight);
  return Math.max(
    room.smallest ?? SMALLEST_BOARD,
    Math.min(Math.floor(room.width), fitted)
  );
}

const ROUNDING_STEP = 4;

export const FIT_TRIES = 8;

function isRoundingStep(
  board: { readonly width: number; readonly height: number },
  limit: number,
  height: number,
  stepped: boolean
): boolean {
  return (
    !stepped && height === board.height && board.width - limit < ROUNDING_STEP
  );
}

export type BoardRoom = Parameters<typeof boardRoomLimit>[0] & {
  heightAt: (width: number) => number;
  allowWrappedChrome?: boolean;
};

function narrowerLimit(
  room: BoardRoom,
  board: { readonly width: number; readonly height: number },
  previousGuidance: number
): number | undefined {
  const guidance = board.height - board.width;
  if (room.allowWrappedChrome && guidance > 0 && guidance === previousGuidance)
    return Math.max(
      room.smallest ?? SMALLEST_BOARD,
      Math.floor(room.height - room.chrome - guidance)
    );
  return boardRoomLimit({
    ...room,
    boardWidth: board.width,
    boardHeight: board.height,
  });
}

export function boardRoomFit(
  room: BoardRoom,
  maxTries = FIT_TRIES
): number | undefined {
  return boardRoomFitResult(room, maxTries).limit;
}

export function boardRoomFitResult(
  room: BoardRoom,
  maxTries = FIT_TRIES
): { readonly limit: number | undefined; readonly settled: boolean } {
  let board = { width: room.boardWidth, height: room.boardHeight };
  let limit = boardRoomLimit(room);
  let stepped = false;
  for (let tries = 0; tries < maxTries; tries++) {
    if (limit === undefined || limit >= board.width)
      return { limit, settled: true };
    const height = room.heightAt(limit);
    if (height >= board.height && !room.allowWrappedChrome) {
      if (!isRoundingStep(board, limit, height, stepped))
        return { limit: undefined, settled: true };
      stepped = true;
      limit = Math.max(room.smallest ?? SMALLEST_BOARD, limit - ROUNDING_STEP);
      continue;
    }
    if (height + room.chrome <= room.height) return { limit, settled: true };
    const previousGuidance = board.height - board.width;
    board = { width: limit, height };
    limit = narrowerLimit(room, board, previousGuidance);
  }
  return { limit, settled: false };
}

type RoomFitCache = {
  readonly key: string;
  readonly fit: number | undefined;
};

export function createBoardRoomFitter(): (
  room: BoardRoom,
  maxTries?: number
) => { readonly limit: number | undefined; readonly settled: boolean } {
  let cache: RoomFitCache | undefined;
  return (room, maxTries = FIT_TRIES) => {
    const key = [
      room.width,
      room.height,
      room.chrome,
      room.boardWidth,
      room.boardHeight,
      room.smallest,
      room.allowWrappedChrome === true,
    ].join(' ');
    if (cache?.key === key) return { limit: cache.fit, settled: true };
    const result = boardRoomFitResult(room, maxTries);
    if (result.settled) cache = { key, fit: result.limit };
    return result;
  };
}
