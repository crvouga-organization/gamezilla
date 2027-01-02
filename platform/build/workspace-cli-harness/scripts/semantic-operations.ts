import ts from 'typescript';
import { DESIGN_SYSTEM_PACKAGES } from './design-system-packages';
import { moduleOwner, packageSpecifier, sourceOwner } from './workspace-model';

const SEMANTIC: ReadonlyMap<string, RegExp> = new Map([
  ['@product/game-sensory-client', /^(?:feedback|live-position)$/],
  ['@product/space-ui-client', /^visit$/],
  [
    '@platform/ui-shared',
    /^(?:app-icon|document-build|held-screen(?:-page)?)$/,
  ],
  ['@platform/ui-tools-server', /^(?:setup|documents)$/],
  ['@platform/ui-evidence-shared', /^(?:identity-sample|documents)$/],
  ['@platform/device-capacitor-client', /^wall-capacitor(?:-sqlite)?$/],
  ['@product/sokoban-board-client', /^warehouse$/],
  ['@product/battleship-board-client', /^(?:waters|encounter|deployment)$/],
  ['@product/hearts-board-client', /^(?:deal|playfield)$/],
  ['@product/quoridor-board-client', /^position$/],
  ['@product/chess-board-client', /^(?:position|match)$/],
  ['@platform/dinosaur-pet-client', /^catalog$/],
  ['@platform/ui-catalog-client', /^catalog$/],
  ['@platform/ui-devtools-client', /^(?:inspector|notebook|observation)$/],
  [
    '@product/ui-records-client',
    /^(?:authoring|history|library|listing|register|summary)$/,
  ],
  [
    '@platform/design-system-client',
    /^(?:application-host|preferences|feedback-evidence|design-system-commands)$/,
  ],
  [
    '@product/collab-ui-client',
    /^(?:game-picture|presence|session-control|space-cards|space-directory)$/,
  ],
  [
    '@product/game-board-ui-client',
    /^(?:diagrams|composition|four-in-line|letters|paths|paths\/background|race|rally|rally\/instructions)$/,
  ],
  [
    '@product/game-ui-client',
    /^(?:participants|game-command|game-menu-screen|game-activity|game-subject|return-to-game|game-result\/completion)$/,
  ],
  [
    '@product/game-companion-client',
    /^(?:analysis|puzzle-tasks|guidance|review)$/,
  ],
  ['@platform/ui-recovery-client', /^(?:recovery|opening)$/],
  [
    '@product/ui-shell-client',
    /^(?:opening|evidence|evidence-draft|external-session|browser-entry|notification-session|subject|tasks|workspace-entry)$/,
  ],
  [
    '@platform/ui-semantic-client',
    /^semantic-(?:action|arrival|scroll|navigation|page|content|collection|portrait|profile|section|session|identity|field|selection|state|status|surface)$/,
  ],
]);

export function isSemanticModule(name: string): boolean {
  const pkg = packageSpecifier(name);
  return SEMANTIC.get(pkg)?.test(name.slice(pkg.length + 1)) ?? false;
}

const OPERATIONS = new Set(
  [
    'createPathBackgroundRenderer renderAuthorizationReturn issueEvidence renderPublicDocuments identityArtwork captureScreen renderToolDocument compileOpening compileArtworkPaint compileTokenTables sampleBrandMark portraitArtwork recentTasks usePerspective useScreenReport usePreferenceTasks createFeedbackReader afterFirstRender useOpening useBrowserOpening useAfterOpeningReveal useParticipant useFeedback useCompanionBusy useEventTime useOpenExternalUrl bonusMark retrieval settingTopic usePaddleGuidance spaceCardOthers useSpaceCardsComplete roundInstruction useShotHistory participantMark quoridorPlayerName cardTablePlayfield squareDescription preloadMatchPosition useOperation useOutcome useLessonResult useResultReveal useDestinations useReturn changeDestination useActivityNavigation useContinuation',
    'useAvailableTasks useFindTask useDeviceBack usePathname useNavigationState useLocalSearchParams useOptionalRouter useRouter',
    'dinosaurPreset sameDinosaurLook',
    'commitNavigation useConfirmNavigation usePendingOperation normalizePath useStepNavigation useArrivesAgain useStillArriving carriedScroll',
    'canHoldScreen restartBehindHeldScreen',
    'explained enableSubjectActions createFailureHandler createReportHost captureEvidence copyPicture savePicture renderReport openNotificationSession',
    'observeLivePosition useSpaceSessionStatus renderApplication reportLaunch launchState preloadInTurn preloadOpening registerUiAgentTools createNativeSqliteClient',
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
  '@product/ui-identity-harness/artwork',
  '@platform/ui-evidence-server/proof',
  '@platform/ui-evidence-server/comparison',
  '@platform/ui-evidence-server/graph',
  '@platform/ui-evidence-server/faults',
  '@platform/ui-evidence-server/capture',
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
      if (name === '@platform/ui-shared/shadows')
        return key === 'pairingAllowed';
      return (
        name === '@platform/ui-shared/component-id' &&
        (key === 'OBSERVATION_FIELDS' ||
          key === 'OBSERVATION_SUBJECTS' ||
          key === 'TEST_ONLY_MARKS')
      );
    })
  );
}

const REACT_TOOL = /^apps\/review-console\//;

export function reactTool(path: string): boolean {
  return REACT_TOOL.test(path);
}
