import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  learnAhead,
  learnNow,
  puzzleClimb,
  puzzleGrove,
  puzzleLocked,
  puzzleTiers,
} from '../storybook/progression-path/fixtures';
import { ProgressionPath } from './progression-path.example';

const meta = {
  id: 'screens-progression-path',
  title: 'Screens/Progression path',
  component: ProgressionPath,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'phone', isRotated: false } },
} satisfies Meta;
export default meta;

type Story = StoryObj;

export const PuzzleGrove: Story = {
  render: () => <ProgressionPath {...puzzleGrove()} />,
};

export const PuzzleClimb: Story = {
  render: () => <ProgressionPath {...puzzleClimb()} />,
};

export const PuzzleLocked: Story = {
  render: () => <ProgressionPath {...puzzleLocked()} />,
};

export const PuzzleTiers: Story = {
  render: () => <ProgressionPath {...puzzleTiers()} />,
};

export const LearnNow: Story = {
  render: () => <ProgressionPath {...learnNow()} />,
};

export const LearnAhead: Story = {
  render: () => <ProgressionPath {...learnAhead()} />,
};
