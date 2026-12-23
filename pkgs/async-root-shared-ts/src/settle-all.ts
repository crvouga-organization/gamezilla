export async function settleAll<const Work extends readonly unknown[]>(
  work: Work
): Promise<{ -readonly [K in keyof Work]: Awaited<Work[K]> }> {
  let firstFailure: { readonly reason: unknown } | undefined;
  await Promise.all(
    work.map((item) =>
      Promise.resolve(item).catch((reason: unknown) => {
        firstFailure ??= { reason };
      })
    )
  );
  if (firstFailure !== undefined) throw firstFailure.reason;
  return await Promise.all(work);
}
