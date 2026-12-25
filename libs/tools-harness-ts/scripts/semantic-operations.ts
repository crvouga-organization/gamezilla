import ts from 'typescript';
import { DESIGN_SYSTEM_PACKAGES } from './design-system-packages';
import { moduleOwner, packageSpecifier, sourceOwner } from './workspace-model';

const SEMANTIC: ReadonlyMap<string, RegExp> = new Map([
  ['@pkgs/game-sensory-client-ts', /^(?:feedback|live-position)$/],
  ['@pkgs/space-ui-client-ts', /^visit$/],
  ['@pkgs/ui-root-shared-ts', /^document-build$/],
  ['@pkgs/ui-tools-server-ts', /^(?:setup|documents)$/],
  ['@pkgs/ui-evidence-shared-ts', /^(?:identity-sample|documents)$/],
  ['@pkgs/device-capacitor-client-ts', /^wall-capacitor$/],
  ['@pkgs/sokoban-board-client-ts', /^warehouse$/],
  ['@pkgs/battleship-board-client-ts', /^(?:waters|encounter|deployment)$/],
  ['@pkgs/hearts-board-client-ts', /^deal$/],
  ['@pkgs/quoridor-board-client-ts', /^position$/],
  ['@pkgs/chess-board-root-client-ts', /^(?:position|match)$/],
  ['@pkgs/ui-catalog-client-ts', /^catalog$/],
  ['@pkgs/ui-devtools-client-ts', /^(?:inspector|notebook|observation)$/],
  [
    '@pkgs/ui-records-client-ts',
    /^(?:authoring|history|library|listing|register|summary)$/,
  ],
  [
    '@pkgs/design-system-client-ts',
    /^(?:application-host|preferences|feedback-evidence|design-system-commands)$/,
  ],
  [
    '@pkgs/collab-ui-client-ts',
    /^(?:game-picture|presence|session-control|space-cards|space-directory)$/,
  ],
  [
    '@pkgs/game-board-ui-client-ts',
    /^(?:diagrams|composition|four-in-line|letters|paths|race|rally|rally\/instructions)$/,
  ],
  [
    '@pkgs/game-ui-client-ts',
    /^(?:participants|game-command|game-menu-screen|game-activity|game-subject|return-to-game|game-result\/completion)$/,
  ],
  [
    '@pkgs/game-companion-client-ts',
    /^(?:analysis|puzzle-tasks|guidance|review)$/,
  ],
  ['@pkgs/ui-recovery-client-ts', /^(?:recovery|opening)$/],
  [
    '@pkgs/ui-shell-client-ts',
    /^(?:opening|evidence|evidence-draft|external-session|browser-entry|notification-session|subject|tasks|workspace-entry)$/,
  ],
  [
    '@pkgs/ui-semantic-client-ts',
    /^semantic-(?:action|navigation|page|content|collection|profile|section|session|identity|field|selection|state|status|surface)$/,
  ],
]);

export function isSemanticModule(name: string): boolean {
  const pkg = packageSpecifier(name);
  return SEMANTIC.get(pkg)?.test(name.slice(pkg.length + 1)) ?? false;
}

const OPERATIONS = new Set(
  [
    'renderAuthorizationReturn issueEvidence renderPublicDocuments identityArtwork captureScreen renderToolDocument compileOpening compileTokenTables sampleBrandMark portraitArtwork recentTasks usePerspective useScreenReport usePreferenceTasks createFeedbackReader afterFirstRender useOpening useBrowserOpening useAfterOpeningReveal useParticipant useFeedback useCompanionBusy useEventTime useOpenExternalUrl bonusMark retrieval settingTopic usePaddleGuidance spaceCardOthers useSpaceCardsComplete roundInstruction useShotHistory participantMark quoridorPlayerName squareDescription preloadMatchPosition useOperation useOutcome useLessonResult useResultReveal useDestinations useReturn changeDestination useActivityNavigation useContinuation',
    'useAvailableTasks useFindTask useDeviceBack usePathname useNavigationState useLocalSearchParams useOptionalRouter useRouter',
    'commitNavigation useConfirmNavigation usePendingOperation normalizePath',
    'explained enableSubjectActions createFailureHandler createReportHost captureEvidence copyPicture savePicture renderReport openNotificationSession',
    'observeLivePosition useSpaceSessionStatus renderApplication reportLaunch launchState loadGamePictures preloadOpening registerUiAgentTools',
  ].flatMap((group) => group.split(' '))
);

