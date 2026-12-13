import { Workspace } from '@pkgs/game-ui-client-ts/fixtures/compact-inset-workspace';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { GameScreen } from './index';

const meta = {
  id: 'templates-game-compact-inset',
  title: 'Templates/Games/GameScreen compact inset',
  component: GameScreen,
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;

export const Standard: StoryObj = {
  render: () => <Workspace inset="standard" />,
};
export const Narrow: StoryObj = { render: () => <Workspace inset="narrow" /> };
/** 4px only below 360px; the standard 16px on wider compact screens. */
export const Narrowest: StoryObj = {
  render: () => <Workspace inset="narrowest" />,
};
