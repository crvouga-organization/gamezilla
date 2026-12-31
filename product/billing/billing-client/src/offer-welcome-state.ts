export function offerWelcomeDue(args: {
  readonly state: string;
  readonly welcomed: boolean;
}): boolean {
  if (args.welcomed) return false;
  return args.state === 'trialing' || args.state === 'active';
}
