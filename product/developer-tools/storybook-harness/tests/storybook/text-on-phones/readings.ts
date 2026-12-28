export function splitWords(places: Element[]): string[] {
  const lines = (text: Text, from: number, length: number) => {
    const word = document.createRange();
    word.setStart(text, from);
    word.setEnd(text, from + length);
    const tops = [...word.getClientRects()]
      .filter((box) => box.width > 0)
      .map((box) => Math.round(box.top));
    return new Set(tops).size;
  };
  return places
    .flatMap((place) => [place, ...place.querySelectorAll('*')])
    .filter(
      (element) =>
        element.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }) && element.closest('.sr-only') === null
    )
    .flatMap((element) => [...element.childNodes])
    .filter((node) => node instanceof Text)
    .flatMap((text) =>
      [...text.data.matchAll(/\S+/g)]
        .filter((word) => lines(text, word.index, word[0].length) > 1)
        .map((word) => word[0])
    );
}

export function drawnWords(button: Element): string {
  return [button, ...button.querySelectorAll('*')]
    .filter((element) => {
      let place: Element | null = element;
      while (place !== null && place !== button) {
        if (getComputedStyle(place).clipPath !== 'none') return false;
        place = place.parentElement;
      }
      return element.checkVisibility({ checkVisibilityCSS: true });
    })
    .flatMap((element) => [...element.childNodes])
    .filter((node) => node instanceof Text)
    .map((text) => text.data)
    .join('');
}

export function cutCard(slot: Element): string[] {
  const card = slot.querySelector(
    '[data-component="SpeechBubble"] > :last-child'
  );
  if (card === null) return ['the companion says nothing'];
  const box = card.getBoundingClientRect();
  const room = slot.getBoundingClientRect();
  const over = document.elementFromPoint(box.left + 20, box.bottom - 3);
  return [
    ...(box.top < room.top - 1 || box.bottom > room.bottom + 1
      ? ['the card is cut off']
      : []),
    ...(over !== null && slot.contains(over) ? [] : ['the card is covered']),
  ];
}
