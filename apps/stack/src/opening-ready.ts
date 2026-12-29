export async function openingReady(args: {
  readonly scripts: Promise<unknown>;
  readonly styles: readonly { readonly evaluate: () => Promise<unknown> }[];
  readonly recoveryAttempted: () => boolean;
}): Promise<void> {
  const styled = Promise.all(args.styles.map((sheet) => sheet.evaluate()));
  await Promise.all([
    args.scripts,
    styled.catch((error: unknown) => {
      if (!args.recoveryAttempted()) throw error;
    }),
  ]);
}
