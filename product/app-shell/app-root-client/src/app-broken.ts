const faults = { count: 0 };

export function markAppBroken(): () => void {
  faults.count += 1;
  let counted = true;
  return () => {
    if (counted) faults.count -= 1;
    counted = false;
  };
}

export function isAppBroken(): boolean {
  return faults.count > 0;
}
