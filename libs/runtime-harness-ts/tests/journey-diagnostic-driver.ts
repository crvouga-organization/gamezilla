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

function diagnosticExpect(
  input: JourneyDiagnosticInput,
  id: string
): DriverNode['expect'] {
  return {
    visible: () =>
      input.refusedVisible === id
        ? Promise.reject(
            new Error('Timed out after 20000ms waiting for visible')
          )
        : Promise.resolve(),
    hidden: () =>
      input.visible.includes(id)
        ? Promise.reject(
            new Error('Timed out after 20000ms waiting for hidden')
          )
        : Promise.resolve(),
    text: (expected, options) => {
      const value = input.texts[id];
      const matches =
        options?.exact === false
          ? value?.includes(expected)
          : value === expected;
      if (!matches)
        return Promise.reject(new Error('Timed out waiting for expected text'));
      return Promise.resolve();
    },
  };
}

function diagnosticNode(
  input: JourneyDiagnosticInput,
  taps: string[],
  id: string
): DriverNode {
  return {
    get: unusedDiagnosticGesture,
    attribute: (name) =>
      Promise.resolve(
        name === 'aria-label' ? (input.captions[id] ?? null) : null
      ),
    tap: () => {
      taps.push(id);
      return Promise.resolve();
    },
    tapAt: unusedDiagnosticGesture,
    drag: unusedDiagnosticGesture,
    layout: unusedDiagnosticGesture,
    input: unusedDiagnosticGesture,
    selectFile: unusedDiagnosticGesture,
    clear: unusedDiagnosticGesture,
    key: unusedDiagnosticGesture,
    scroll: unusedDiagnosticGesture,
    wait: unusedDiagnosticGesture,
    isVisible: () => Promise.resolve(input.visible.includes(id)),
    text: () => Promise.resolve(input.texts[id] ?? null),
    expect: diagnosticExpect(input, id),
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
