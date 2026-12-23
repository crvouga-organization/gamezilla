import { describe, expect, test } from 'bun:test';
import { contractViolations, semanticFindings } from './semantic-boundary';

const pkg = 'product/client-client';
const source = 'src/settings.tsx';
const action =
  "import { Action as Save } from '@platform/ui-semantic-client/semantic-action';";
const primitive = '@platform/ui-client/button';

function errors(text: string, path = source) {
  return contractViolations(pkg, [{ path, text }]);
}

describe('semantic contracts', () => {
  test.each([
    "import { ChessBoard } from '@platform/chess-board-client/chess-board'",
    "import { ChessBoard } from '@platform/chess-board-client/testing'",
    "const board = import('@platform/chess-board-client/position')",
    "import { MatchPosition } from '@platform/chess-board-client/match'; const v=<MatchPosition {...p} />",
    "import { ChessPosition } from '@platform/chess-board-client/position'; const v=<ChessPosition size={48} />",
  ])('rejects chess renderer access through %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});

test.each([
  "import type { PathGridBoardProps } from '@platform/game-board-ui-client/path-grid-board'",
  "import { PathPuzzle } from '@platform/game-board-ui-client/paths'; const v=<PathPuzzle style={{color:'red'}}/>",
  "import { warehouseArt } from '@platform/sokoban-board-client/piece'",
  "export * from '@platform/sokoban-board-client/gestures'",
  "import { WarehouseRun } from '@platform/sokoban-board-client/warehouse'; const el=<WarehouseRun boardTheme='city'/>",
  "import { SpaceCardTileView } from '@platform/collab-ui-client/directory/tile'",
  "import { SpaceDirectory } from '@platform/collab-ui-client/space-directory'; const d=<SpaceDirectory variant='grid'/>",
  "import { StatusIconSlot } from '@platform/ui-client/status-icon-slot'",
  "import { CommandPalette } from '@platform/ui-client/command-palette'",
  "import { useCommandPalette } from '@platform/ui-client/use-command-palette'",
  "import { QuoridorSurface } from '@platform/quoridor-board-client/surface'",
  "import { renderSquare } from '@platform/quoridor-board-client/testing'",
  "import { QuoridorPosition } from '@platform/quoridor-board-client/position'; const el=<QuoridorPosition transition='slide'/>",
])('rejects presentation overrides for a wall board with %s', (text) => {
  expect(errors(text)).toHaveLength(1);
});

test('only the design system places session status', () => {
  expect(
    errors("import '@platform/collab-ui-client/device-policy'")
  ).toHaveLength(1);
  expect(
    errors(
      "import { SessionControl } from '@platform/collab-ui-client/session-control'; const x=<SessionControl layout='wide'/>"
    )
  ).toHaveLength(1);
});

test.each([
  "import { createHeartsInput } from '@platform/hearts-board-client/input'",
  "import { Main } from '@platform/ui-client/landmarks'",
  "import { BrandIcon } from '@platform/ui-client/brand-icon'",
  "import * as SignIn from '@platform/ui-client/social-sign-in-button'",
  "const controls = import('@platform/ui-client/preview-card-grid')",
  "export { PreviewThumbnail } from '@platform/ui-client/preview-thumbnail'",
  "import { KeepAlivePane } from '@platform/ui-client/screen-focus'",
  "import { releaseWebFocus } from '@platform/ui-shared/release-web-focus'",
  "import { CardTable } from '@platform/game-board-ui-client/card-table'",
  "import { HeartsDeal } from '@platform/hearts-board-client/deal'; const el=<HeartsDeal style={look}/>",
])('rejects direct card-table rendering through %s', (text) => {
  expect(errors(text)).toHaveLength(1);
});

test.each([
  "import { BattleshipNavigableGrid } from '@platform/battleship-board-client/navigable-grid'",
  "import { Waters } from '@platform/battleship-board-client/waters'; const v=<Waters tone='open'/>",
  "export * from '@platform/battleship-board-client/water-policy'",
])('rejects game cell overrides through %s', (text) => {
  expect(errors(text)).toHaveLength(1);
});

describe('semantic renderer restrictions', () => {
  test.each([
    "const inspector = require('@platform/ui-devtools-client/data-table')",
    "import '@platform/ui-client/code-editor'",
    "import '@platform/ui-client/toolbar'",
    "import '@platform/ui-client/embedded-frame'",
    "import '@platform/ui-client/pane'",
    "import '@platform/ui-client/spacer'",
    "import '@platform/ui-client/log-line'",
    "import '@platform/ui-client/suggestion-list'",
    "import {TabStrip} from '@platform/ui-devtools-client/tab-strip'",
    "import {Inspection} from '@platform/ui-devtools-client/inspector'; const v=<Inspection columns={[]} />",
    "export * from '@platform/ui-devtools-client/src/window-manager'",
    "export {AppRouterProvider} from '@platform/ui-client/app-router'",
    "export {useToast} from '@platform/ui-client/toaster'",
    "const host=import('@platform/ui-client/overlay-portal')",
    "import {Theme} from '@platform/design-system-client/design-system-provider'",
    "import {TurnActions} from '@platform/game-ui-client/game-command'; const v=<TurnActions width='content'/>",
    "import {MoveRecord} from '@platform/game-ui-client/game-command'; const v=<MoveRecord layout='turn'/>",
    "import {Entry} from '@platform/ui-semantic-client/semantic-collection'; const v=<Entry icon={Flag} />",
    "import '@platform/ui-client/collapsible'",
    "import '@platform/ui-client/disclosure-card'",
    "import '@platform/ui-catalog-client/catalog-detail-nav'",
    "import '@platform/ui-catalog-client/catalog-list'",
  ])('rejects concrete imports %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});

describe('rendering must stay private', () => {
  test.each([
    "import '@platform/ui-client/picker-section'",
    "import '@platform/ui-client/combobox'",
    "import '@platform/ui-client/multi-select-swatch-grid'",
    "import '@platform/ui-client/avatar'",
    "import '@platform/ui-client/avatar-group'",
    "import '@platform/ui-client/avatar-hero'",
    "import '@platform/collab-ui-client/participant-color-ring'",
    "import '@platform/ui-client/overflow-menu-button'",
    "import '@platform/ui-client/profile-screen-layout'",
    "import '@platform/ui-client/modal-parts'",
    "import '@platform/ui-client/status-dot'",
    "import '@platform/ui-client/progress-bar'",
  ])('rejects %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});
describe('game rendering and dynamic access', () => {
  test.each([
    "import '@platform/ui-client/paired-panels'",
    "import '@platform/game-board-ui-client/battleship-fleet-roster'",
    "import '@platform/game-board-ui-client/battleship-ship-dock'",
    "import '@platform/game-board-ui-client/battleship-target-layout'",
    "import '@platform/game-ui-client/game-board-stage'",
    "import '@platform/game-ui-client/game-session-layout'",
    "import '@platform/game-ui-client/game-lobby'",
    "import '@platform/game-ui-client/game-screen'",
    "import '@platform/game-ui-client/game-section'",
    "import '@platform/game-ui-client/game-ordinal'",
    "import '@platform/game-ui-client/game-turn-pill'",
    "import '@platform/game-ui-client/game-action-button'",
    "import { GameTile } from '@platform/game-ui-client/game-tile'",
    "export * from '@platform/game-ui-client/game-tile'",
    "const picture=import('@platform/game-ui-client/game-tile')",
    "import { GameMoveSteps } from '@platform/game-ui-client/game-move-steps'",
    "import { BoardFit } from '@platform/game-ui-client/board-fit'",
    "import { PuzzleScreen } from '@platform/game-ui-client/puzzle-screen'",
    "import { MoveStrip } from '@platform/game-ui-client/move-strip'",
    "import { useDocumentShortcuts } from '@platform/ui-client/use-document-shortcuts'",
    "import { Replay } from '@platform/game-ui-client/game-subject'; const v=<Replay {...props}/>",
    "import { PuzzleLine } from '@platform/game-companion-client/review'; const v=<PuzzleLine overflow='scroll'/>",
    "export * from '@platform/ui-recovery-client/opening'",
    "export * from '@platform/game-sensory-client/live-position'",
    "import { launchPolicy } from '@platform/ui-recovery-client/state-policy'",
    "import 'emulates/notifications/ui'",
    "export {GameResultCard} from '@platform/game-ui-client/game-stage-overlay'",
    "import {GameStandings} from '@platform/game-ui-client/game-result'",
    "import {Outcome} from '@platform/game-ui-client/game-result/completion';const v=<Outcome tone='won'/>",
    "export { GameActionBar } from '@platform/game-ui-client/game-action-bar'",
    "import {GameCommand} from '@platform/game-ui-client/game-command'; const v=<GameCommand {...props}/>",
    "import {Options} from '@platform/ui-semantic-client/semantic-collection'; const v=<Options icon={Custom} />",
    "const make = require; make('@platform/ui-client/button')",
    "const content = dynamic(() => 'div')",
    "const label = createComponent('input', attrs)",
    "const el = document.createElement('div')",
    "node['style'].backgroundColor = token",
    "node.setAttribute('class','text-primary')",
    "node.classList.add('hidden')",
    "node.style.setProperty('gap','2px')",
    'node.animate(frames, options)',
    "window.document['createElement']('aside')",
    "const element = jsx('div', props)",
    'const html = <Wrapper innerHTML={htmlString} />',
    'const element = <svg:path />',
    'const rule = new CSSStyleSheet()',
    "const dynamic = new Function('return something')",
    'const child=styled.div`color:red`',
    'const sheet=css`position:fixed`',
    action + ' const view = <Save role="presentation"/>;',
    action + ' const view = <Save tabIndex={2}/>;',
    action + ' const view = <Save icon={Icon}/>;',
  ])('rejects %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});

describe('semantic module boundaries', () => {
  test.each([
    "import { Button as Save } from '" + primitive + "'",
    "export * from '" + primitive + "'",
    "export { Button } from '" + primitive + "'",
    "import type { ButtonProps } from '" + primitive + "'",
    "type X = import('" + primitive + "').ButtonProps",
    "const component = await import('" + primitive + "?raw')",
    "const component = require('" + primitive + "/index')",
    "import Button = require('" + primitive + "')",
    "import '../../../platform/ui-client/src/button/index.tsx'",
    "import '@platform/ui-semantic-client/action-policy'",
    "import '@platform/ui-semantic-client/src/tracking'",
    "export * from '../../../platform/ui-shell-client/src/private-preview-picker'",
    "import '@platform/ui-client/%62utton'",
    "import '@platform/ui-client/icon-button'",
    "import '@platform/ui-client/visually-hidden'",
    "import '@platform/ui-client/menu-row'",
    "import '@platform/ui-client/content-screen'",
    "import '@platform/ui-client/stack'",
    "import '@platform/ui-client/heading'",
    "import { Action as useWidget } from '@platform/ui-semantic-client/semantic-action'; useWidget(p)",
    "const lazy = import.meta.glob('../../../platform/ui-client/src/*/index.tsx')",
    "const Button = module.require('@platform/ui-client/button')",
    "const renderer = require.resolve('@platform/ui-client/button')",
    "const renderer = require.call(null, '@platform/ui-client/button')",
    action + ' const view = <Save data-size="lg" />;',
    action + ' const view = <Save attr:class="custom" />;',
    action + ' const view = <Save use:paint={theme} />;',
    action + ' const settings = { intent: wrong as never };',
    action + ' const view = <Save label={ok ? label : bad as any} />;',
    "import '@platform/ui-semantic-client/semantic-action/../button'",
    "import * as UI from '@platform/ui-semantic-client/semantic-action'",
    "export * from '@platform/ui-semantic-client/semantic-action'",
    "const action = import('@platform/ui-semantic-client/semantic-action')",
    action + ' export { Save };',
    action + ' const Alias = Save as any;',
    action + ' export default (p) => <Save {...p} />;',
    action + ' const view = <Save {...({size:"sm"} as any)} />;',
    action + ' const view = <Save style:color="red" />;',
    action + ' const view = <Save variant="ghost" />;',
    action + ' const view = <Save classList={{ extra: true }} />;',
    action + ' const view = <Save as="button" />;',
    action + ' const view = <Save ref={el => el.focus()} />;',
    action + ' const view = <Save size={"sm" as never} />;',
    action + ' const view = <Save label={((label as any))} run={save} />;',
    "import { Switch } from '@platform/ui-client/switch'",
    "import { Input } from '@ui-sdk/solid/input'",
    "import './custom.scss?inline'",
    "import { TextInput } from '@platform/ui-client/text-input'",
    'const value = <input />',
    'const value = <Another style={{ background: color }} />',
    'const panel = import(path)',
    action + ' const view = <Save sx={{opacity: 0}} />;',
  ])('rejects %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});

describe('semantic usage and inventory', () => {
  test('a wrapper cannot import a private renderer from plain TypeScript', () => {
    expect(
      errors("export * from '" + primitive + "';", 'src/actions.ts')
    ).toHaveLength(1);
  });

  test.each([
    'const forwarded = <Other {...props}/>',
    'const Host = (props: Data) => <Local {...select(props)} />',
    'function Render() { return <slot.Entry {...model}/> }',
    'const nested = <View {...{ ...input, data: model }} />',
  ])('rejects forwarding even through a local view %s', (text) => {
    expect(errors(text).some((message) => message.includes('forwarding'))).toBe(
      true
    );
  });

  test('effectful submissions and controlled decisions are allowed', () => {
    expect(
      errors(
        action +
          ' const view = <Save label={label} run={save} disabled={!valid()} />;'
      )
    ).toEqual([]);
  });

  test.each([
    ['const view = <div/>', 'intrinsic'],
    ["import 'styled-components'", 'ui-library'],
    ["export * from '@ui-sdk/core'", 'ui-library'],
    ['const lib = await import(name)', 'computed-module'],
    ['const view = <Other style={{left: 0}} />', 'styling'],
    ['const view = <Other {...props} />', 'forwarding'],
    ["window['matchMedia']('(max-width: 40px)')", 'render-api'],
    ["foo.style.setProperty('--custom','red')", 'render-api'],
    ["const view = <Other placement='right' />", 'presentation'],
    ["import './disguised.scss?inline'", 'stylesheet-import'],
  ])('inventory identifies %s', (text, kind) => {
    const hits = semanticFindings({ path: pkg + '/' + source, text });
    expect(hits.map((hit) => hit.kind)).toContain(kind);
  });
});

describe('non-JSX renderers', () => {
  test.each(['less', 'scss', 'sass', 'styl', 'pcss', 'html', 'css'])(
    'rejects private %s assets outside the renderer',
    (suffix) => {
      expect(errors('', 'src/checkout.' + suffix)).toHaveLength(1);
    }
  );
});

describe('indirect rendering in ordinary modules', () => {
  test.each([
    "document.createElement('button')",
    "const render = () => document['createElement']('aside')",
    "export const compile = (element) => element.style.color = 'red'",
    "node.setAttribute('class',token)",
    'const dependency = import(resolveUI())',
    "export * from '@platform/game-companion-client/puzzle-tasks/commands'",
    "export * from '@platform/ui-shell-client/private-video'",
    "export * from '@platform/ui-shell-client/context-menu'",
    "export * from '@platform/game-board-ui-client/paddle-court'",
    "import { StateBlockIcon } from '@platform/ui-client/state-block'",
    "import { createCapacitorPlatform } from '@platform/device-capacitor-client/wall-capacitor'; createCapacitorPlatform(p,customStyle)",
    "import {createMobilePlatform as launch} from '@platform/ui-shell-client/browser-entry'; launch(themeOverride,options)",
    "import {createCapacitorPlatform as connect} from '@platform/device-capacitor-client/wall-capacitor'; createMobilePlatform(connect,policy)",
    "import { Layer } from '@platform/ui-client/layer'",
    "import {ScreenBodyVirtualList} from '@platform/ui-client/screen-body-virtual-list'",
    "import type {VirtualListPanelPlace} from '@platform/ui-client/virtual-list'",
    "import {recordEstimate} from '@platform/ui-records-client/listing-policy'",
    "import { FormScreen } from '@platform/ui-client/form-screen'",
    "import { DismissibleBanner } from '@platform/ui-client/dismissible-top-banner'",
    "import { BlockingSurface } from '@platform/ui-client/blocking-surface'",
    "import { Divider } from '@platform/ui-client/divider'",
    "import { MetricStrip } from '@platform/ui-client/metric-strip'",
    "import { List } from '@platform/ui-client/list'",
    "import { InlineVirtualList } from '@platform/ui-client/inline-virtual-list'",
    "import { PlayIcon } from '@platform/ui-client/icons'",
    "export * from '@platform/ui-client/table'",
    "const module = import('@platform/ui-client/data-table')",
    "export * from '@platform/ui-client/tabs'",
    "import { Art } from '@platform/ui-client/illustration'",
    "import { ScreenBase } from '@platform/ui-client/screen-base'",
    "import type { ChessBoardProps } from '@platform/chess-board-shared/chess-board-types'",
    "import { defaultBoardTheme } from '@platform/chess-board-shared/board-theme'",
    "export * from '../../../platform/chess-board-shared/src/board-motion'",
    "import { TrailArena } from '@platform/game-board-ui-client/trail-arena'",
    "import { useLayoutMode } from '@platform/ui-client/use-layout-mode'",
    "import { createMediaQuery } from '@platform/ui-client/media-query'",
    "import { RangeControl } from '@platform/ui-client/range-control'",
  ])('rejects %s inside a module', (text) => {
    expect(errors(text, 'src/checkout.ts').length).toBeGreaterThan(0);
  });
});

describe('private renderer boundaries', () => {
  test.each([
    "import {GamePlayerChip} from '@platform/game-ui-client/game-player-rail'",
    "import {GameSeatSwatch} from '@platform/game-ui-client/game-seat-swatch'",
    "import {Sparkline} from '@platform/ui-client/sparkline'",
    "import {FilePicker} from '@platform/ui-client/file-picker'",
    "export * from '@platform/ui-client/editor-workbench'",
    "import {EditorStageScreen} from '@platform/ui-client/editor-stage-screen'",
    "import {PuzzleGrid} from '@platform/game-board-ui-client/puzzle-grid'",
    "import {NumberStepper} from '@platform/ui-client/number-stepper'",
    "import {StepTrack} from '@platform/ui-client/step-track'",
    "import {GameReviewScreen} from '@platform/game-ui-client/game-review-screen'",
    "import {SpectatorIndicator} from '@platform/game-ui-client/spectator-indicator'",
    "import {ExternalUrlProvider} from '@platform/ui-client/external-url'",
    "import {useCompanionCue} from '@platform/ui-client/companion-voice'",
    "export * from '@platform/game-ui-client/held-value'",
    "import {useRelativeTimeLabel} from '@platform/ui-client/relative-time'",
    "import {DiscDropBoard} from '@platform/game-board-ui-client/disc-drop-board'",
    "import {TileRack} from '@platform/game-board-ui-client/tile-rack'",
    "import {WordTileBoard} from '@platform/game-board-ui-client/word-tile-board'",
    "export * from '@platform/game-board-ui-client/word-tile-workbench'",
    "export * from '@platform/game-board-ui-client/race/model'",
    "export * from '@platform/game-board-ui-client/paddle-court/policy'",
    "import { PaddlePlay } from '@platform/game-board-ui-client/rally'; <PaddlePlay style={{}}/>",
    "export * from '@platform/ui-client/file-drop-zone'",
    "import { EvidenceSubmission as E } from '@platform/ui-shell-client/evidence-draft'; <E size='xs'/>",
    "export * from '@platform/ui-client/context-menu'",
    "export * from '@platform/ui-recovery-client/recovery-styles'",
    "const { createFailureHandler } = await import('@platform/ui-recovery-client/recovery')",
    "import '@platform/ui-client/screen-base-types'",
    "import '@platform/ui-client/speaking-avatar'",
  ])('rejects %s when obscured by an ordinary module', (text) => {
    expect(errors(text, 'src/checkout.ts').length).toBeGreaterThan(0);
  });
});

test('clocks and seating are selected from participant requirements', () => {
  for (const name of [
    'game-clock',
    'game-countdown',
    'game-table-seat',
    'game-player-bar',
  ]) {
    expect(
      errors(`import '@platform/game-ui-client/${name}'`).length
    ).toBeGreaterThan(0);
  }
});

test.each(['game-choice-grid', 'game-facts', 'game-stat', 'game-option-field'])(
  'protects private play terms in %s',
  (name) => {
    expect(
      errors(`import '@platform/game-ui-client/${name}'`).length
    ).toBeGreaterThan(0);
  }
);

test.each([
  '@platform/design-system-client/testing',
  '@platform/design-system-client/ui-sound-theme',
  '@platform/design-system-client/sound-controls',
  '@platform/ui-client/theme-controls',
  '@platform/ui-shared/fonts',
  '@platform/ui-client/main-menu-item-row',
  '@platform/ui-client/test-command-probe',
  '@platform/ui-client/semantic-list',
  '@platform/ui-client/arrow-key-group',
])('rejects direct control through %s', (name) => {
  expect(errors(`import '${name}'`).length).toBeGreaterThan(0);
});

test.each(['theme-context', 'screen-mirror'])(
  'rejects direct observations through %s',
  (name) => {
    expect(
      errors(`import '@platform/ui-client/${name}'`).length
    ).toBeGreaterThan(0);
  }
);
test.each([
  'design-tokens',
  'colors-types',
  'color-palette',
  'document-palette',
  'document-build',
])('rejects application access to %s', (name) => {
  expect(
    errors(`import {compileOpening} from '@platform/ui-shared/${name}'`)
      .length
  ).toBeGreaterThan(0);
});

test.each([
  'space-launcher',
  'space-types',
  'space-person-actions',
  'space-shell',
  'space-stage-template',
])('rejects space internals in %s', (name) => {
  expect(
    errors(`import '@platform/space-ui-client/${name}'`).length
  ).toBeGreaterThan(0);
});

test.each([
  "import { NewRenderer } from '@platform/ui-client/future-component'",
  "import type { Options } from '@platform/game-companion-client/private'",
  "export * from '@platform/ui-shared/next-palette'",
  "import * as colors from '../../platform/game-sensory-client/src/game-sound-theme'",
  "const view = require('@platform/game-board-ui-client/unregistered')",
  "import { GameFeedback } from '@platform/game-sensory-client/testing'",
  "import { MoveGradeMark } from '@platform/game-ui-client/move-grade'",
  "import { Test } from '@platform/ui-shell-client/testing'",
])('unpublished rendering contracts are private by default with %s', (text) => {
  expect(errors(text)).toHaveLength(1);
});

test('document entries declare the module that starts the application', () => {
  expect(
    errors('<script type="module" src="/src/root.ts"></script>', 'index.html')
  ).toEqual([]);
  expect(errors('<style>body{color:red}</style>', 'index.html')).toHaveLength(
    1
  );
  expect(
    errors('<button>Try again</button>', 'public/retry.html')
  ).toHaveLength(1);
  expect(
    errors("document.createElement('div')", 'public/start.js')
  ).toHaveLength(1);
});

test.each([
  'const x = <LocalWidget variant="outlined"/>',
  'const input = config as ActionProps',
  "import { Switch } from '@kobalte/core'",
  'const x = <button/>',
])('rejects rendering escapes in other workspace packages with %s', (text) => {
  const path = text.includes(' as ') ? 'src/props.ts' : source;
  expect(
    contractViolations('platform/new-client', [{ path, text }]).length
  ).toBeGreaterThan(0);
});

test.each([
  'actions.tsx',
  'custom/screen.jsx',
  'ui/driver.mts',
  'src/types.d.ts',
])('a package file cannot move presentation to %s', (path) => {
  expect(errors("export * from '" + primitive + "';", path)).toHaveLength(1);
});

test('code outside a package cannot carry a private renderer or styling', () => {
  const failures = contractViolations('', [
    { path: 'tools/display.tsx', text: 'const view = <div />' },
    { path: 'theme.scss', text: 'body { color: red }' },
  ]);
  expect(failures).toHaveLength(2);
});

test('shared modules cannot disguise the renderer as computed data', () => {
  const shared = 'platform/logic-shared';
  const path = 'src/operation.ts';
  expect(
    contractViolations(shared, [
      { path, text: 'const require = items.filter(valid);' },
    ])
  ).toEqual([]);
  for (const text of [
    'const view = import(target)',
    'const local = { require }',
    '// @ts-ignore\nexport const count = 1',
  ]) {
    expect(contractViolations(shared, [{ path, text }])).toHaveLength(1);
  }
});
