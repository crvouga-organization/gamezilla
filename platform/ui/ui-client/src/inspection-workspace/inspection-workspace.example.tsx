import { InspectionWorkspace } from '@platform/ui-client/inspection-workspace';
import { P } from '@platform/ui-client/text';
import { createSignal } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';

export default function InspectionWorkspaceExample() {
  const [selected, setSelected] = createSignal('primary');
  return (
    <ExampleRoot>
      <div class="box h-80">
        <InspectionWorkspace
          primaryLabel="Preview"
          toolsLabel="Inspect"
          selected={selected()}
          onSelect={setSelected}
          primary={<P>{'The selected document'}</P>}
          tools={[
            {
              key: 'details',
              label: 'Details',
              content: <P>{'Document properties'}</P>,
            },
            {
              key: 'history',
              label: 'History',
              content: <P>{'Recorded changes'}</P>,
            },
          ]}
        />
      </div>
    </ExampleRoot>
  );
}
