import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

type JourneyDiagnosticInput = {
  readonly html: string | null;
  readonly visible: readonly string[];
  readonly texts: Readonly<Record<string, string>>;
  readonly captions: Readonly<Record<string, string>>;
  readonly refusedVisible?: string;
};

const unusedDiagnosticGesture = (): never => {
  throw new Error('Unexpected diagnostic gesture');
};

function diagnosticNode(
  input: JourneyDiagnosticInput,
  taps: string[],
  id: string
): DriverNode {
  return {
    get: unusedDiagnosticGesture,
    attribute: (name) =>
      new Promise((resolve) => {
        resolve(name === 'aria-label' ? (input.captions[id] ?? null) : null);
      }),
    tap: () =>
      new Promise<void>((resolve) => {
        taps.push(id);
        resolve();
      }),
    tapAt: unusedDiagnosticGesture,
    drag: unusedDiagnosticGesture,
    layout: unusedDiagnosticGesture,
    input: unusedDiagnosticGesture,
    selectFile: unusedDiagnosticGesture,
    clear: unusedDiagnosticGesture,
    key: unusedDiagnosticGesture,
    scroll: unusedDiagnosticGesture,
    wait: unusedDiagnosticGesture,
    isVisible: () =>
      new Promise((resolve) => {
        resolve(input.visible.includes(id));
      }),
    text: () =>
      new Promise((resolve) => {
        resolve(input.texts[id] ?? null);
      }),
    expect: {
      visible: async () => {
        if (input.refusedVisible === id)
          throw new Error('Timed out after 20000ms waiting for visible');
      },
      hidden: async () => {
        if (input.visible.includes(id))
          throw new Error('Timed out after 20000ms waiting for hidden');
      },
      text: async (expected, options) => {
        const value = input.texts[id];
        const matches =
          options?.exact === false
            ? value?.includes(expected)
            : value === expected;
        if (!matches) throw new Error('Timed out waiting for expected text');
      },
    },
  };
}

export function journeyDiagnosticDriver(input: JourneyDiagnosticInput) {
  const taps: string[] = [];
  const ui: Driver = {
    kind: 'journey-diagnostic-example',
    launch: unusedDiagnosticGesture,
    close: unusedDiagnosticGesture,
    key: unusedDiagnosticGesture,
    snapshotHtml: () =>
      new Promise((resolve) => {
        resolve(input.html);
      }),
    get: (id) => diagnosticNode(input, taps, id),
  };
  return { ui, taps };
}
