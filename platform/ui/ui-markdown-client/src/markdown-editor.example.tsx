import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { createSignal } from 'solid-js';
import { MarkdownEditor } from './markdown-editor';

export default function MarkdownEditorExample() {
  const [value, setValue] = createSignal(
    '## A shared plan\n\nWrite **freely**, then type / for an outline.'
  );
  return (
    <ExampleRoot>
      <div class="box h-96 rounded-card border border-border overflow-hidden">
        <MarkdownEditor
          value={value()}
          onChange={setValue}
          aria-label="Plan"
          commands={[
            {
              id: 'outline',
              label: 'Outline',
              description: 'Start with an outline',
              body: '## Goal\n\n## Next steps',
            },
          ]}
        />
      </div>
    </ExampleRoot>
  );
}
