import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  dockPackCompleted,
  dockPackInProgress,
  puzzlePacksHub,
  quoridorCourseCompleted,
  quoridorCourseInProgress,
} from '../storybook/progression-path/fixtures';
import {
  LearnCourseProgression,
  PuzzlePackProgression,
  PuzzlePacksHomeProgression,
} from './progression-path.example';

const meta = {
  id: 'screens-progression-path',
  title: 'Screens/Progression UI',
  component: PuzzlePackProgression,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'phone', isRotated: false } },
} satisfies Meta;
export default meta;

type Story = StoryObj;

export const PuzzlePackInProgress: Story = {
  render: () => <PuzzlePackProgression {...dockPackInProgress()} />,
};

export const PuzzlePackCompleted: Story = {
  render: () => <PuzzlePackProgression {...dockPackCompleted()} />,
};

export const LearnClassroomInProgress: Story = {
  render: () => <LearnCourseProgression {...quoridorCourseInProgress()} />,
};

export const LearnClassroomCompleted: Story = {
  render: () => <LearnCourseProgression {...quoridorCourseCompleted()} />,
};

export const PuzzlePacksHub: Story = {
  render: () => <PuzzlePacksHomeProgression {...puzzlePacksHub()} />,
};
