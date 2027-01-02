import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { boundedWalk } from '@platform/async-shared/bounded-iteration';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceByName,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';
import ts from 'typescript';

const ROOT = findWorkspaceRoot(import.meta.dir);
const WORKSPACES = readWorkspaces(ROOT);

const COVERED_PACKAGES = [
  '@platform/ui-client',
  '@platform/ui-command-client',
  '@platform/ui-inspection-client',
  '@platform/ui-markdown-client',
  '@product/game-companion-client',
  '@product/game-ui-client',
  '@product/space-setup-client',
  '@product/space-ui-client',
  '@product/game-board-ui-client',
  '@product/battleship-board-client',
  '@product/quoridor-board-client',
  '@product/sokoban-board-client',
  '@product/hearts-board-client',
] as const;

const GESTURE_PACKAGES: ReadonlySet<string> = new Set([
  '@product/game-board-ui-client',
  '@product/battleship-board-client',
  '@product/quoridor-board-client',
  '@product/sokoban-board-client',
  '@product/hearts-board-client',
]);

const auditedImports = COVERED_PACKAGES.map((name) => name + '/');

const INTERACTION_HANDLERS: ReadonlySet<string> = new Set([
  'onClick',
  'onPress',
  'onChange',
  'onInput',
  'onChangeText',
  'onCheckedChange',
  'onValueChange',
  'onValueCommit',
  'onPressedChange',
  'onOpenChange',
  'onSelect',
  'onPick',
  'onPageChange',
  'onToggle',
  'onDrop',
  'onReject',
  'onAction',
  'onActivate',
  'onSubmit',
]);

const GESTURE_HANDLERS: ReadonlySet<string> = new Set([
  'onPointerDown',
  'onPointerUp',
  'onPointerMove',
  'onTouchStart',
  'onTouchMove',
  'onTouchEnd',
  'onDragStart',
  'onDragEnd',
  'onKeyDown',
  'onKeyUp',
  'onWheel',
  'onContextMenu',
  'onDblClick',
]);

const GESTURE_EVENTS: ReadonlySet<string> = new Set([
  'click',
  'pointerdown',
  'pointerup',
  'pointermove',
  'touchstart',
  'touchmove',
  'touchend',
  'dragstart',
  'dragend',
  'drop',
  'keydown',
  'keyup',
  'wheel',
  'contextmenu',
  'dblclick',
]);

