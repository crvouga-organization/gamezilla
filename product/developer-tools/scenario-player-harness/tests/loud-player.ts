export {};

for (let line = 0; line < 10_000; line += 1)
  await Bun.write(Bun.stdout, `line ${String(line)} ${'.'.repeat(60)}\n`);
