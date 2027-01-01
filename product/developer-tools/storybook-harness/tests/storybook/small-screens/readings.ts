export function singleLineLabel(button: Element): boolean {
  const label = button.querySelector('[data-button-label]');
  if (!label || !label.checkVisibility({ checkVisibilityCSS: true }))
    return false;
  const text = document.createRange();
  text.selectNodeContents(label);
  const lines = [...text.getClientRects()].filter((box) => box.width > 0);
  return (
    lines.length === 1 &&
    label.scrollWidth <= label.clientWidth &&
    label.scrollHeight <= label.clientHeight
  );
}

export function splitWords(labels: Element[]): string[] {
  const lines = (text: Text, from: number, length: number) => {
    const word = document.createRange();
    word.setStart(text, from);
    word.setEnd(text, from + length);
    const tops = [...word.getClientRects()]
      .filter((box) => box.width > 0)
      .map((box) => Math.round(box.top));
    return new Set(tops).size;
  };
  return labels
    .filter(
      (label) =>
        label.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }) && getComputedStyle(label).clipPath === 'none'
    )
    .flatMap((label) => [label, ...label.querySelectorAll('*')])
    .flatMap((element) => [...element.childNodes])
    .filter((node) => node instanceof Text)
    .flatMap((text) =>
      [...text.data.matchAll(/\S+/g)]
        .filter((word) => lines(text, word.index, word[0].length) > 1)
        .map((word) => word[0])
    );
}

export type Place = {
  readonly name: string;
  readonly top: number;
  readonly bottom: number;
};

export function placesOf(parts: Element[], screen: string): Place[] {
  return parts.map((part) => {
    const { top, bottom } = part.getBoundingClientRect();
    const seat = part
      .closest('section[data-position]')
      ?.getAttribute('data-position');
    const name = part.hasAttribute('data-table-felt')
      ? 'table'
      : (seat ?? 'hand');
    return { name: `${screen} ${name}`, top, bottom };
  });
}

export function movedParts(
  before: readonly Place[],
  after: readonly Place[]
): string[] {
  return before.flatMap((from, index) => {
    const to = after[index];
    if (to?.name !== from.name) return [`${from.name} is missing`];
    const [up, down] = [to.top - from.top, to.bottom - from.bottom];
    return Math.max(Math.abs(up), Math.abs(down)) > 1
      ? [`${from.name} moves ${up.toFixed(1)}, ${down.toFixed(1)}`]
      : [];
  });
}

export function coveredCells(cells: Element[]): string[] {
  return cells
    .filter((cell) => {
      const box = cell.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2
      );
      const grid = cell.closest('[data-component="BattleshipNavigableGrid"]');
      return top === null || grid?.contains(top) !== true;
    })
    .map((cell) => cell.getAttribute('data-cell') ?? 'a cell without a name');
}

export function coveredSeatFacts(seats: Element[]): string[] {
  return seats.flatMap((seat) => {
    const badge = seat.querySelector('[data-seat-facts] + span');
    if (badge === null) return [];
    const cover = badge.getBoundingClientRect();
    return [...seat.querySelectorAll('[data-seat-facts] > *')]
      .filter((fact) => fact.checkVisibility({ checkVisibilityCSS: true }))
      .filter((fact) => {
        const box = fact.getBoundingClientRect();
        return (
          Math.min(box.right, cover.right) - Math.max(box.left, cover.left) >
            2 &&
          Math.min(box.bottom, cover.bottom) - Math.max(box.top, cover.top) > 2
        );
      })
      .map((fact) => `${badge.textContent} covers ${fact.textContent}`);
  });
}

export function seatLabelFaults(seats: Element[]): string[] {
  return seats.flatMap((seat) => {
    const badge = seat.querySelector('[data-seat-event] > *');
    const line = seat.querySelector('[data-status]');
    const felt = seat.closest('[data-table-felt]');
    if (badge === null || line === null || felt === null)
      return ['a label is missing'];
    const drawn = badge.getClientRects().length > 0;
    const place = drawn ? badge : line;
    const words = drawn
      ? badge.textContent
      : getComputedStyle(line, '::after').content;
    const box = place.getBoundingClientRect();
    const room = felt.getBoundingClientRect();
    const faults: [string, boolean][] = [
      ['does not say it has passed', !/Chosen|Passed/.test(words)],
      ['is cut off', place.scrollWidth > place.clientWidth + 1],
      ['is squeezed', box.width < 24],
      ['leaves the table', box.top < room.top || box.bottom > room.bottom],
    ];
    return faults
      .filter(([, found]) => found)
      .map(
        ([fault]) => `${seat.getAttribute('data-position')}: ${words} ${fault}`
      );
  });
}

export function spilledStats(chips: Element[]): string[] {
  return chips.flatMap((chip) => {
    const room = chip.getBoundingClientRect();
    return [...chip.querySelectorAll('[data-component="GameSeatStat"]')]
      .filter((stat) => stat.getBoundingClientRect().right > room.right + 1)
      .map((stat) => `${stat.textContent} leaves its player`);
  });
}

export function cutStatusParts(status: Element): string[] {
  const view = status.querySelector('[data-component="ScrollView"]');
  if (view === null) return ['the line is missing'];
  const room = view.getBoundingClientRect();
  return [...view.querySelectorAll('svg, p, [data-turn-pill-line]')]
    .filter((part) => part.getBoundingClientRect().width > 1)
    .filter((part) => part.getBoundingClientRect().bottom > room.bottom + 1)
    .map((part) => `${part.textContent || 'the piece'} is cut off`);
}