function mobileBinding(
  node: ts.Identifier,
  bindings: ReadonlyMap<string, string>,
  imported: string
) {
  const parent = node.parent;
  if (!ts.isCallExpression(parent) || !ts.isIdentifier(parent.expression))
    return false;
  const adapter = parent.arguments[0];
  if (!adapter || !ts.isIdentifier(adapter) || parent.arguments.length !== 2)
    return false;
  const position =
    imported === 'createMobilePlatform' ? parent.expression : adapter;
  if (node !== position) return false;
  return (
    bindings.get(parent.expression.text) === 'createMobilePlatform' &&
    bindings.get(adapter.text) === 'createCapacitorPlatform'
  );
}

function componentTag(parent: ts.Node) {
  return (
    ts.isJsxOpeningElement(parent) ||
    ts.isJsxSelfClosingElement(parent) ||
    ts.isJsxClosingElement(parent)
  );
}

export function isContractReference(
  node: ts.Identifier,
  bindings: ReadonlyMap<string, string>
) {
  const imported = bindings.get(node.text);
  if (!imported) return true;
  const parent = node.parent;
  if (ts.isImportSpecifier(parent) || ts.isTypeQueryNode(parent)) return true;
  if (
    imported === 'createCapacitorPlatform' ||
    imported === 'createMobilePlatform'
  )
    return mobileBinding(node, bindings, imported);
  if (componentTag(parent)) return parent.tagName === node;
  return (
    ts.isCallExpression(parent) &&
    parent.expression === node &&
    OPERATIONS.has(imported)
  );
}

export function exampleSource(path: string) {
  return (
    path.startsWith(sourceOwner(path)?.dir + '/storybook/') ||
    /\.(?:stories|example)\.[cm]?[jt]sx?$/.test(path)
  );
}

const sampleModule =
  /(?:\.(?:stories|example|checks|test)(?:\.[cm]?[jt]sx?)?$|\/(?:storybook|tests|__tests__|fixtures)\/)/;
const exampleInputs = /^@[^/]+\/[^/]+\/testing\/examples(?:\/[a-z0-9-]+)?$/;

export function rendererTestInfrastructure(name: string): boolean {
  const owner = moduleOwner(name);
  return (
    owner !== undefined &&
    (owner.tier === 'platform' || DESIGN_SYSTEM_PACKAGES.has(owner.dir)) &&
    owner.layer !== 'harness' &&
    /^@[^/]+\/[^/]+\/testing(?:\/|$)/.test(name)
  );
}

export function inspectExampleAccess(
  node: ts.Node,
  name: string,
  specifier: string
) {
  const path = node.getSourceFile().fileName;
  if (toolingModule(path, name)) return 'invalid';
  const example = exampleSource(path);
  if (exampleInputs.test(name) && moduleOwner(name)?.layer === 'client') {
    if (!example || name !== specifier || !ts.isImportDeclaration(node))
      return 'invalid';
    return exampleImport(node);
  }
  if (!example && sampleModule.test(name)) return 'invalid';
  return 'ordinary';
}

function toolingModule(path: string, name: string) {
  return (
    /(?:^|\/)scripts\//.test(name) &&
    ((sourceOwner(path)?.layer === 'client' &&
      /\/(?:src|public|storybook)\//.test(path)) ||
      moduleOwner(name)?.layer === 'harness')
  );
}

function exampleImport(node: ts.ImportDeclaration) {
  const clause = node.importClause;
  const bindings = clause?.namedBindings;
  return bindings && !clause?.name && ts.isNamedImports(bindings)
    ? 'fixture'
    : 'invalid';
}

const TOOL_MODULES = new Set([
  '@libs/ui-identity-harness-ts/artwork',
  '@pkgs/ui-evidence-server-ts/proof',
  '@pkgs/ui-evidence-server-ts/comparison',
  '@pkgs/ui-evidence-server-ts/graph',
  '@pkgs/ui-evidence-server-ts/faults',
  '@pkgs/ui-evidence-server-ts/capture',
]);

export function toolContract(node: ts.Node, name: string) {
  const bindings =
    ts.isImportDeclaration(node) && node.importClause?.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return false;
  if (TOOL_MODULES.has(name)) return true;
  return (
    bindings.elements.length > 0 &&
    bindings.elements.every((field) => {
      const key = (field.propertyName ?? field.name).text;
      if (name === '@pkgs/ui-root-shared-ts/shadows')
        return key === 'pairingAllowed';
      return (
        name === '@pkgs/ui-root-shared-ts/component-id' &&
        (key === 'OBSERVATION_FIELDS' || key === 'OBSERVATION_SUBJECTS')
      );
    })
  );
}
