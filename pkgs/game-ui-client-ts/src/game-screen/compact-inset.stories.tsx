import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { Workspace } from './compact-inset-fixture';

const meta = {
  id: 'templates-game-compact-inset',
  title: 'Templates/Games/GameScreen compact inset',
  component: Workspace,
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
