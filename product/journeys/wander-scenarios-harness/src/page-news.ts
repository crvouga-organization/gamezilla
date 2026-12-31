/// <reference lib="dom" />

type Spot = string;

export type News = {
  readonly take: () => ReadonlySet<Spot>;
  readonly hasSpoken: () => boolean;
  readonly stop: () => void;
};

type Attribute = {
  readonly element: Element;
  readonly name: string;
  readonly before: string | null;
};

const WATCHED: MutationObserverInit = {
  childList: true,
  characterData: true,
  attributes: true,
  attributeOldValue: true,
  subtree: true,
};

const SPEAKS =
  '[role="dialog"], [role="alertdialog"], [role="alert"], [role="status"], [role="menu"], [role="listbox"], [role="tooltip"], [aria-live="polite"], [aria-live="assertive"]';

function speaks(node: Node): boolean {
  return (
    node instanceof Element &&
    (node.matches(SPEAKS) || node.querySelector(SPEAKS) !== null)
  );
}

function isBackAsItWas({ element, name, before }: Attribute): boolean {
  return element.getAttribute(name) === before;
}

export function watchForNews(): News {
  const numbers = new Map<Node, number>();
  let changed = new Set<Spot>();
  let attributes = new Map<Spot, Attribute>();
  let spoken = false;

  const spotOf = ({ target, type, attributeName }: MutationRecord): Spot => {
    const number = numbers.get(target) ?? numbers.size;
    numbers.set(target, number);
    return `${String(number)} ${attributeName ?? type}`;
  };

  const hear = (records: readonly MutationRecord[]): void => {
    for (const record of records) {
      const { target, attributeName: name, oldValue: before } = record;
      spoken ||= [...record.addedNodes].some(speaks);
      const spot = spotOf(record);
      if (name === null) changed.add(spot);
      else if (target instanceof Element && !attributes.has(spot))
        attributes.set(spot, { element: target, name, before });
    }
  };

  const watcher = new MutationObserver(hear);
  watcher.observe(document.body, WATCHED);
  return {
    take: () => {
      hear(watcher.takeRecords());
      const news = new Set(changed);
      for (const [spot, attribute] of attributes)
        if (!isBackAsItWas(attribute)) news.add(spot);
      changed = new Set();
      attributes = new Map();
      return news;
    },
    hasSpoken: () => {
      hear(watcher.takeRecords());
      return spoken;
    },
    stop: () => watcher.disconnect(),
  };
}
