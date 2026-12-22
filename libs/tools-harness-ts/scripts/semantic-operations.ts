import ts from 'typescript';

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
    /^[^/]+\/[^/]+\/storybook\//.test(path) ||
    /\.(?:stories|example)\.[cm]?[jt]sx?$/.test(path)
  );
}

const sampleModule =
  /(?:\.(?:stories|example|checks|test)(?:\.[cm]?[jt]sx?)?$|\/(?:storybook|tests|__tests__|fixtures)\/)/;
const exampleInputs =
  /^@pkgs\/[a-z0-9-]+-client-ts\/testing\/examples(?:\/[a-z0-9-]+)?$/;

export function inspectExampleAccess(
  node: ts.Node,
  name: string,
  specifier: string
) {
  const path = node.getSourceFile().fileName;
  if (toolingModule(path, name)) return 'invalid';
  const example = exampleSource(path);
  if (exampleInputs.test(name)) {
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
    (/-client-ts\/(?:src|public|storybook)\//.test(path) ||
      /-harness-ts\/scripts\//.test(name))
  );
}

function exampleImport(node: ts.ImportDeclaration) {
  const clause = node.importClause;
  const bindings = clause?.namedBindings;
  return bindings && !clause?.name && ts.isNamedImports(bindings)
    ? 'fixture'
    : 'invalid';
}

export function toolContract(node: ts.Node, name: string) {
  const bindings =
    ts.isImportDeclaration(node) && node.importClause?.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return false;
  if (
    /^@(?:libs\/ui-identity-harness-ts\/artwork|pkgs\/ui-evidence-server-ts\/(?:proof|comparison|graph|faults|capture))$/.test(
      name
    )
  )
    return true;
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
