// @io-wall-ok process timers
import { parseArgs } from 'node:util';
import type { ContractCase, EngineName } from '../src/contract';
import { answersOf, ENGINES } from '../src/contract';
import { CONTRACT_CASES } from '../src/contract-cases';
import { serveContractSite } from '../src/contract-site';
import { withRealBrowser } from '../src/real-browser';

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
  const wanted = answersOf(contract, engine);
  if (wanted.some((value) => Bun.deepEquals(value, seen))) return 'same';
  const told = wanted.map((value) => JSON.stringify(value)).join(' or ');
  process.stdout.write(
    `DIFFERENT ${engine} ${contract.id}\n  expected ${told}\n  observed ${JSON.stringify(seen)}\n`
  );
  return 'different';
}

const results = await Promise.all(
  engines.map(async (engine) => {
    const waiting = cases.values();
    const outcomes: string[] = [];
    const lane = async () => {
      for (const next of waiting) outcomes.push(await check(next, engine));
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
