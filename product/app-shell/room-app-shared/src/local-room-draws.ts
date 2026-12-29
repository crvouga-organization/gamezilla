import { localRoomServiceRequest } from './local-room-service';

export const LOCAL_ROOM_DRAWS_PATH = '/__room-draws';

export function localRoomDraws(
  apiOrigin: string,
  token: string,
  send: (request: Request) => Promise<Response>
) {
  return async (topic: string, draws: readonly number[]): Promise<void> => {
    const asked = new URL(apiOrigin);
    asked.searchParams.set('topic', topic);
    const answer = await send(
      localRoomServiceRequest(
        new Request(asked, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draws),
        }),
        apiOrigin,
        token,
        LOCAL_ROOM_DRAWS_PATH
      )
    );
    await answer.body?.cancel();
    if (!answer.ok)
      throw new Error(
        `The room ${topic} did not take its draws: ${String(answer.status)}`
      );
  };
}