const SILENT: Readonly<Record<string, string>> = {
  'platform/ui/ui-client/src/combobox-list/index.tsx':
    'an option press is cued by the Combobox controller (picker-select) that owns the pick',
  'platform/ui/ui-client/src/button-parts/index.tsx':
    'it passes the press on to the component that drew it, which plays the cue',
  'platform/ui/ui-client/src/select-trigger/index.tsx':
    'the grouped picker opens a ResponsiveSurface, which cues its own opening',
  'platform/ui/ui-client/src/select-options/index.tsx':
    'an option press is cued by Select (picker-select) that owns the pick',
  'platform/ui/ui-command-client/src/command-palette-row.tsx':
    'a row press is cued by CommandPalette (pick) where the command is invoked',
  'platform/ui/ui-client/src/floating-menu-parts/index.tsx':
    'an item press is cued by FloatingMenu (pick) where the row is run',
  'platform/ui/ui-client/src/overflow-menu-button/index.tsx':
    'the trigger only opens the FloatingMenu, which plays menu-open as it appears',
  'platform/ui/ui-client/src/popover/anchored.tsx':
    'the help scrim dismisses ModalRoot, which plays modal-close as it leaves',
  'platform/ui/ui-client/src/popover/index.tsx':
    'opening is cued by the presence it mounts with (menu-open); dismissing is silent',
  'product/play/game-board-ui-client/src/word-tile-workbench/word-tile-moves.tsx':
    'a press outside the open More list only closes it; dismissing is silent, as in Popover',
  'platform/ui/ui-client/src/speaking-avatar/index.tsx':
    'pressing the companion opens the settings dialog, whose ModalRoot plays modal-open',
  'platform/ui/ui-client/src/text-input/index.tsx':
    'typing is silent by policy',
  'platform/ui/ui-client/src/textarea/index.tsx': 'typing is silent by policy',
  'platform/ui/ui-inspection-client/src/code-editor.tsx':
    'typing is silent by policy',
  'platform/ui/ui-client/src/form/index.tsx':
    'the submit button is a Button, which cues the press that submits',
  'platform/ui/ui-client/src/form-screen/index.tsx':
    'the submit button is a Button, which cues the press that submits',
  'platform/ui/ui-client/src/test-command-probe/index.tsx':
    'a test-only probe that is never mounted in the product',
  'product/play/game-companion-client/src/evaluation-graph/index.tsx':
    'a drag through the game would sound every move it passes, so scrubbing is silent',
  'product/play/game-board-ui-client/src/direction-pad/index.tsx':
    'a press steers the game, which plays the cue of the move it makes',
  'product/play/game-board-ui-client/src/trail-arena/index.tsx':
    'Light Cycles plays steer when the requested direction changes the rider’s heading',
  'product/play/game-board-ui-client/src/trail-arena/parts.tsx':
    'rider activation delegates to the trail arena input toggle, which plays choose',
  'product/play/game-board-ui-client/src/tile-board/index.tsx':
    'a step or a swipe is a committed move that the game cues from its position',
  'product/play/game-board-ui-client/src/disc-drop-board/index.tsx':
    'the game cues the accepted column drop once for keyboard and assistive activation',
  'product/play/game-board-ui-client/src/disc-drop-board/rack-gestures.tsx':
    'the game cues each drop when the player releases the column',
  'product/play/game-board-ui-client/src/paddle-court-input.ts':
    'steering is continuous input to the game, which cues each hit and point',
  'product/play/game-board-ui-client/src/paddle-court/index.tsx':
    'the click filter discards duplicate pointer clicks. The game cues a serve once when the ball launches',
  'product/play/game-board-ui-client/src/path-grid-board/index.tsx':
    'a stroke is the game move that its own cue answers when it lands, so the trace itself stays silent',
  'product/play/game-board-ui-client/src/path-grid-pointer.ts':
    'the trace hands each cell to the game, which cues the stroke it commits; Escape only abandons it',
  'product/play/game-board-ui-client/src/word-tile-board/word-tile-navigation.tsx':
    'the rack and the board cue their own accepted tile drops',
  'product/games/sokoban/sokoban-board-client/src/gestures.ts':
    'the game cues committed moves and the board owner cues view or seat changes. Cancelled contacts stay silent',
  'product/games/sokoban/sokoban-board-client/src/view-tools.tsx':
    'keyboard and assistive clicks dispatch the same square action as a tap, so only the action owner plays its cue',
  'product/games/battleship/battleship-board-client/src/navigable-grid/bind.ts':
    'setup cues ship selection, drops and refusals, while the targeting grid cues a lock and cancellation discards the gesture',
  'product/games/hearts/hearts-board-client/src/input.ts':
    'a dragged card is dropped by clicking it, which the card table voices; pan, pinch, wheel and zoom keys only move the view',
};

function productionSources(): string[] {
  return COVERED_PACKAGES.flatMap(packageSources).sort();
}

function packageSources(pkg: string): string[] {
  const workspace = workspaceByName(WORKSPACES, pkg);
  const root = join(workspace.directory, 'src');
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map((file) => `${workspace.path}/src/${slashPath(file)}`)
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => !/\.(stories|example|test)\.tsx?$/.test(file))
    .filter((file) => !file.endsWith('.d.ts'));
}

function parseText(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
}

function parse(file: string): ts.SourceFile {
  return parseText(file, readFileSync(join(ROOT, file), 'utf8'));
}

function rootIdentifier(tag: ts.JsxTagNameExpression): string {
  return tag.getText().split('.')[0] ?? '';
}

const PASSES_PRESSES_ON = /\/button-parts(?:\/index)?$/;

function isDesignSystemModule(specifier: string): boolean {
  if (PASSES_PRESSES_ON.test(specifier)) return false;
  return (
    specifier.startsWith('.') ||
    auditedImports.some((prefix) => specifier.startsWith(prefix))
  );
}

function relativeImports(source: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const specifier = statement.moduleSpecifier;
    const clause = statement.importClause;
    if (!ts.isStringLiteral(specifier) || !isDesignSystemModule(specifier.text))
      continue;
    if (clause?.name !== undefined) names.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings))
      for (const element of bindings.elements) names.add(element.name.text);
  }
  return names;
}

