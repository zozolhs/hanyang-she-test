// Inline event attributes were replaced by data-on-* attributes dispatched by ehs-actions.js, and the
// pages' CSP now forbids inline handlers (script-src-attr 'none'). This test checks, in a real browser:
//  1. ehs-actions.js behaves like the old attributes (arguments, event/this/value, outward order,
//     stopPropagation, backdrop-only clicks, file-picker forwarding, read-only checkboxes, errors);
//  2. each converted page loads with no CSP violation or page error, and every declared handler exists.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const req = createRequire(process.env.RUNNER_TEMP ? process.env.RUNNER_TEMP + '/ehsqa/package.json' : import.meta.url);
let pw; try { pw = req('playwright-core'); } catch { pw = req('playwright'); }
const exe = process.env.CHROME_PATH || (await fs.access('/usr/bin/google-chrome').then(() => '/usr/bin/google-chrome', () => undefined));
const browser = await pw.chromium.launch({...(exe ? {executablePath: exe} : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']});
const site = 'https://actions-qa.invalid/';
const types = {html: 'text/html; charset=utf-8', js: 'application/javascript; charset=utf-8', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', png: 'image/png'};
const CSP = `<meta http-equiv="Content-Security-Policy" content="script-src-elem 'self'; script-src-attr 'none'">`;
const fixture = `<!doctype html><html><head>${CSP}<script src="./ehs-actions.js"></script><script src="./qa-actions-fixture.js"></script></head><body>
<div id="outer" data-on-click="rec" data-args='["outer"]'><button id="inner" data-on-click="rec" data-args='["inner",2,null,true]' data-pass="event this"><span id="label">x</span></button>
<button id="stopper" data-on-click="stopHere"></button></div>
<div id="backdrop" style="padding:20px" data-on-click="rec" data-args='["backdrop"]' data-self-only><p id="content">c</p></div>
<select id="sel" data-on-change="rec" data-args='["sel"]' data-pass="value"><option value="a">a</option><option value="b">b</option></select>
<form id="form" data-on-submit="submitted" data-pass="event"><button id="submit">go</button></form>
<button id="opener" data-click-opens="picker"></button><input type="file" id="picker">
<input type="checkbox" id="ro" data-readonly-check><button id="boom" data-on-click="boom"></button><button id="after" data-on-click="rec" data-args='["after"]'></button>
<button id="attr" onclick="window.inlineRan=true">inline</button></body></html>`;
const fixtureJs = `window.calls=[];window.rec=(...a)=>calls.push(a.map(v=>v instanceof Event?'event:'+v.type:v instanceof Element?'el:'+v.id:v));
window.stopHere=()=>{calls.push(['stop']);event.stopPropagation();};window.submitted=e=>{e.preventDefault();calls.push(['submit',e.type]);};
window.boom=()=>{throw new Error('boom');};document.addEventListener('securitypolicyviolation',e=>calls.push(['csp',e.violatedDirective]));`;

async function context() {
  const c = await browser.newContext({viewport: {width: 1280, height: 900}});
  await c.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + (e.sample || e.blockedURI || ''))); sessionStorage.setItem('she_v24_opaque_session_test', 'q'.repeat(43)); });
  await c.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url());
    if (u.href.startsWith(site)) {
      const p = decodeURIComponent(u.pathname.slice(1));
      if (p === 'qa-actions.html') return route.fulfill({status: 200, contentType: types.html, body: fixture});
      if (p === 'qa-actions-fixture.js') return route.fulfill({status: 200, contentType: types.js, body: fixtureJs});
      if (p.includes('..')) return route.fulfill({status: 404, body: ''});
      try { return await route.fulfill({status: 200, contentType: types[p.split('.').pop()] || 'application/octet-stream', body: await fs.readFile(path.join(process.cwd(), p))}); }
      catch { return route.fulfill({status: 404, body: ''}); }
    }
    if (u.hostname.endsWith('.supabase.co') && u.pathname.startsWith('/functions/v1/')) {
      const headers = {'access-control-allow-origin': '*', 'content-type': 'application/json'};
      if (r.method() === 'OPTIONS') return route.fulfill({status: 204, headers, body: ''});
      let x = {}; try { x = r.postDataJSON() || {}; } catch {}
      if (['me', 'presence', 'session_check', 'presence_ping'].includes(x.action)) return route.fulfill({status: 200, headers, body: JSON.stringify({account: {id: 'qa', login_id: 'qa', name: '검증', status: 'approved', role: 'super_admin', permissions: {}}, presence_ok: true})});
      if (x.action === 'store_get') return route.fulfill({status: 200, headers, body: JSON.stringify({row: null})});
      if (x.action === 'store_get_batch') return route.fulfill({status: 200, headers, body: JSON.stringify({rows: []})});
      return route.fulfill({status: 400, headers, body: JSON.stringify({error: 'fixture'})});
    }
    return route.fulfill({status: 200, contentType: u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body: ''});
  });
  return c;
}
try {
  {
    const c = await context(), page = await c.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let chooser = false; page.on('filechooser', () => { chooser = true; });
    await page.goto(site + 'qa-actions.html');
    await page.click('#label');
    await page.click('#stopper');
    await page.click('#content'); await page.click('#backdrop', {position: {x: 2, y: 2}});
    await page.selectOption('#sel', 'b');
    await page.click('#submit');
    await page.click('#opener');
    await page.click('#ro');
    await page.click('#boom'); await page.click('#after');
    await page.click('#attr');
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => ({calls, ro: document.getElementById('ro').checked, inline: window.inlineRan === true}));
    assert.deepEqual(r.calls.filter(x => x[0] !== 'csp'), [
      ['inner', 2, null, true, 'event:click', 'el:inner'], ['outer'],   // inner first, then outer, like attributes
      ['stop'],                                                          // stopPropagation keeps #outer from running
      ['backdrop'],                                                      // only the click on the backdrop itself
      ['sel', 'b'], ['submit', 'submit'], ['after']]);
    assert.ok(chooser, 'data-click-opens opens the file picker');
    assert.equal(r.ro, false, 'read-only checkbox stays unchecked');
    assert.equal(r.inline, false, 'CSP blocks a leftover inline handler');
    assert.ok(r.calls.some(x => x[0] === 'csp' && x[1] === 'script-src-attr'));
    assert.deepEqual(errors, ['boom'], 'a failing handler is reported and does not stop the page');
    await c.close();
    console.log('PASS ehs-actions: arguments, order, stopPropagation, backdrop, change/submit, file picker, read-only, errors, CSP');
  }
  for (const pageName of ['risk.html', 'roster.html', 'index.html', 'health_check.html', 'onepage-integrated.html']) {
    const c = await context(), page = await c.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.dismiss());
    await page.goto(site + pageName, {waitUntil: 'load'});
    await page.waitForTimeout(2500);
    const r = await page.evaluate(() => {
      const missing = [];
      for (const el of document.querySelectorAll('[data-on-click],[data-on-change],[data-on-submit]'))
        for (const t of ['click', 'change', 'submit']) { const fn = el.getAttribute('data-on-' + t); if (fn && typeof window[fn] !== 'function') missing.push(t + ':' + fn); }
      const html = document.documentElement.outerHTML;
      return {csp: window.__csp, missing: [...new Set(missing)], inline: (html.match(/\son[a-z]+="/g) || []).length, actions: !!window.EHSActions};
    });
    assert.ok(r.actions, pageName + ' loads ehs-actions.js');
    assert.deepEqual(r.csp, [], pageName + ' CSP violations');
    assert.deepEqual(r.missing, [], pageName + ' handlers that do not exist');
    assert.equal(r.inline, 0, pageName + ' inline handlers in the rendered page');
    assert.deepEqual(errors, [], pageName + ' page errors');
    await c.close();
    console.log(`PASS ${pageName}: no CSP violation, no page error, all handlers exist`);
  }
} finally { await browser.close(); }
