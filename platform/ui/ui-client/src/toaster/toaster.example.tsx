import { useToast } from '@pkgs/ui-root-client-ts/toaster';
import type { JSX } from '@solidjs/web';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import { Button } from '../button/index';

export default function ToasterExample(): JSX.Element {
  const toast = useToast();
  return (
    <ExampleRoot>
      <p class="text textBody text-text-secondary">
        {
          'Hover over a confirmation or focus Dismiss to keep it visible. Retry stays available until used or dismissed.'
        }
      </p>
      <div class="box flex-row flex-wrap gap-2">
        <Button
          title="Success"
          intent="neutral"
          variant="outline"
          onClick={() => toast.success('Bug report sent')}
        />
        <Button
          title="Failure with retry"
          intent="neutral"
          variant="outline"
          onClick={() =>
            toast.error("Couldn't save", {
              retry: { onClick: () => undefined },
            })
          }
        />
        <Button
          title="Failure with a reason"
          intent="neutral"
          variant="outline"
          onClick={() =>
            toast.error("Couldn't start the playtest", {
              reason:
                'Complete the required details and start the playtest again.',
              retry: { onClick: () => undefined },
            })
          }
        />
        <Button
          title="Info"
          intent="neutral"
          variant="outline"
          onClick={() => toast.info('Link copied')}
        />
      </div>
    </ExampleRoot>
  );
}
