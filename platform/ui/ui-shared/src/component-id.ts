// @io-wall-ok build
export const OBSERVATION_FIELDS = [
  'action',
  'alive',
  'answering',
  'attemptid',
  'battleship-rounds',
  'billing-available',
  'code',
  'complete',
  'control',
  'correct',
  'credit-cents',
  'debugger-client',
  'documentid',
  'draws',
  'entitlement',
  'entitlement-end',
  'harness-part',
  'inbox-answer',
  'inbox-state',
  'inbox-unread',
  'inbox-urgency',
  'kind',
  'leave',
  'left',
  'losses',
  'moves',
  'mutation',
  'notice',
  'offer',
  'outcome',
  'packrevisionid',
  'panel-id',
  'period-end',
  'phase',
  'place',
  'policyVersion',
  'proven',
  'pushes',
  'puzzle',
  'reason',
  'removed',
  'revisionid',
  'round',
  'score',
  'screen',
  'sensitive',
  'solved',
  'sourceid',
  'stage',
  'state',
  'status',
  'steering',
  'target',
  'testid',
  'tool',
  'unshared',
  'view-id',
  'window-action',
  'window-part',
  'wins',
] as const;
export const OBSERVATION_SUBJECTS = [
  'CompanionReviewReport',
  'DenialModal',
  'FriendsRowsSection',
  'GameHistoryScreen',
  'GameSessionContent',
  'LocalDatabaseBootErrorScreen',
  'RootErrorBoundary',
] as const;

export const TEST_ONLY_MARKS = [
  'ActivityRegion',
  'AppStage',
  'AppStageHandle',
  'AppStageView',
  'ArrowKeyGroup',
  'Article',
  'Aside',
  'BadgedIcon',
  'Code',
  'CodeBlock',
  'Divider',
  'Em',
  'EmbeddedFrame',
  'FieldLabel',
  'FloatingPanelHandle',
  'FloatingPanelHeader',
  'Footer',
  'Form',
  'FormField',
  'GameStandingRow',
  'Grid',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'Header',
  'Icon',
  'Illustration',
  'Image',
  'InlineVirtualList',
  'Layer',
  'ListEndLoader',
  'ListEndReserve',
  'ListEntry',
  'LogLine',
  'Main',
  'MarkdownEditorField',
  'MoveStrip',
  'MoveStripSlot',
  'NameText',
  'Nav',
  'OrderedList',
  'P',
  'Pane',
  'PresenceRosterList',
  'PresenceStrip',
  'Pressable',
  'ReturnToGame',
  'ScrollView',
  'Section',
  'Spacer',
  'Sparkline',
  'Stack',
  'StackHorizontal',
  'StackVertical',
  'StatusIconSlot',
  'Strong',
  'SuggestionList',
  'Surface',
  'Tab',
  'TabPanel',
  'Table',
  'TableRow',
  'TestCommandProbe',
  'Text',
  'TextInputField',
  'TextLink',
  'Textarea',
  'TextareaCount',
  'Time',
  'Toolbar',
  'UnorderedList',
  'VirtualList',
  'VisuallyHidden',
  'WindowManager',
  'WindowManagerDropPreview',
  'WindowManagerPanel',
  'WindowManagerSeparator',
  'WindowManagerTab',
  'WindowManagerTabClose',
  'WindowManagerTabShell',
  'WindowManagerWindow',
] as const;

export type TestOnlyMark = (typeof TEST_ONLY_MARKS)[number];

export type ObservationData = Readonly<
  Partial<Record<(typeof OBSERVATION_FIELDS)[number], string>>
> & {
  readonly component?: (typeof OBSERVATION_SUBJECTS)[number];
};

export type ComponentDataSet = Record<string, string>;

export type ComponentDataAttrs = Record<`data-${string}`, string>;

export function componentIdsEnabled(
  env: Readonly<Record<string, unknown>>
): boolean {
  const hooks = env['VITE_TEST_HOOKS'];
  return hooks === '1' || (hooks !== '0' && env['DEV'] === true);
}

export const COMPONENT_IDS_ENABLED = componentIdsEnabled(import.meta.env);

export const TEST_PROBES_ENABLED = COMPONENT_IDS_ENABLED;

export function componentId(name: TestOnlyMark): TestOnlyMark | undefined {
  return COMPONENT_IDS_ENABLED ? name : undefined;
}

export function componentDataAttrs(
  name: TestOnlyMark,
  incoming: ComponentDataSet | undefined
): ComponentDataAttrs {
  if (!COMPONENT_IDS_ENABLED) return dataAttrs(incoming);
  return { 'data-component': name, ...dataAttrs(incoming) };
}

export function dataAttrs(
  incoming: ComponentDataSet | undefined
): ComponentDataAttrs {
  if (incoming === undefined) return {};
  const out: ComponentDataAttrs = {};
  for (const [key, value] of Object.entries(incoming)) {
    out[`data-${key}`] = value;
  }
  return out;
}
