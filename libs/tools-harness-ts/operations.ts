export async function startReleaseTool(id: 'ios' | 'android' | 'links' | 'gh') {
  switch (id) {
    case 'ios':
      return (await import('./scripts/mobile-release-setup')).iosTool();
    case 'android':
      return (await import('./scripts/mobile-setup/android')).androidTool();
    case 'links':
      return (await import('./scripts/mobile-setup/links')).linksTool();
    case 'gh':
      return (await import('./scripts/open-actions')).default();
  }
}
export { agentRequest } from './scripts/tool-agent';
