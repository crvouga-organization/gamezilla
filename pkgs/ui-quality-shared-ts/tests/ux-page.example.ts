import type { UxControl, UxStructure } from '../src/ux-structure';

export function uxPage(over: Partial<UxStructure>): UxStructure {
  return {
    viewport: { width: 390, height: 844 },
    dialog: false,
    screen: true,
    named: false,
    headings: [{ level: 1, text: 'Settings', truncated: false }],
    controls: [],
    texts: [],
    states: [],
    edges: [],
    nestedCards: [],
    ...over,
  };
}

export function uxControl(over: Partial<UxControl>): UxControl {
  return {
    target: 'Button "Save"',
    name: 'Save',
    rect: { x: 16, y: 100, width: 120, height: 48 },
    primary: false,
    destructive: false,
    disabled: false,
    explained: false,
    repeated: false,
    board: false,
    bleeds: false,
    chrome: false,
    truncated: false,
    iconOnly: false,
    inline: false,
    ...over,
  };
}
