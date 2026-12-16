import type {
  AssertionOptions,
  DriverWaitOptions,
  WaitState,
  WaitTextCondition,
} from './driver';

type ExpectHost = {
  wait(
    state: WaitState | WaitTextCondition,
    options?: DriverWaitOptions
  ): Promise<void>;
};

export async function runExpectVisible(
  node: ExpectHost,
  options?: AssertionOptions
): Promise<void> {
  await node.wait('visible', options);
}

export async function runExpectHidden(
  node: ExpectHost,
  options?: AssertionOptions
): Promise<void> {
  await node.wait('hidden', options);
}

export async function runExpectText(
  node: ExpectHost,
  expected: string,
  options?: AssertionOptions & { exact?: boolean }
): Promise<void> {
  await node.wait(
    {
      text: expected,
      ...(options?.exact !== undefined ? { exact: options.exact } : {}),
    },
    options
  );
}
