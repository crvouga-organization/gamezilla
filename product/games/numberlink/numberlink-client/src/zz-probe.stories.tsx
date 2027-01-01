import { ClockProvider } from '@platform/clock-client/solid';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PuzzlePacksHomeScreenView } from '/home/chris-vouga/.t3/worktrees/gamezilla/t3-eb6dffbd-ed97154d3c852fc4/product/play/game-puzzle-client/src/puzzle-packs-home-screen-view';
import { LIBRARY_STORY_EMPTY, LIBRARY_STORY_ARGS, LIBRARY_STORY_PARAMETERS } from '/home/chris-vouga/.t3/worktrees/gamezilla/t3-eb6dffbd-ed97154d3c852fc4/product/play/game-puzzle-client/src/puzzle-packs-library-story.example';
import { MANY_STARTER_PACKS } from '/home/chris-vouga/.t3/worktrees/gamezilla/t3-eb6dffbd-ed97154d3c852fc4/product/play/game-puzzle-client/src/puzzle-packs-paging.example';
import { FIVE_BY_FIVE } from './numberlink-player.example';
import { NumberlinkPreview } from './numberlink-player';
const meta = { id: 'zz-probe', title: 'ZZ/Probe', component: PuzzlePacksHomeScreenView, parameters: LIBRARY_STORY_PARAMETERS, args: LIBRARY_STORY_ARGS } satisfies Meta<typeof PuzzlePacksHomeScreenView>;
export default meta;
const clock = { now: () => Date.now() } as any;
const timers = { setTimeout: (f: any, ms: number) => window.setTimeout(f, ms), clearTimeout: (h: any) => window.clearTimeout(h) } as any;
const frame = { synchronizedWithPaint: true, request: (c: any) => window.requestAnimationFrame(c), cancel: (i: number) => window.cancelAnimationFrame(i) };
export const Boards: StoryObj<typeof meta> = {
  args: { ...LIBRARY_STORY_EMPTY, bundledPacks: MANY_STARTER_PACKS.slice(0, 14), renderPreview: () => <NumberlinkPreview definition={JSON.stringify(FIVE_BY_FIVE)} /> },
  render: (args) => <ClockProvider clock={clock} timers={timers} frame={frame}><PuzzlePacksHomeScreenView {...args} /></ClockProvider>,
};
