export type Machine<Request, Reply> = {
  next(...input: [] | [Reply]): IteratorResult<Request, Reply>;
};

export function settled<Request, Reply>(value: Reply): Machine<Request, Reply> {
  return { next: () => ({ done: true, value }) };
}

export function drive<Request, Reply>(
  start: Request,
  evaluate: (request: Request) => Machine<Request, Reply>,
  limit: number
): Reply {
  const stack = [evaluate(start)];
  let input: [] | [Reply] = [];
  for (let step = 0; step < limit; step++) {
    const top = stack.at(-1);
    if (top === undefined) break;
    const next = top.next(...input);
    if (!next.done) {
      stack.push(evaluate(next.value));
      input = [];
      continue;
    }
    stack.pop();
    if (stack.length === 0) return next.value;
    input = [next.value];
  }
  throw new RangeError(`evaluation exceeds ${String(limit)} steps`);
}
