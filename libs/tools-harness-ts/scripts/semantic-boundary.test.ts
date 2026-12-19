import { describe, expect, test } from 'bun:test';
import { contractViolations, semanticFindings } from './semantic-boundary';

const pkg = 'libs/client-client-ts';
const source = 'src/settings.tsx';
const action =
  "import { Action as Save } from '@pkgs/ui-semantic-client-ts/semantic-action';";
const primitive = '@pkgs/ui-root-client-ts/button';

function errors(text: string, path = source) {
  return contractViolations(pkg, [{ path, text }]);
}

describe('semantic contracts', () => {
  test.each([
    "import { ChessBoard } from '@pkgs/chess-board-root-client-ts/chess-board'",
    "import { ChessBoard } from '@pkgs/chess-board-root-client-ts/testing'",
    "const board = import('@pkgs/chess-board-root-client-ts/position')",
    "import { MatchPosition } from '@pkgs/chess-board-root-client-ts/match'; const v=<MatchPosition {...p} />",
    "import { ChessPosition } from '@pkgs/chess-board-root-client-ts/position'; const v=<ChessPosition size={48} />",
  ])('rejects chess renderer access through %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});

test.each([
  "import type { PathGridBoardProps } from '@pkgs/game-board-ui-client-ts/path-grid-board'",
  "import { PathPuzzle } from '@pkgs/game-board-ui-client-ts/paths'; const v=<PathPuzzle style={{color:'red'}}/>",
  "import { warehouseArt } from '@pkgs/sokoban-board-client-ts/piece'",
  "export * from '@pkgs/sokoban-board-client-ts/gestures'",
  "import { WarehouseRun } from '@pkgs/sokoban-board-client-ts/warehouse'; const el=<WarehouseRun boardTheme='city'/>",
  "import { SpaceCardTileView } from '@pkgs/collab-ui-client-ts/directory/tile'",
  "import { SpaceDirectory } from '@pkgs/collab-ui-client-ts/space-directory'; const d=<SpaceDirectory variant='grid'/>",
  "import { StatusIconSlot } from '@pkgs/ui-root-client-ts/status-icon-slot'",
  "import { CommandPalette } from '@pkgs/ui-root-client-ts/command-palette'",
  "import { useCommandPalette } from '@pkgs/ui-root-client-ts/use-command-palette'",
  "import { QuoridorSurface } from '@pkgs/quoridor-board-client-ts/surface'",
  "import { renderSquare } from '@pkgs/quoridor-board-client-ts/testing'",
  "import { QuoridorPosition } from '@pkgs/quoridor-board-client-ts/position'; const el=<QuoridorPosition transition='slide'/>",
])('rejects presentation overrides for a wall board with %s', (text) => {
  expect(errors(text)).toHaveLength(1);
});

test('only the design system places session status', () => {
  expect(
    errors("import '@pkgs/collab-ui-client-ts/device-policy'")
  ).toHaveLength(1);
  expect(
    errors(
      "import { SessionControl } from '@pkgs/collab-ui-client-ts/session-control'; const x=<SessionControl layout='wide'/>"
    )
  ).toHaveLength(1);
});

test.each([
  "import { createHeartsInput } from '@pkgs/hearts-board-client-ts/input'",
  "import { Main } from '@pkgs/ui-root-client-ts/landmarks'",
  "import { BrandIcon } from '@pkgs/ui-root-client-ts/brand-icon'",
  "import * as SignIn from '@pkgs/ui-root-client-ts/social-sign-in-button'",
  "const controls = import('@pkgs/ui-root-client-ts/preview-card-grid')",
  "export { PreviewThumbnail } from '@pkgs/ui-root-client-ts/preview-thumbnail'",
  "import { KeepAlivePane } from '@pkgs/ui-root-client-ts/screen-focus'",
  "import { releaseWebFocus } from '@pkgs/ui-root-shared-ts/release-web-focus'",
  "import { CardTable } from '@pkgs/game-board-ui-client-ts/card-table'",
  "import { HeartsDeal } from '@pkgs/hearts-board-client-ts/deal'; const el=<HeartsDeal style={look}/>",
])('rejects direct card-table rendering through %s', (text) => {
  expect(errors(text)).toHaveLength(1);
});

test.each([
  "import { BattleshipNavigableGrid } from '@pkgs/battleship-board-client-ts/navigable-grid'",
  "import { Waters } from '@pkgs/battleship-board-client-ts/waters'; const v=<Waters tone='open'/>",
  "export * from '@pkgs/battleship-board-client-ts/water-policy'",
])('rejects game cell overrides through %s', (text) => {
  expect(errors(text)).toHaveLength(1);
});

describe('semantic renderer restrictions', () => {
  test.each([
    "const inspector = require('@pkgs/ui-devtools-client-ts/data-table')",
    "import '@pkgs/ui-root-client-ts/code-editor'",
    "import '@pkgs/ui-root-client-ts/toolbar'",
    "import '@pkgs/ui-root-client-ts/embedded-frame'",
    "import '@pkgs/ui-root-client-ts/pane'",
    "import '@pkgs/ui-root-client-ts/spacer'",
    "import '@pkgs/ui-root-client-ts/log-line'",
    "import '@pkgs/ui-root-client-ts/suggestion-list'",
    "import {TabStrip} from '@pkgs/ui-devtools-client-ts/tab-strip'",
    "import {Inspection} from '@pkgs/ui-devtools-client-ts/inspector'; const v=<Inspection columns={[]} />",
    "export * from '@pkgs/ui-devtools-client-ts/src/window-manager'",
    "export {AppRouterProvider} from '@pkgs/ui-root-client-ts/app-router'",
    "export {useToast} from '@pkgs/ui-root-client-ts/toaster'",
    "const host=import('@pkgs/ui-root-client-ts/overlay-portal')",
    "import {Theme} from '@pkgs/design-system-client-ts/design-system-provider'",
    "import {TurnActions} from '@pkgs/game-ui-client-ts/game-command'; const v=<TurnActions width='content'/>",
    "import {MoveRecord} from '@pkgs/game-ui-client-ts/game-command'; const v=<MoveRecord layout='turn'/>",
    "import {Entry} from '@pkgs/ui-semantic-client-ts/semantic-collection'; const v=<Entry icon={Flag} />",
    "import '@pkgs/ui-root-client-ts/collapsible'",
    "import '@pkgs/ui-root-client-ts/disclosure-card'",
    "import '@pkgs/ui-catalog-client-ts/catalog-detail-nav'",
    "import '@pkgs/ui-catalog-client-ts/catalog-list'",
  ])('rejects concrete imports %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});

describe('rendering must stay private', () => {
  test.each([
    "import '@pkgs/ui-root-client-ts/picker-section'",
    "import '@pkgs/ui-root-client-ts/combobox'",
    "import '@pkgs/ui-root-client-ts/multi-select-swatch-grid'",
    "import '@pkgs/ui-root-client-ts/avatar'",
    "import '@pkgs/ui-root-client-ts/avatar-group'",
    "import '@pkgs/ui-root-client-ts/avatar-hero'",
    "import '@pkgs/collab-ui-client-ts/participant-color-ring'",
    "import '@pkgs/ui-root-client-ts/overflow-menu-button'",
    "import '@pkgs/ui-root-client-ts/profile-screen-layout'",
    "import '@pkgs/ui-root-client-ts/modal-parts'",
    "import '@pkgs/ui-root-client-ts/status-dot'",
    "import '@pkgs/ui-root-client-ts/progress-bar'",
  ])('rejects %s', (text) => {
    expect(errors(text).length).toBeGreaterThan(0);
  });
});
describe('game rendering and dynamic access', () => {
  test.each([
    "import '@pkgs/ui-root-client-ts/paired-panels'",
    "import '@pkgs/game-board-ui-client-ts/battleship-fleet-roster'",
    "import '@pkgs/game-board-ui-client-ts/battleship-ship-dock'",
    "import '@pkgs/game-board-ui-client-ts/battleship-target-layout'",
    "import '@pkgs/game-ui-client-ts/game-board-stage'",
    "import '@pkgs/game-ui-client-ts/game-session-layout'",
    "import '@pkgs/game-ui-client-ts/game-lobby'",
    "import '@pkgs/game-ui-client-ts/game-screen'",
    "import '@pkgs/game-ui-client-ts/game-section'",
    "import '@pkgs/game-ui-client-ts/game-ordinal'",
    "import '@pkgs/game-ui-client-ts/game-turn-pill'",
    "import '@pkgs/game-ui-client-ts/game-action-button'",
    "import { GameTile } from '@pkgs/game-ui-client-ts/game-tile'",
    "export * from '@pkgs/game-ui-client-ts/game-tile'",
    "const picture=import('@pkgs/game-ui-client-ts/game-tile')",
    "import { GameMoveSteps } from '@pkgs/game-ui-client-ts/game-move-steps'",
    "import { BoardFit } from '@pkgs/game-ui-client-ts/board-fit'",
    "import { PuzzleScreen } from '@pkgs/game-ui-client-ts/puzzle-screen'",
    "import { MoveStrip } from '@pkgs/game-ui-client-ts/move-strip'",
    "import { useDocumentShortcuts } from '@pkgs/ui-root-client-ts/use-document-shortcuts'",
    "import { Replay } from '@pkgs/game-ui-client-ts/game-subject'; const v=<Replay {...props}/>",
    "import { PuzzleLine } from '@pkgs/game-companion-client-ts/review'; const v=<PuzzleLine overflow='scroll'/>",
    "export * from '@pkgs/ui-recovery-client-ts/opening'",
    "export * from '@pkgs/game-sensory-client-ts/live-position'",
    "import { launchPolicy } from '@pkgs/ui-recovery-client-ts/state-policy'",
    "import 'emulates/notifications/ui'",
    "export {GameResultCard} from '@pkgs/game-ui-client-ts/game-stage-overlay'",
    "import {GameStandings} from '@pkgs/game-ui-client-ts/game-result'",
    "import {Outcome} from '@pkgs/game-ui-client-ts/game-result/completion';const v=<Outcome tone='won'/>",
    "export { GameActionBar } from '@pkgs/game-ui-client-ts/game-action-bar'",
    "import {GameCommand} from '@pkgs/game-ui-client-ts/game-command'; const v=<GameCommand {...props}/>",
    "import {Options} from '@pkgs/ui-semantic-client-ts/semantic-collection'; const v=<Options icon={Custom} />",
    "const make = require; make('@pkgs/ui-root-client-ts/button')",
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
    "import '../../../pkgs/ui-root-client-ts/src/button/index.tsx'",
    "import '@pkgs/ui-semantic-client-ts/action-policy'",
    "import '@pkgs/ui-semantic-client-ts/src/tracking'",
    "export * from '../../../pkgs/ui-shell-client-ts/src/private-preview-picker'",
    "import '@pkgs/ui-root-client-ts/%62utton'",
    "import '@pkgs/ui-root-client-ts/icon-button'",
    "import '@pkgs/ui-root-client-ts/visually-hidden'",
    "import '@pkgs/ui-root-client-ts/menu-row'",
    "import '@pkgs/ui-root-client-ts/content-screen'",
    "import '@pkgs/ui-root-client-ts/stack'",
    "import '@pkgs/ui-root-client-ts/heading'",
    "import { Action as useWidget } from '@pkgs/ui-semantic-client-ts/semantic-action'; useWidget(p)",
    "const lazy = import.meta.glob('../../../pkgs/ui-root-client-ts/src/*/index.tsx')",
    "const Button = module.require('@pkgs/ui-root-client-ts/button')",
    "const renderer = require.resolve('@pkgs/ui-root-client-ts/button')",
    "const renderer = require.call(null, '@pkgs/ui-root-client-ts/button')",
    action + ' const view = <Save data-size="lg" />;',
    action + ' const view = <Save attr:class="custom" />;',
    action + ' const view = <Save use:paint={theme} />;',
    action + ' const settings = { intent: wrong as never };',
    action + ' const view = <Save label={ok ? label : bad as any} />;',
    "import '@pkgs/ui-semantic-client-ts/semantic-action/../button'",
    "import * as UI from '@pkgs/ui-semantic-client-ts/semantic-action'",
    "export * from '@pkgs/ui-semantic-client-ts/semantic-action'",
    "const action = import('@pkgs/ui-semantic-client-ts/semantic-action')",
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
    "import { Switch } from '@pkgs/ui-root-client-ts/switch'",
    "import { Input } from '@ui-sdk/solid/input'",
    "import './custom.scss?inline'",
    "import { TextInput } from '@pkgs/ui-root-client-ts/text-input'",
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
    "export * from '@pkgs/game-companion-client-ts/puzzle-tasks/commands'",
    "export * from '@pkgs/ui-shell-client-ts/private-video'",
    "export * from '@pkgs/ui-shell-client-ts/context-menu'",
    "export * from '@pkgs/game-board-ui-client-ts/paddle-court'",
    "import { StateBlockIcon } from '@pkgs/ui-root-client-ts/state-block'",
    "import { createCapacitorPlatform } from '@pkgs/device-capacitor-client-ts/wall-capacitor'; createCapacitorPlatform(p,customStyle)",
    "import {createMobilePlatform as launch} from '@pkgs/ui-shell-client-ts/browser-entry'; launch(themeOverride,options)",
    "import {createCapacitorPlatform as connect} from '@pkgs/device-capacitor-client-ts/wall-capacitor'; createMobilePlatform(connect,policy)",
    "import { Layer } from '@pkgs/ui-root-client-ts/layer'",
    "import {ScreenBodyVirtualList} from '@pkgs/ui-root-client-ts/screen-body-virtual-list'",
    "import type {VirtualListPanelPlace} from '@pkgs/ui-root-client-ts/virtual-list'",
    "import {recordEstimate} from '@pkgs/ui-records-client-ts/listing-policy'",
    "import { FormScreen } from '@pkgs/ui-root-client-ts/form-screen'",
    "import { DismissibleBanner } from '@pkgs/ui-root-client-ts/dismissible-top-banner'",
    "import { BlockingSurface } from '@pkgs/ui-root-client-ts/blocking-surface'",
    "import { Divider } from '@pkgs/ui-root-client-ts/divider'",
    "import { MetricStrip } from '@pkgs/ui-root-client-ts/metric-strip'",
    "import { List } from '@pkgs/ui-root-client-ts/list'",
    "import { InlineVirtualList } from '@pkgs/ui-root-client-ts/inline-virtual-list'",
    "import { PlayIcon } from '@pkgs/ui-root-client-ts/icons'",
    "export * from '@pkgs/ui-root-client-ts/table'",
    "const module = import('@pkgs/ui-root-client-ts/data-table')",
    "export * from '@pkgs/ui-root-client-ts/tabs'",
    "import { Art } from '@pkgs/ui-root-client-ts/illustration'",
    "import { ScreenBase } from '@pkgs/ui-root-client-ts/screen-base'",
    "import type { ChessBoardProps } from '@pkgs/chess-board-root-shared-ts/chess-board-types'",
    "import { defaultBoardTheme } from '@pkgs/chess-board-root-shared-ts/board-theme'",
    "export * from '../../../pkgs/chess-board-root-shared-ts/src/board-motion'",
    "import { TrailArena } from '@pkgs/game-board-ui-client-ts/trail-arena'",
    "import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode'",
    "import { createMediaQuery } from '@pkgs/ui-root-client-ts/media-query'",
    "import { RangeControl } from '@pkgs/ui-root-client-ts/range-control'",
  ])('rejects %s inside a module', (text) => {
    expect(errors(text, 'src/checkout.ts').length).toBeGreaterThan(0);
  });
});

describe('private renderer boundaries', () => {
  test.each([
    "import {GamePlayerChip} from '@pkgs/game-ui-client-ts/game-player-rail'",
    "import {GameSeatSwatch} from '@pkgs/game-ui-client-ts/game-seat-swatch'",
    "import {Sparkline} from '@pkgs/ui-root-client-ts/sparkline'",
    "import {FilePicker} from '@pkgs/ui-root-client-ts/file-picker'",
    "export * from '@pkgs/ui-root-client-ts/editor-workbench'",
    "import {EditorStageScreen} from '@pkgs/ui-root-client-ts/editor-stage-screen'",
    "import {PuzzleGrid} from '@pkgs/game-board-ui-client-ts/puzzle-grid'",
    "import {NumberStepper} from '@pkgs/ui-root-client-ts/number-stepper'",
    "import {StepTrack} from '@pkgs/ui-root-client-ts/step-track'",
    "import {GameReviewScreen} from '@pkgs/game-ui-client-ts/game-review-screen'",
    "import {SpectatorIndicator} from '@pkgs/game-ui-client-ts/spectator-indicator'",
    "import {ExternalUrlProvider} from '@pkgs/ui-root-client-ts/external-url'",
    "import {useCompanionCue} from '@pkgs/ui-root-client-ts/companion-voice'",
    "export * from '@pkgs/game-ui-client-ts/held-value'",
    "import {useRelativeTimeLabel} from '@pkgs/ui-root-client-ts/relative-time'",
    "import {DiscDropBoard} from '@pkgs/game-board-ui-client-ts/disc-drop-board'",
    "import {TileRack} from '@pkgs/game-board-ui-client-ts/tile-rack'",
    "import {WordTileBoard} from '@pkgs/game-board-ui-client-ts/word-tile-board'",
    "export * from '@pkgs/game-board-ui-client-ts/word-tile-workbench'",
    "export * from '@pkgs/game-board-ui-client-ts/race/model'",
    "export * from '@pkgs/game-board-ui-client-ts/paddle-court/policy'",
    "import { PaddlePlay } from '@pkgs/game-board-ui-client-ts/rally'; <PaddlePlay style={{}}/>",
    "export * from '@pkgs/ui-root-client-ts/file-drop-zone'",
    "import { EvidenceSubmission as E } from '@pkgs/ui-shell-client-ts/evidence-draft'; <E size='xs'/>",
    "export * from '@pkgs/ui-root-client-ts/context-menu'",
    "export * from '@pkgs/ui-recovery-client-ts/recovery-styles'",
    "const { createFailureHandler } = await import('@pkgs/ui-recovery-client-ts/recovery')",
    "import '@pkgs/ui-root-client-ts/screen-base-types'",
    "import '@pkgs/ui-root-client-ts/speaking-avatar'",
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
      errors(`import '@pkgs/game-ui-client-ts/${name}'`).length
    ).toBeGreaterThan(0);
  }
});

test.each(['game-choice-grid', 'game-facts', 'game-stat', 'game-option-field'])(
  'protects private play terms in %s',
  (name) => {
    expect(
      errors(`import '@pkgs/game-ui-client-ts/${name}'`).length
    ).toBeGreaterThan(0);
  }
);

test.each([
  '@pkgs/design-system-client-ts/testing',
  '@pkgs/design-system-client-ts/ui-sound-theme',
  '@pkgs/design-system-client-ts/sound-controls',
  '@pkgs/ui-root-client-ts/theme-controls',
  '@pkgs/ui-root-shared-ts/fonts',
  '@pkgs/ui-root-client-ts/main-menu-item-row',
  '@pkgs/ui-root-client-ts/test-command-probe',
  '@pkgs/ui-root-client-ts/semantic-list',
  '@pkgs/ui-root-client-ts/arrow-key-group',
])('rejects direct control through %s', (name) => {
  expect(errors(`import '${name}'`).length).toBeGreaterThan(0);
});

test.each(['theme-context', 'screen-mirror'])(
  'rejects direct observations through %s',
  (name) => {
    expect(
      errors(`import '@pkgs/ui-root-client-ts/${name}'`).length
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
    errors(`import {compileOpening} from '@pkgs/ui-root-shared-ts/${name}'`)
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
    errors(`import '@pkgs/space-ui-client-ts/${name}'`).length
  ).toBeGreaterThan(0);
});

test.each([
  "import { NewRenderer } from '@pkgs/ui-root-client-ts/future-component'",
  "import type { Options } from '@pkgs/game-companion-client-ts/private'",
  "export * from '@pkgs/ui-root-shared-ts/next-palette'",
  "import * as colors from '../../pkgs/game-sensory-client-ts/src/game-sound-theme'",
  "const view = require('@pkgs/game-board-ui-client-ts/unregistered')",
  "import { GameFeedback } from '@pkgs/game-sensory-client-ts/testing'",
  "import { MoveGradeMark } from '@pkgs/game-ui-client-ts/move-grade'",
  "import { Test } from '@pkgs/ui-shell-client-ts/testing'",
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
    contractViolations('pkgs/new-client-ts', [{ path, text }]).length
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
  const shared = 'pkgs/logic-shared-ts';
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

test('the H5 browser operation must be called directly', () => {
  const entry =
    "import { createWebH5RewardAd } from '@pkgs/ui-shell-client-ts/browser-entry';";
  expect(errors(entry + 'createWebH5RewardAd(timers)')).toEqual([]);
  expect(errors(entry + 'forward(createWebH5RewardAd)').length).toBeGreaterThan(
    0
  );
});
