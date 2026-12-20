export function adultJourneyEntry(webOrigin: string): string {
  return `(() => {
    if (window !== window.top || location.origin !== ${JSON.stringify(new URL(webOrigin).origin)}) return;
    const enter = () => {
      const entry = document.querySelector('[data-play-choice]');
      const choice = entry?.querySelector('[data-online-choice]');
      if (!choice) return;
      if (!entry.querySelector('details')?.open) entry.querySelector('summary')?.click();
      if (!choice.disabled) return choice.click();
      const observer = new MutationObserver(() => {
        if (choice.disabled) return;
        observer.disconnect();
        choice.click();
      });
      observer.observe(choice, { attributes: true, attributeFilter: ['disabled'] });
    };
    if (document.readyState === 'interactive' || document.readyState === 'complete') enter();
    else document.addEventListener('DOMContentLoaded', enter, { once: true });
  })()`;
}
