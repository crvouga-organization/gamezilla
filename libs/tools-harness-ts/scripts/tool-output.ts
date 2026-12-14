function safeReport(text: string) {
  return text
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
      '[redacted]'
    )
    .replace(
      /("(?:[^"]*[_-])?(?:token|password|secret|api[_-]?key|authorization)"\s*:\s*)"(?:\\.|[^"\\])*"/gi,
      '$1"[redacted]"'
    )
    .replace(/((?:bearer|basic)\s+)[^\s"',}]+/gi, '$1[redacted]')
    .replace(/(https?:\/\/)[^/\s]+@/gi, '$1[redacted]@')
    .replace(
      /(bearer\s+|(?:token|password|secret|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
      '$1[redacted]'
    );
}
function structured(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    const rows = text.trim().split('\n');
    if (rows.length > 1 && rows.every((line) => line.startsWith('{'))) {
      try {
        return rows.map((line) => JSON.parse(line));
      } catch {
        return text;
      }
    }
    return text;
  }
}
export function reportPage(text: string, status = 0) {
  const safe = safeReport(text);
  return {
    done: true,
    failed: status !== 0,
    get data() {
      return structured(safe);
    },
    get content() {
      return { task: 'result', text: safe } as const;
    },
  };
}
