export const LOCAL_ROOM_DRAWS_PATH = '/__room-draws';

export function localRoomDraws(
  apiOrigin: string,
  token: string,
  send: (request: Request) => Promise<Response>
) {
  return async (topic: string, draws: readonly number[]): Promise<void> => {
    const url = new URL(LOCAL_ROOM_DRAWS_PATH, apiOrigin);
    url.searchParams.set('topic', topic);
    const answer = await send(
      new Request(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-room-service-token': token,
        },
        body: JSON.stringify(draws),
      })
    );
    await answer.body?.cancel();
    if (!answer.ok)
      throw new Error(
        `The room ${topic} did not take its draws: ${String(answer.status)}`
      );
  };
}
