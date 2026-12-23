import { parseArgs } from 'node:util';
import type { ContractCase, EngineName } from '../src/contract';
import { answersOf, ENGINES } from '../src/contract';
import { CONTRACT_CASES } from '../src/contract-cases';
import { serveContractSite, withRealBrowser } from '../src/real-browser';

const { values } = parseArgs({
  options: {
    engine: { type: 'string', multiple: true },
    only: { type: 'string' },
    lanes: { type: 'string', default: '8' },
  },
});
const engines = ENGINES.filter((name) => values.engine?.includes(name) ?? true);
const cases = CONTRACT_CASES.filter(({ id }) => id.includes(values.only ?? ''));
const site = await serveContractSite();

async function check(contract: ContractCase, engine: EngineName) {
  const reason = contract.cannot?.[engine];
  if (reason !== undefined) return 'left out';
  const seen = await Promise.race([
    withRealBrowser({ engine, url: site.url }, contract.play),
    Bun.sleep(45_000).then(() => 'no answer in 45 s'),
  ]).catch((error: unknown) => `failed: ${String(error).slice(0, 300)}`);
  const wanted = answersOf(contract, engine).map((value) =>
    JSON.stringify(value)
  );
  const got = JSON.stringify(seen);
  if (wanted.includes(got)) return 'same';
  process.stdout.write(
    `DIFFERENT ${engine} ${contract.id}\n  expected ${wanted.join(' or ')}\n  observed ${got}\n`
  );
  return 'different';
}

const results = await Promise.all(
  engines.map(async (engine) => {
    const waiting = [...cases];
    const outcomes: string[] = [];
    const lane = async () => {
      for (let next = waiting.shift(); next; next = waiting.shift())
        outcomes.push(await check(next, engine));
    };
    await Promise.all(Array.from({ length: Number(values.lanes) }, lane));
    const count = (kind: string) =>
      outcomes.filter((outcome) => outcome === kind).length;
    process.stdout.write(
      `${engine}: ${String(count('same'))} as described, ${String(count('different'))} different, ${String(count('left out'))} cannot be tested here\n`
    );
    return count('different') + (outcomes.length === 0 ? 1 : 0);
  })
);
site.stop();
process.exit(results.every((count) => count === 0) ? 0 : 1);
