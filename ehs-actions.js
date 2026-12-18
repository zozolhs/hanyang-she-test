/* EHS page actions without inline event attributes.
 *
 * Pages declare what an element does with data attributes instead of onclick="...":
 *   data-on-click="fnName" / data-on-change / data-on-submit   call window[fnName] at event time
 *   data-args='["id",1]'      literal arguments (JSON array), passed first
 *   data-pass="event"         then extra arguments, in order: event | this (the element) | value
 *   data-self-only            click counts only when it lands on the element itself (backdrops)
 *   data-click-opens="id"     click forwards to document.getElementById(id).click() (file pickers)
 *   data-href="page.html"     click navigates
 *   data-readonly-check       click on a checkbox is cancelled (read-only rows)
 *   link[data-async-css]      print-media stylesheet switched to all media once loaded
 *
 * Handlers run in the same order as the old attributes did: from the clicked element outwards, and
 * stop when a handler calls event.stopPropagation(). With every page using this, the CSP can forbid
 * inline handlers (script-src-attr 'none'), so injected markup can't run script through attributes.
 */
(() => {
  'use strict';
  if (window.EHSActions) return;
  const report = error => {
    if (typeof window.reportError === 'function') window.reportError(error);
    else setTimeout(() => { throw error; });
  };
  function argsFor(el, event) {
    let args = [];
    const raw = el.getAttribute('data-args');
    if (raw) {
      args = JSON.parse(raw);
      if (!Array.isArray(args)) throw new TypeError('data-args must be a JSON array');
    }
    for (const token of (el.getAttribute('data-pass') || '').split(/\s+/).filter(Boolean)) {
      if (token === 'event') args.push(event);
      else if (token === 'this') args.push(el);
      else if (token === 'value') args.push(el.value);
      else throw new TypeError('unknown data-pass token: ' + token);
    }
    return args;
  }
  function call(el, type, event) {
    const name = el.getAttribute('data-on-' + type);
    if (type === 'click' && el.hasAttribute('data-self-only') && event.target !== el) return;
    const fn = window[name];
    if (typeof fn !== 'function') throw new TypeError(`${name} is not a function (data-on-${type})`);
    fn(...argsFor(el, event));
  }
  function clickHelpers(el, event) {
    if (el.hasAttribute('data-readonly-check')) event.preventDefault();
    const opens = el.getAttribute('data-click-opens');
    if (opens) document.getElementById(opens)?.click();
    const href = el.getAttribute('data-href');
    if (href) location.href = href;
  }
  function dispatch(type, event) {
    let el = event.target instanceof Element ? event.target : event.target?.parentElement;
    for (; el && el !== document.documentElement.parentNode; el = el.parentElement) {
      try {
        if (type === 'click') clickHelpers(el, event);
        if (el.hasAttribute('data-on-' + type)) call(el, type, event);
      } catch (error) { report(error); }
      if (event.cancelBubble) break;
    }
  }
  for (const type of ['click', 'change', 'submit']) document.addEventListener(type, event => dispatch(type, event));

  function asyncCss() {
    document.querySelectorAll('link[data-async-css]').forEach(link => {
      const apply = () => { link.media = 'all'; };
      if (link.sheet) apply(); else link.addEventListener('load', apply, {once: true});
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', asyncCss, {once: true});
  else asyncCss();
  window.EHSActions = Object.freeze({version: '20261218-1'});
})();
