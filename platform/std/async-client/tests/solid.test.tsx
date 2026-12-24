import { describe, expect, test } from 'bun:test';
import { createAsync } from '@platform/async-client/solid';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { render, screen, waitFor } from '@solidjs/testing-library';

describe('createAsync', () => {
  test('exposes reactive status and value', async () => {
    let resolve: (v: string) => void = () => undefined;
    const pending = new Promise<string>((r) => {
      resolve = r;
    });
    function Fetcher() {
      const load = createAsync({ operation: async () => pending });
      return (
        <Observation subject="result">
          {load.status()}:{load.value() ?? '-'}
          <SampleAction run={() => void load.run()}>go</SampleAction>
        </Observation>
      );
    }
    render(() => <Fetcher />);
    const output = screen.getByRole('status');
    expect(output).toHaveTextContent('idle:-');
    screen.getByRole('button').click();
    expect(output).toHaveTextContent('running:-');
    resolve('done');
    await waitFor(() => expect(output).toHaveTextContent('success:done'));
  });

  test('aborts in-flight work when unmounted', async () => {
    let aborted = false;
    function Fetcher() {
      const load = createAsync({
        operation: (ctx) =>
          new Promise<never>((_r, reject) => {
            ctx.signal.addEventListener('abort', () => {
              aborted = true;
              reject(new DOMException('aborted', 'AbortError'));
            });
          }),
      });
      void load.run().catch(() => undefined);
      return <Observation>x</Observation>;
    }
    const { unmount } = render(() => <Fetcher />);
    unmount();
    await waitFor(() => expect(aborted).toBe(true));
  });
});
