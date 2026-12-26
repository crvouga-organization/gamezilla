export function frameCadence() {
  return refreshRate().missed;
}

export function refreshRate() {
  let hz = 60;
  let candidate = hz;
  let repeats = 0;
  function missed(gap: number) {
    if (!Number.isFinite(gap) || gap <= 0) return 0;
    const next = gap < 9.8 ? 120 : gap < 13.5 ? 90 : 60;
    repeats = next === candidate ? repeats + 1 : 1;
    candidate = next;
    if (repeats >= (next > hz ? 6 : 90)) hz = next;
    return Math.max(0, Math.round((gap * hz) / 1000) - 1);
  }
  return { missed, hz: () => hz };
}
