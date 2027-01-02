import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { CodeEditor } from './code-editor';
import Example from './code-editor.example';

const meta = {
  id: 'components-inputs-codeeditor',
  title: 'Molecules/CodeEditor',
  component: CodeEditor,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};
