const holds = { count: 0 };

export function holdActivity(): () => void {
  holds.count += 1;
  let counted = true;
  return () => {
    if (counted) holds.count -= 1;
    counted = false;
  };
}

export function isActivityHeld(): boolean {
  return holds.count > 0;
}