function localComponents(source: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (!ts.isFunctionDeclaration(statement)) continue;
    const name = statement.name?.text;
    if (name !== undefined && /^[A-Z]/.test(name)) names.add(name);
  }
  return names;
}

function openingTag(
  attribute: ts.JsxAttribute
): ts.JsxTagNameExpression | undefined {
  const element = attribute.parent.parent;
  return ts.isJsxOpeningElement(element) || ts.isJsxSelfClosingElement(element)
    ? element.tagName
    : undefined;
}

function isIntrinsic(tag: ts.JsxTagNameExpression): boolean {
  return ts.isIdentifier(tag) && /^[a-z]/.test(tag.text);
}

const WALK_LIMIT = 500_000;

function childrenOf(node: ts.Node): ts.Node[] {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  return children;
}

function walk(root: ts.Node, visit: (node: ts.Node) => void): void {
  boundedWalk([root], childrenOf, visit, WALK_LIMIT);
}

function handlerNames(gesture: boolean): ReadonlySet<string> {
  return gesture
    ? new Set([...INTERACTION_HANDLERS, ...GESTURE_HANDLERS])
    : INTERACTION_HANDLERS;
}

function attributesConsumedHere(
  source: ts.SourceFile,
  names: ReadonlySet<string>
): string[] {
  const passThrough = new Set([
    ...relativeImports(source),
    ...localComponents(source),
  ]);
  const found: string[] = [];
  walk(source, (node) => {
    if (!ts.isJsxAttribute(node)) return;
    if (!names.has(node.name.getText())) return;
    const tag = openingTag(node);
    const consumed =
      tag !== undefined &&
      (isIntrinsic(tag) || !passThrough.has(rootIdentifier(tag)));
    if (consumed) found.push(`${node.name.getText()} on <${tag.getText()}>`);
  });
  return found;
}

function listenedEvent(node: ts.Node): string | undefined {
  if (!ts.isCallExpression(node)) return undefined;
  const callee = node.expression;
  if (
    !ts.isPropertyAccessExpression(callee) ||
    callee.name.text !== 'addEventListener'
  )
    return undefined;
  const event = node.arguments[0];
  return event !== undefined &&
    ts.isStringLiteralLike(event) &&
    GESTURE_EVENTS.has(event.text)
    ? event.text
    : undefined;
}

function listenersAttachedHere(source: ts.SourceFile): string[] {
  const found: string[] = [];
  walk(source, (node) => {
    const event = listenedEvent(node);
    if (event !== undefined) found.push(`addEventListener('${event}')`);
  });
  return found;
}

function handlersConsumedHere(
  source: ts.SourceFile,
  gesture: boolean
): string[] {
  const attributes = attributesConsumedHere(source, handlerNames(gesture));
  return gesture
    ? [...attributes, ...listenersAttachedHere(source)]
    : attributes;
}

function callsUiCue(source: ts.SourceFile): boolean {
  let found = false;
  walk(source, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'useUiCue'
    )
      found = true;
  });
  return found;
}

type Audit = {
  readonly file: string;
  readonly handlers: readonly string[];
  readonly cued: boolean;
};

function audit(file: string): Audit {
  return auditSource(file, parse(file));
}

function auditSource(file: string, source: ts.SourceFile): Audit {
  const gesture = WORKSPACES.some(
    ({ name, path }) =>
      GESTURE_PACKAGES.has(name) && file.startsWith(path + '/src/')
  );
  return {
    file,
    handlers: handlersConsumedHere(source, gesture),
    cued: callsUiCue(source),
  };
}

const AUDITS = productionSources().map(audit);

