export function launchPolicy(state: 'failed' | 'delayed', product: string) {
  return state === 'failed'
    ? {
        role: 'alert',
        name: product + ' failed to start',
        className: 'startup-shell-failed',
      }
    : {
        role: 'status',
        name: product + ' is taking longer to open',
        className: 'startup-shell-slow',
      };
}
