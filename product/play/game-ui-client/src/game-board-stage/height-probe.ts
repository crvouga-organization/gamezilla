export function boardContentHeight(surface: HTMLElement): number {
  const offset = surface.offsetHeight;
  const scroll = surface.scrollHeight;
  if (scroll > offset) return scroll;
  if (surface.style.zoom !== '') return offset;
  return surface.getBoundingClientRect().height || offset;
}

export function createRoomProbe(surface: HTMLElement, initialHeight: number) {
  const prior = surface.style.getPropertyValue('--game-board-room');
  let current = prior;
  let applied: number | undefined;
  let lastHeight = initialHeight;
  return {
    heightAt(width: number): number {
      applied = width;
      const next = `${width}px`;
      if (current !== next) {
        current = next;
        surface.style.setProperty('--game-board-room', next);
        lastHeight = boardContentHeight(surface);
      }
      return lastHeight;
    },
    lastHeight: (): number | undefined =>
      applied === undefined ? undefined : lastHeight,
    finish(limit: number | undefined): void {
      if (applied === undefined || applied === limit || current === prior)
        return;
      if (prior === '') surface.style.removeProperty('--game-board-room');
      else surface.style.setProperty('--game-board-room', prior);
    },
  };
}
