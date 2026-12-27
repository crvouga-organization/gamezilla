import { visiblePredicateSource } from './visibility-script';

const TRACK_PRESS_TARGET = `function pickVisible() {
      var all = document.querySelectorAll(selector);
      var shown = [];
      for (var i = 0; i < all.length; i++) {
        if (visible(all[i])) shown.push(all[i]);
      }
      if (shown.length === 1) return shown[0];
      for (var j = 0; j < shown.length; j++) {
        var el = shown[j];
        var r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit !== null && (hit === el || el.contains(hit))) return el;
      }
      return null;
    }
    function track(target, marked) {
      var usingMarker = marked !== null;
      var state = { id: id, selector: target, stop: stop };
      var frame = requestAnimationFrame(scrollIfNeeded);
      var observer = null;
      window.__uiTestingPressVisibility = state;
      window.addEventListener('pagehide', stop);
      function keepInView(el) {
        var r = el.getBoundingClientRect();
        var x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (r.width > 0 && r.height > 0 && (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight))
          el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
      function remark() {
        if (window.__uiTestingPressVisibility !== state || !usingMarker) return;
        var stale = marked !== null && (!marked.isConnected || !marked.matches(selector));
        if (marked && !stale && visible(marked)) return;
        var next = pickVisible();
        if (marked && stale) {
          marked.removeAttribute('data-ui-testing-press-target');
          marked = null;
        }
        if (!next || next === marked) return;
        if (marked) marked.removeAttribute('data-ui-testing-press-target');
        marked = next;
        marked.setAttribute('data-ui-testing-press-target', String(id));
        keepInView(marked);
      }
      if (usingMarker && typeof MutationObserver === 'function' && document.documentElement) {
        observer = new MutationObserver(remark);
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
      function stop() {
        if (window.__uiTestingPressVisibility !== state) return;
        cancelAnimationFrame(frame);
        if (observer) observer.disconnect();
        window.removeEventListener('pagehide', stop);
        if (marked) marked.removeAttribute('data-ui-testing-press-target');
        delete window.__uiTestingPressVisibility;
      }
      function scrollIfNeeded() {
        if (window.__uiTestingPressVisibility !== state) return;
        remark();
        var el = document.querySelector(target);
        if (el) keepInView(el);
        frame = requestAnimationFrame(scrollIfNeeded);
      }
      return target;
    }`;

function markVisible(el: string, id: string): string {
  return `${el}.setAttribute('data-ui-testing-press-target', String(${id}));
          return track('[data-ui-testing-press-target="' + ${id} + '"]', ${el});`;
}

export function pressableTargetScript(
  selector: string,
  pressId: number
): string {
  return `(async function(){
    var selector = ${JSON.stringify(selector)};
    var id = ${JSON.stringify(pressId)};
    window.__uiTestingPressVisibility?.stop();
    // The page owns the frame and marker until native input lands or the page leaves.
    ${visiblePredicateSource(false)}
    ${TRACK_PRESS_TARGET}
    var all = document.querySelectorAll(selector);
    var shown = [];
    for (var i = 0; i < all.length; i++) {
      if (visible(all[i])) shown.push(all[i]);
    }
    if (shown.length === 1) {
      var only = shown[0];
      only.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      if (all.length === 1) return track(selector, null);
      ${markVisible('only', 'id')}
    }
    for (var j = 0; j < shown.length; j++) {
      var el = shown[j];
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      var previous = null;
      for (var frame = 0; frame < 18; frame++) {
        await new Promise(requestAnimationFrame);
        var r = el.getBoundingClientRect();
        var stable = previous !== null && previous.left === r.left && previous.top === r.top && previous.width === r.width && previous.height === r.height;
        previous = { left: r.left, top: r.top, width: r.width, height: r.height };
        if (!stable || r.width === 0 || r.height === 0) continue;
        var x = r.left + r.width / 2;
        var y = r.top + r.height / 2;
        var hit = document.elementFromPoint(x, y);
        if (hit !== null && (hit === el || el.contains(hit))) {
          ${markVisible('el', 'id')}
        }
      }
    }
    return null;
  })()`;
}
