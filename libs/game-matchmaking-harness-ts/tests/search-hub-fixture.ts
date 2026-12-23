export function searchHub(shows: (id: string) => boolean) {
  const pressed: string[] = [];
  const ui = {
    get: (id: string) => ({
      wait: () => Promise.resolve(),
      attribute: (name: string) =>
        Promise.resolve(name === 'data-stage' ? 'idle' : null),
      tap: () =>
        new Promise<void>((resolve) => {
          pressed.push(id);

          resolve();
        }),
      isVisible: () =>
        Promise.resolve(
          id === 'multiplayer-screen' ||
            id.startsWith('multiplayer-time-control-') ||
            shows(id)
        ),
    }),
  };
  return { ui, pressed };
}