describe('the design system and the boards play a cue for every interaction they consume', () => {
  test('a file that attaches an interaction handler to a native or SDK element cues it or is silent on purpose', () => {
    const uncovered = AUDITS.filter(
      (entry) =>
        entry.handlers.length > 0 &&
        !entry.cued &&
        SILENT[entry.file] === undefined
    ).map((entry) => `${entry.file}: ${entry.handlers.join(', ')}`);
    expect(uncovered).toEqual([]);
  });

  test('every silent entry still attaches a handler, names a reason and is not already cued', () => {
    const byFile = new Map(AUDITS.map((entry) => [entry.file, entry]));
    const stale = Object.entries(SILENT)
      .filter(([file, reason]) => {
        const entry = byFile.get(file);
        return (
          entry === undefined ||
          entry.handlers.length === 0 ||
          entry.cued ||
          reason.trim().length < 20
        );
      })
      .map(([file]) => file);
    expect(stale).toEqual([]);
  });

  test('the scan sees the handlers it exists to find', () => {
    const consumed = AUDITS.filter((entry) => entry.handlers.length > 0);
    expect(consumed.length).toBeGreaterThan(30);
    const switchEntry = AUDITS.find(
      (entry) => entry.file === 'platform/ui/ui-client/src/switch/index.tsx'
    );
    expect(switchEntry?.handlers).toEqual(['onCheckedChange on <SdkSwitch>']);
    expect(switchEntry?.cued).toBe(true);
  });

  test('the scan sees the pointer, key and listener gestures of a board package', () => {
    const handlersOf = (file: string) =>
      AUDITS.find((entry) => entry.file === file)?.handlers ?? [];
    expect(
      handlersOf(
        'product/play/game-board-ui-client/src/direction-pad/index.tsx'
      )
    ).toContain('onPointerDown on <SdkButton>');
    expect(
      handlersOf('product/play/game-board-ui-client/src/tile-board/index.tsx')
    ).toContain('onKeyDown on <div>');
    expect(
      handlersOf(
        'product/play/game-board-ui-client/src/disc-drop-board/rack-gestures.tsx'
      )
    ).toContain("addEventListener('pointerdown')");
  });
});

describe('the boards of single games are scanned like the shared ones', () => {
  test('the scan sees the gestures of the battleship, quoridor, sokoban and hearts boards', () => {
    const handlersOf = (file: string) =>
      AUDITS.find((entry) => entry.file === file)?.handlers ?? [];
    expect(
      handlersOf(
        'product/games/battleship/battleship-board-client/src/navigable-grid/bind.ts'
      )
    ).toContain("addEventListener('pointerdown')");
    expect(
      handlersOf('product/games/quoridor/quoridor-board-client/src/surface.tsx')
    ).toContain("addEventListener('click')");
    expect(
      handlersOf('product/games/sokoban/sokoban-board-client/src/gestures.ts')
    ).toContain("addEventListener('pointerup')");
    expect(
      handlersOf(
        'product/games/sokoban/sokoban-board-client/src/view-tools.tsx'
      )
    ).toContain('onClick on <button>');
    expect(
      handlersOf('product/games/hearts/hearts-board-client/src/input.ts')
    ).toContain("addEventListener('pointerup')");
  });

  test('a fresh pointer handler in one of those boards is flagged until it cues', () => {
    const unvoiced = auditSource(
      'product/games/sokoban/sokoban-board-client/src/fresh.tsx',
      parseText(
        'fresh.tsx',
        "export const bind = (board: HTMLElement) => board.addEventListener('pointerdown', () => {});"
      )
    );
    expect(unvoiced.handlers).toEqual(["addEventListener('pointerdown')"]);
    expect(unvoiced.cued).toBe(false);
    const voiced = auditSource(
      'product/games/sokoban/sokoban-board-client/src/fresh.tsx',
      parseText(
        'fresh.tsx',
        "const cue = useUiCue(); export const bind = (board: HTMLElement) => board.addEventListener('pointerdown', () => cue('tick'));"
      )
    );
    expect(voiced.cued).toBe(true);
  });
});
test('nested board callbacks belong to the audited component that consumes input', () => {
  const component = auditSource(
    'product/games/sokoban/sokoban-board-client/src/editor.tsx',
    parseText(
      'editor.tsx',
      [
        "import { CellGridPalette as Tools } from '@product/game-board-ui-client/cell-grid-palette';",
        "import { Button } from '@ui-sdk/solid';",
        'const el=<><Tools onSelect={select}/><Button onPress={submit}/><button onClick={cancel}/></>',
      ].join('\n')
    )
  );
  expect(component.handlers).toEqual([
    'onPress on <Button>',
    'onClick on <button>',
  ]);
  for (const file of [
    'product/play/game-board-ui-client/src/cell-grid-palette/index.tsx',
    'product/play/game-board-ui-client/src/cell-grid-board/index.tsx',
  ]) {
    const owner = AUDITS.find((a) => a.file === file);
    expect(owner?.cued).toBe(true);
    expect(owner?.handlers.length).toBeGreaterThan(0);
  }
});
