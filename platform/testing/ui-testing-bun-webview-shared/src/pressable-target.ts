import { visiblePredicateSource } from './visibility-script';

const TRACK_PRESS_TARGET = `function screenOf(el) {
      var host = el && el.closest ? el.closest('[data-screen]') : null;
      return host === null ? null : host.getAttribute('data-screen');
    }
    function remember(el) {
      window.__uiTestingPressOrigin = {
        href: String(location.href),
        screen: screenOf(el)
      };
    }
    function track(target, marked) {
      var state = { id: id, selector: target, stop: stop };
      var frame = requestAnimationFrame(scrollIfNeeded);
      window.__uiTestingPressVisibility = state;
      window.addEventListener('pagehide', stop);
      function stop() {
        if (window.__uiTestingPressVisibility !== state) return;
        cancelAnimationFrame(frame);
        window.removeEventListener('pagehide', stop);
        if (marked) marked.removeAttribute('data-ui-testing-press-target');
        delete window.__uiTestingPressVisibility;
      }
      function scrollIfNeeded() {
        if (window.__uiTestingPressVisibility !== state) return;
        var el = document.querySelector(target);
        if (el) {
          var r = el.getBoundingClientRect();
          var x = r.left + r.width / 2, y = r.top + r.height / 2;
          if (r.width > 0 && r.height > 0 && (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight))
            el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        }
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
    ${TRACK_PRESS_TARGET}
    ${visiblePredicateSource(false)}
    var all = document.querySelectorAll(selector);
    var shown = [];
    for (var i = 0; i < all.length; i++) {
      if (visible(all[i])) shown.push(all[i]);
    }
    if (shown.length === 1) {
      var only = shown[0];
      only.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      remember(only);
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
          remember(el);
          ${markVisible('el', 'id')}
        }
      }
    }
    return null;
  })()`;
}

export function pressStillOfferedScript(selector: string): string {
  return `(function(){
    var origin = window.__uiTestingPressOrigin;
    if (!origin || String(location.href) !== origin.href) return false;
    ${visiblePredicateSource(false)}
    var all = document.querySelectorAll(${JSON.stringify(selector)});
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!visible(el)) continue;
      var host = el.closest ? el.closest('[data-screen]') : null;
      var screen = host === null ? null : host.getAttribute('data-screen');
      if (screen === origin.screen) return true;
    }
    return false;
  })()`;
}
