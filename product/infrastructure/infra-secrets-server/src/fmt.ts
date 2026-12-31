// @io-wall-ok process
import pc from 'picocolors';

export function ok(label: string, detail?: string): void {
  const d = detail ? ` ${pc.dim('—')} ${detail}` : '';
  process.stdout.write(`${pc.green('✓')} ${label}${d}\n`);
}

export function fmtMs(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)}ms`;
  const s = ms / 1_000;
  if (s < 120) return `${s.toFixed(1)}s`;
  return `${Math.floor(s / 60)}m${Math.round(s % 60)}s`;
}
