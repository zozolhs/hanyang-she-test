function sheKstToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
const V24 = {
  url: 'https://ahmqthuympannqsrszvv.supabase.co/functions/v1/',
  token: null,
  account: null,
  version: null,
  initial: null,
  pending: null,
  timer: null,
  busy: false,
  conflict: false,
  dirty: false,
  async req(kind, action, info = {}) {
    const tok = this.token || sessionStorage.getItem('she_v24_opaque_session_test');
    if (!tok) throw Error('V24 계정 로그인이 필요합니다.');
    let res;
    try {
      res = await fetch(this.url + (kind === 'auth' ? 'she-v24-auth' : 'she-v24-store'), {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
        body: JSON.stringify({ action, ...info })
      });
    } catch {
      throw Error('ONE-PAGE 서버와 연결할 수 없습니다.');
    }
    let data;
    try {
      data = await res.json();
    } catch {
      throw Error('서버 응답을 확인할 수 없습니다.');
    }
    if (!res.ok) throw Error(data.error || '서버 오류 ' + res.status);
    return data;
  },
  async init() {
    this.token = sessionStorage.getItem('she_v24_opaque_session_test');
    if (!this.token) throw Error('통합관리시스템에서 먼저 로그인하세요.');
    const [user, record] = await Promise.all([this.req('auth', 'me'), this.req('store', 'onepage_get')]);
    this.account = user.account;
    if (this.account?.status !== 'approved') throw Error('승인되지 않은 계정입니다.');
    if (!Array.isArray(record.data?.rows)) throw Error('ONE-PAGE 데이터 형식 오류');
    this.version = record.updated_at;
    this.initial = record.data;
    return record.data;
  },
  canWrite() {
    const a = this.account;
    return !!a && a.status === 'approved' && (a.role === 'super_admin' || (a.role === 'admin' && a.permissions?.safety === true));
  },
  schedule(data) {
    if (!this.canWrite() || this.conflict) return;
    this.pending = JSON.stringify(data);
    this.dirty = true;
    const status = document.getElementById('onepageConnection');
    if (status) {
      status.textContent = 'ONE-PAGE 변경사항 자동 저장 대기 중';
      status.style.color = '#92400e';
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch(() => {});
    }, 650);
  },
  async flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.conflict) throw Error('변경 충돌: 이 화면을 닫지 말고 관리자를 호출하세요.');
    if (this.busy) {
      // A photo upload can request flush while an earlier save is in flight.
      // Wait for the prior request and then flush any subsequent edits.
      for (let i = 0; i < 150 && this.busy; i++) await new Promise(r => setTimeout(r, 100));
      if (this.busy) throw Error('자동 저장을 마칠 수 없습니다. 잠시 후 다시 시도하세요.');
    }
    if (!this.pending) return;
    this.busy = true;
    try {
      while (this.pending) {
        const raw = this.pending;
        this.pending = null;
        const response = await this.req('store', 'onepage_put', {
          expected_updated_at: this.version,
          data: JSON.parse(raw)
        });
        this.version = response.updated_at;
      }
      this.dirty = false;
      const status = document.getElementById('onepageConnection');
      if (status) {
        status.textContent = 'ONE-PAGE 서버 자동 저장 완료';
        status.style.color = '#15803d';
      }
    } catch (e) {
      this.conflict = true;
      this.dirty = true;
      const status = document.getElementById('onepageConnection');
      if (status) {
        status.textContent = '저장 실패: ' + e.message;
        status.style.color = '#b91c1c';
      }
      const backup = document.getElementById('bUnsavedBackup');
      if (backup) backup.hidden = false;
      toast('저장 실패. 화면을 닫지 마세요: ' + e.message, 20000);
      throw e;
    } finally {
      this.busy = false;
    }
  },
  photo(action, info = {}) {
    return this.req('store', 'onepage_photo_' + action, info);
  }
};
window.addEventListener('beforeunload', event => {
  if (V24.dirty || V24.busy || V24.conflict) {
    event.preventDefault();
    event.returnValue = '';
  }
});
const blobAsURL = blob =>
  new Promise((ok, no) => {
    const reader = new FileReader();
    reader.onload = () => ok(reader.result);
    reader.onerror = () => no(Error('사진 읽기 실패'));
    reader.readAsDataURL(blob);
  });
const $ = id => document.getElementById(id),
  KEY = 'HANYANG_ONEPAGE_V1';
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pad = n => String(n).padStart(2, '0');
function toast(m, ms) {
  const t = $('toast');
  t.textContent = m;
  t.style.display = 'block';
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.style.display = 'none'), ms || 2600);
}

// ---------- 권한: 포털 세션의 '일반 열람 전용'은 읽기만 ----------
function canWrite() {
  return V24.canWrite();
}
// ---------- 수정 모드: [수정] 을 눌러야 입력·체크 가능, [수정완료] 로 읽기 모드 ----------
let editMode = false;
const newIds = new Set(),
  manualTrade = new Set();
function canEdit() {
  return canWrite() && editMode;
}
function syncEditUi() {
  const w = canWrite();
  $('bEdit').hidden = !w || editMode;
  $('bNew').hidden = !w;
  $('bDone').hidden = !w || !editMode;
  $('emode').hidden = !(w && editMode);
  document.body.classList.toggle('editing', w && editMode);
}
function startEdit() {
  if (!canWrite()) return toast('읽기 전용 계정은 수정할 수 없습니다.');
  editMode = true;
  manualTrade.clear();
  renderAll();
  toast('수정 모드입니다. 입력·체크 후 [수정완료]를 누르세요. (자세한 입력은 각 행의 [상세])', 3800);
}
function finishEdit() {
  const rm = D.rows.filter(r => newIds.has(r.id) && isBlank(r) && !(PH.counts[r.id] || 0));
  if (rm.length) D.rows = D.rows.filter(r => !rm.includes(r));
  newIds.clear();
  manualTrade.clear();
  editMode = false;
  save();
  renderAll();
  toast(rm.length ? `수정을 완료했습니다. (내용 없는 새 행 ${rm.length}개는 제외)` : '수정을 완료하고 저장했습니다.');
}

// ---------- 데이터 ----------
let D = null,
  sel = 'ALL',
  onlyMiss = false;
function load() {
  return V24.initial;
}
function save() {
  if (canWrite() && D) V24.schedule(D);
}
const saveSoon = (() => {
  let t;
  return () => {
    clearTimeout(t);
    t = setTimeout(save, 300);
  };
})();
function subGuess(t) {
  t = String(t || '').trim();
  return !!t && t !== '-' && !/예정|미/.test(t);
}
function blankRow(o) {
  o = o || {};
  if (o.subOK === undefined) o = Object.assign({}, o, { subOK: subGuess(o.submit) });
  if (o.propOK === undefined) o = Object.assign({}, o, { propOK: subGuess(o.proposal) });
  return Object.assign(
    {
      id: uid('r'),
      cls: '',
      date: '',
      trade: '',
      content: '',
      tl: '',
      tech: '',
      mgr: '',
      ssc: '',
      sss: '',
      extra: '',
      proposal: '',
      orig: false,
      plan: '',
      photoNote: '',
      photoOK: false,
      photoNA: false,
      note: '',
      mail: false,
      mailDate: '',
      submit: '',
      subOK: false,
      propOK: false,
      apply: ''
    },
    o
  );
}
function monthOf(r) {
  if (r.date && /^\d{4}-\d{2}/.test(r.date)) return r.date.slice(0, 7);
  const m = (r.cls || '').match(/^(\d{2})\.(\d{1,2})/);
  return m ? `20${m[1]}-${pad(+m[2])}` : '미분류';
}
const ymLabel = ym => (/^\d{4}-\d{2}$/.test(ym) ? `${ym.slice(0, 4)}년 ${+ym.slice(5)}월` : ym);
const dShort = iso => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(2, 4)}.${iso.slice(5, 7)}.${iso.slice(8)}` : iso || '');
const isBlank = r => !(r.content || '').trim();
function missOf(r) {
  if (isBlank(r)) return [];
  const m = [];
  if (!r.propOK) m.push('prop');
  if (!r.orig) m.push('orig');
  if (!r.photoOK && !r.photoNA) m.push('photo');
  if (!r.mail) m.push('mail');
  if (!r.subOK) m.push('sub');
  return m;
}
const MLAB = { orig: '원본 제출', photo: '사진 제출', mail: '메일 송부', sub: '제출', prop: '위평 제안' };
const MBL = { orig: '원본 미제출', photo: '사진 미제출', mail: '메일 미송부', sub: '제출 미완료', prop: '위평 제안 미등록' };
const listChips = m => m.map(k => `<b class="mb mb-${k}" title="${MBL[k]}">★${k === 'prop' ? '위평' : MLAB[k].slice(0, 2)}</b>`).join('');
const missChips = m => m.map(k => `<b class="mb mb-${k}">★ ${MBL[k]}</b>`).join('');
function numMap(m) {
  let rs = sortedRows();
  if (m && m !== 'ALL') rs = rs.filter(r => monthOf(r) === m);
  return new Map(rs.map((r, i) => [r.id, (r.no != null && String(r.no).trim()) || i + 1]));
}
function sortedRows() {
  return D.rows
    .map((r, i) => [r, i])
    .sort((a, b) => (a[0].date || '9999').localeCompare(b[0].date || '9999') || a[1] - b[1])
    .map(x => x[0]);
}
function monthsList() {
  const s = new Set(D.rows.map(monthOf));
  (D.extraMonths || []).forEach(m => s.add(m));
  return [...s].sort();
}
function nextCls(ym) {
  const m = ym.match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  const n = D.rows.filter(r => monthOf(r) === ym).length + 1;
  return `${m[1].slice(2)}.${m[2]}_N${n}`;
}

const PH = {
  counts: {},
  async all() {
    return (await V24.photo('list')).photos || [];
  },
  async refreshCounts() {
    this.counts = {};
    PT = {};
    for (const p of await this.all()) {
      this.counts[p.row_id] = (this.counts[p.row_id] || 0) + 1;
      TH_C.set(p.id, p.thumbnail_data_url);
      (PT[p.row_id] = PT[p.row_id] || []).push({ id: p.id, url: p.thumbnail_data_url });
    }
  },
  async ofRow(rowId) {
    const meta = (await this.all()).filter(p => p.row_id === rowId);
    const rows = await Promise.all(
      meta.map(async x => {
        const p = (await V24.photo('get', { id: x.id })).photo;
        return {
          id: p.id,
          rowId: p.row_id,
          t: p.taken_at,
          cap: p.caption,
          name: p.filename,
          w: p.width,
          h: p.height,
          blob: await (await fetch(p.photo_data_url)).blob()
        };
      })
    );
    return rows.sort((a, b) => a.t - b.t);
  },
  async put(p) {
    if (!canWrite()) return false;
    try {
      await V24.flush();
      const [url, thumbnail] = await Promise.all([blobAsURL(p.blob), makeThumb(p.blob)]);
      await V24.photo('put', {
        id: p.id,
        row_id: p.rowId,
        taken_at: p.t,
        caption: p.cap || '',
        filename: p.name || '',
        width: p.w || 0,
        height: p.h || 0,
        photo_data_url: url,
        thumbnail_data_url: thumbnail
      });
      return true;
    } catch (e) {
      toast('사진 저장 실패: ' + e.message, 8000);
      return false;
    }
  },
  async del(id) {
    if (!canWrite()) throw Error('사진 삭제 권한이 없습니다.');
    await V24.photo('delete', { id });
  }
};
const TH_C = new Map();
let PT = {};
async function makeThumb(blob, max = 240) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)),
    h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, w, h);
  x.drawImage(bmp, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.72);
}
async function compress(file, max = 1600, q = 0.82) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    bmp = await createImageBitmap(file);
  }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k),
    h = Math.round(bmp.height * k);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, w, h);
  x.drawImage(bmp, 0, 0, w, h);
  return new Promise(r => c.toBlob(b => r({ blob: b, w, h }), 'image/jpeg', q));
}

// ---------- 화면 ----------
let trFilter = '',
  trSort = false;
const tradeOf = r => (r.trade || '').trim() || '공종 미지정';
function scopeRows() {
  let rs = sortedRows();
  if (sel !== 'ALL') rs = rs.filter(r => monthOf(r) === sel);
  return rs;
}
function visibleRows() {
  let rs = scopeRows();
  if (trFilter && !rs.some(r => tradeOf(r) === trFilter)) trFilter = '';
  if (trFilter) rs = rs.filter(r => tradeOf(r) === trFilter);
  if (onlyMiss) rs = rs.filter(r => missOf(r).length);
  if (trSort) {
    const o = new Map(rs.map((r, i) => [r.id, i]));
    rs = [...rs].sort((a, b) => tradeOf(a).localeCompare(tradeOf(b), 'ko') || o.get(a.id) - o.get(b.id));
  }
  return rs;
}
function renderMonths() {
  const ms = monthsList();
  $('months').innerHTML =
    `<button data-m="ALL" class="${sel === 'ALL' ? 'on' : ''}">전체<span class="mc">${D.rows.length}</span></button>` +
    ms
      .map(
        m =>
          `<button data-m="${esc(m)}" class="${sel === m ? 'on' : ''}">${esc(ymLabel(m))}<span class="mc">${D.rows.filter(r => monthOf(r) === m).length}</span></button>`
      )
      .join('') +
    (canEdit() ? '<button data-m="+">＋ 새 달</button>' : '');
}
function renderSum() {
  const rs = (sel === 'ALL' ? D.rows : D.rows.filter(r => monthOf(r) === sel)).filter(r => !isBlank(r));
  const c = { prop: 0, orig: 0, photo: 0, mail: 0, sub: 0 };
  let any = 0;
  rs.forEach(r => {
    const m = missOf(r);
    if (m.length) any++;
    m.forEach(k => c[k]++);
  });
  $('sum').innerHTML =
    `<span class="chip">${sel === 'ALL' ? '전체' : esc(ymLabel(sel))} ${rs.length}건</span><span class="chip ${c.prop ? 'bad' : 'ok'}">위평 제안 미등록 ${c.prop}</span><span class="chip ${c.orig ? 'bad' : 'ok'}">원본 미제출 ${c.orig}</span><span class="chip ${c.photo ? 'bad' : 'ok'}">사진 미제출 ${c.photo}</span><span class="chip ${c.mail ? 'bad' : 'ok'}">메일 미송부 ${c.mail}</span><span class="chip ${c.sub ? 'bad' : 'ok'}">제출 미완료 ${c.sub}</span><span class="trbox"><select id="trSel" title="공종별로 보기"><option value="">공종 전체</option>${[
      ...new Set(scopeRows().map(tradeOf))
    ]
      .sort((a, b) => a.localeCompare(b, 'ko'))
      .map(t => `<option ${t === trFilter ? 'selected' : ''}>${esc(t)}</option>`)
      .join(
        ''
      )}</select><button class="btn ${trSort ? 'pri' : ''}" id="trSortBtn" title="공종 순서로 묶어서 정렬">${trSort ? '✔ 공종별 정렬' : '공종별 정렬'}</button></span><label><input type="checkbox" id="onlyMiss" ${onlyMiss ? 'checked' : ''}> 미비점만 보기 (${any}건)</label>${canWrite() ? (editMode ? '' : '<span class="chip">읽기 모드 · [수정]을 눌러 변경</span>') : '<span class="chip">읽기 전용</span>'}`;
  $('onlyMiss').onchange = e => {
    onlyMiss = e.target.checked;
    pg = 0;
    renderTable();
  };
  $('trSel').onchange = e => {
    trFilter = e.target.value;
    pg = 0;
    renderTable();
  };
  $('trSortBtn').onclick = () => {
    trSort = !trSort;
    pg = 0;
    renderSum();
    renderTable();
  };
}
const MAXT = 8,
  PAL = [210, 150, 28, 280, 345, 48, 178, 100, 0, 250, 320, 20];
function tcol(n) {
  n = (n || '').trim();
  if (!n) return { bg: '#f1f5f9', fg: '#64748b', bd: '#cbd5e1' };
  D.tc = D.tc || {};
  if (D.tc[n] == null) {
    const used = new Set(Object.values(D.tc));
    let i = 0;
    while (used.has(i) && i < PAL.length) i++;
    D.tc[n] = i < PAL.length ? i : Object.keys(D.tc).length % PAL.length;
    saveSoon();
  }
  const h = PAL[D.tc[n] % PAL.length];
  return { bg: `hsl(${h},78%,90%)`, fg: `hsl(${h},65%,26%)`, bd: `hsl(${h},55%,68%)` };
}
const tbStyle = n => {
  const c = tcol(n);
  return `background:${c.bg};color:${c.fg};border-color:${c.bd}`;
};
function stripHtml(id) {
  const L = PT[id] || [];
  if (!L.length) return '<div class="none">등록된 사진이 없습니다.</div>';
  const sh = L.slice(0, L.length > MAXT ? MAXT - 1 : MAXT);
  return (
    sh.map((t, i) => `<img src="${esc(t.url)}" data-act="pthumb" data-id="${esc(id)}" data-i="${i}" alt="사진 ${i + 1}">`).join('') +
    (L.length > MAXT ? `<div class="more" data-act="pview" data-id="${esc(id)}">+${L.length - MAXT + 1}</div>` : '')
  );
}
function photoBox(r, ed) {
  const n = PH.counts[r.id] || 0;
  return `<div class="phh"><b>위험성평가 사진 ${n}장</b>${ed ? `<button class="btn dk" data-act="padd" data-id="${esc(r.id)}">＋ 사진 추가</button>` : ''}<button class="btn" data-act="pview" data-id="${esc(r.id)}">전체보기</button></div><div class="pstrip">${stripHtml(r.id)}</div>`;
}
function rowThumbs(id) {
  const L = (PT[id] || []).filter(t => t.url);
  if (!L.length) return '<span class="pn">사진 없음</span>';
  return `<span class="th1"><img src="${esc(L[0].url)}" data-act="pthumb" data-id="${esc(id)}" data-i="0">${L.length > 1 ? `<b class="thn" data-act="pview" data-id="${esc(id)}">+${L.length - 1}</b>` : ''}</span>`;
}
function refreshStrip(id) {
  const r = D.rows.find(x => x.id === id),
    c = document.querySelector(`[data-row="${CSS.escape(String(id))}"]`);
  if (!r || !c) return;
  c.querySelector('.pbox').innerHTML = photoBox(r, canEdit());
  c.querySelector('.rp').innerHTML = rowThumbs(id);
}
let pg = 0,
  PSZ = 8,
  openIds = new Set();
function calcPS() {
  // 모바일 자연 높이 레이아웃에서는 컨테이너 높이에 따라 페이지 수가 변하지 않게 2건 고정.
  if (window.innerWidth <= 600) return 2;
  const w = $('wrap'),
    mob = window.innerWidth <= 900,
    rowH = mob ? 308 : 106;
  return Math.max(mob ? 2 : 3, Math.floor((w.clientHeight - 8) / rowH));
}
function renderPager(total, pages, from, to) {
  const pgr = $('pager');
  if (!total) {
    pgr.innerHTML = '';
    pgr.style.display = 'none';
    return;
  }
  pgr.style.display = 'flex';
  pgr.innerHTML = `<button class="btn" id="pgPrev" ${pg <= 0 ? 'disabled' : ''}>◀ 이전</button><span>${pg + 1} / ${pages} 쪽<small>${from}–${to} / 총 ${total}건</small></span><button class="btn" id="pgNext" ${pg >= pages - 1 ? 'disabled' : ''}>다음 ▶</button>`;
  $('pgPrev').onclick = () => goPg(pg - 1);
  $('pgNext').onclick = () => goPg(pg + 1);
}
function goPg(n) {
  pg = n;
  renderTable();
  $('wrap').scrollTop = 0;
  // 부모 포털의 전체 페이지를 평가 내용 시작 위치로 이동합니다(서버 요청 없음).
  if (window.innerWidth <= 600 && window.parent !== window) {
    requestAnimationFrame(() => {
      window.parent.postMessage(
        {
          type: 'she:onepage:page-change',
          offset: Math.max(0, Math.round($('wrap').getBoundingClientRect().top))
        },
        location.origin
      );
    });
  }
}
function renderTable() {
  const all = visibleRows(),
    ed = canEdit(),
    dis = ed ? '' : 'disabled';
  if (!all.length) {
    $('wrap').innerHTML =
      `<div class="empty">${onlyMiss ? '미비점이 있는 항목이 없습니다. ' : '등록된 항목이 없습니다.'}${canWrite() ? '<br><br><button class="btn pri" id="addBtn2">＋ 항목 추가</button>' : ''}</div>`;
    const b = $('addBtn2');
    if (b) b.onclick = addRow;
    renderPager(0);
    return;
  }
  $('pager').style.display = 'flex';
  PSZ = calcPS();
  const pages = Math.max(1, Math.ceil(all.length / PSZ));
  pg = Math.min(Math.max(0, pg), pages - 1);
  const rs = all.slice(pg * PSZ, pg * PSZ + PSZ);
  const idx = numMap(sel);
  const trades = [...new Set(D.rows.map(r => (r.trade || '').trim()).filter(Boolean))];
  const trCell = r => {
    const cur = (r.trade || '').trim();
    if (manualTrade.has(r.id))
      return `<input class="tin" type="text" data-id="${esc(r.id)}" data-f="trade" value="${esc(r.trade)}" placeholder="새 공종 입력" title="공종 수기 입력" autocomplete="off">`;
    return `<select class="tin" data-id="${esc(r.id)}" data-f="trade" title="공종">${cur && !trades.includes(cur) ? `<option value="${esc(cur)}" selected>${esc(cur)}</option>` : ''}<option value="" ${cur ? '' : 'selected'}>공종 선택</option>${trades.map(t => `<option value="${esc(t)}" ${t === cur ? 'selected' : ''}>${esc(t)}</option>`).join('')}<option value="__new__">공종 수기 입력</option></select>`;
  };
  const inp = (r, f, l, ph, ls) =>
    `<div><label class="fl">${l}</label><input type="text" data-id="${esc(r.id)}" data-f="${f}" value="${esc(r[f])}" ${ph ? `placeholder="${ph}"` : ''} ${ls ? `list="${ls}"` : ''} ${dis}></div>`;
  const cb = (r, f) =>
    `<input type="checkbox" data-id="${esc(r.id)}" data-f="${f}" ${r[f] ? 'checked' : ''} ${ed ? '' : 'tabindex="-1" data-readonly-check'}>`;
  $('wrap').innerHTML =
    `<datalist id="tradeList">${trades.map(t => `<option value="${esc(t)}">`).join('')}</datalist><div class="list ${ed ? 'ed' : ''}">${rs
      .map(r => {
        const m = missOf(r),
          op = openIds.has(r.id);
        return `<div class="row ${m.length ? 'rowmiss' : ''}" data-row="${esc(r.id)}">
    <div class="rl">${ed ? `<input class="no noin" data-id="${esc(r.id)}" data-f="no" value="${esc(idx.get(r.id))}" inputmode="numeric" title="번호 (비우면 자동)">` : `<span class="no">${idx.get(r.id)}</span>`}
      ${ed ? `<div class="rd edit"><input type="date" data-id="${esc(r.id)}" data-f="date" value="${esc(r.date)}" title="실시일"></div>` : `<div class="rd"><span data-v="date">${esc(dShort(r.date))}</span></div>`}
      ${ed ? trCell(r) : `<span class="tbdg" data-v="trade" data-act="tfilter" title="이 공종만 보기" style="${tbStyle(r.trade)}">${esc(r.trade) || '공종 미지정'}</span>`}
      <div class="rcw">${ed ? `<textarea class="rce ${m.length ? 'miss' : ''}" rows="2" data-c="content" data-id="${esc(r.id)}" data-f="content" placeholder="위험성평가 실시 내용을 입력하세요">${esc(r.content)}</textarea>` : `<div class="rc ${m.length ? 'miss' : ''}" data-c="content" data-v="content">${esc(r.content)}</div>`}<div class="rmx">${listChips(m)}</div></div>
      <div class="rkw"><div class="rk"><label class="ci ${m.includes('prop') ? 'miss' : ''}" data-c="prop">${cb(r, 'propOK')}<span>위평 제안</span></label><label class="ci ${m.includes('orig') ? 'miss' : ''}" data-c="orig">${cb(r, 'orig')}<span>원본</span></label><label class="ci ${m.includes('photo') ? 'miss' : ''}" data-c="photo">${cb(r, 'photoOK')}<span>사진</span></label><label class="ci ${m.includes('mail') ? 'miss' : ''}" data-c="mail">${cb(r, 'mail')}<span>메일</span></label><label class="ci ${m.includes('sub') ? 'miss' : ''}" data-c="sub">${cb(r, 'subOK')}<span>제출</span></label></div><div class="rq ${r.note && r.note.trim() ? 'has' : ''}"><b>★요청사항★</b><input type="text" data-id="${esc(r.id)}" data-f="note" value="${esc(r.note)}" ${ed ? 'placeholder="사진촬영 미비점·요청사항 입력"' : ''} ${dis}></div></div>
      <div class="rp">${rowThumbs(r.id)}</div>
      <button class="btn rb" data-act="tog" data-id="${esc(r.id)}">${op ? '접기 ▴' : '상세 ▾'}</button></div>
    <div class="rdt" ${op ? '' : 'hidden'}>
      <div class="g4">${inp(r, 'cls', '분류')}<div><label class="fl">실시일</label><input type="date" data-id="${esc(r.id)}" data-f="date" value="${esc(r.date)}" ${dis}></div>${inp(r, 'trade', '공종 (목록에서 선택 또는 직접 입력)', '공종', 'tradeList')}${inp(r, 'plan', '작업 예정일')}</div>
      <div><label class="fl">위험성평가 실시 내용</label><textarea rows="2" data-id="${esc(r.id)}" data-f="content" ${dis}>${esc(r.content)}</textarea></div>
      <div><label class="fl">참여자</label><div class="g6">${inp(r, 'tl', '팀리더')}${inp(r, 'tech', '기술인')}${inp(r, 'mgr', '공사관리자')}${inp(r, 'ssc', '물산공사')}${inp(r, 'sss', '물산안전')}${inp(r, 'extra', '추가 참여자')}</div></div>
      <div class="g4">${inp(r, 'proposal', '위험성평가 제안 (메모)', '예: 제안등록 완료')}${inp(r, 'submit', '제출일 (메모)', '예: 11/04')}${inp(r, 'apply', '위험성평가 적용')}</div>
      <div class="g4"><div><label class="fl">사진 제출 보조</label><div class="subr"><label class="na">${cb(r, 'photoNA')}해당없음</label><input type="text" data-id="${esc(r.id)}" data-f="photoNote" value="${esc(r.photoNote)}" placeholder="상태 메모 (예: ★사진요청★)" ${dis}></div></div>${inp(r, 'mailDate', '메일 송부일', '예: 11/05')}</div>
      <div class="pbox">${photoBox(r, ed)}</div>
      ${ed ? `<div><button class="del" data-act="del" data-id="${esc(r.id)}">이 항목 삭제</button></div>` : ''}
    </div></div>`;
      })
      .join('')}</div>`;
  renderPager(all.length, pages, pg * PSZ + 1, Math.min(all.length, pg * PSZ + PSZ));
  document.querySelectorAll('#wrap .rdt:not([hidden]) textarea').forEach(autosize);
}
function autosize(t) {
  t.style.height = 'auto';
  t.style.height = Math.max(t.scrollHeight, 24) + 'px';
}
function refreshRow(id) {
  const r = D.rows.find(x => x.id === id),
    c = document.querySelector(`[data-row="${CSS.escape(String(id))}"]`);
  if (!r || !c) return;
  const m = missOf(r);
  c.classList.toggle('rowmiss', m.length > 0);
  const rc = c.querySelector('[data-c=content]');
  rc.classList.toggle('miss', m.length > 0);
  c.querySelector('.rmx').innerHTML = listChips(m);
  ['prop', 'orig', 'photo', 'mail', 'sub'].forEach(k => c.querySelector(`.ci[data-c=${k}]`).classList.toggle('miss', m.includes(k)));
  renderSum();
}
function refreshHead(r) {
  const c = document.querySelector(`[data-row="${CSS.escape(String(r.id))}"]`);
  if (!c) return;
  const q = x => c.querySelector(x);
  if (q('span[data-v=date]')) q('span[data-v=date]').textContent = dShort(r.date);
  if (q('small[data-v=cls]')) q('small[data-v=cls]').textContent = r.cls || '';
  const t = q('span[data-v=trade]');
  if (t) {
    t.textContent = r.trade || '공종 미지정';
    t.style.cssText = tbStyle(r.trade);
  }
  const ct = q('div[data-v=content]');
  if (ct) ct.textContent = r.content || '';
}
$('wrap').addEventListener('input', e => {
  const el = e.target;
  if (!el.dataset.f || !canEdit() || el.tagName === 'SELECT') return;
  const r = D.rows.find(x => x.id === el.dataset.id);
  if (!r) return;
  if (el.type === 'checkbox') return;
  r[el.dataset.f] = el.value;
  document.querySelectorAll(`[data-id="${el.dataset.id}"][data-f="${el.dataset.f}"]`).forEach(o => {
    if (o !== el && o.type !== 'checkbox' && o.value !== el.value) {
      o.value = el.value;
      if (o.tagName === 'TEXTAREA') autosize(o);
    }
  });
  if (el.tagName === 'TEXTAREA') autosize(el);
  if (['cls', 'trade', 'content'].includes(el.dataset.f)) refreshHead(r);
  if (el.dataset.f === 'note') {
    const q = el.closest('.rq');
    if (q) q.classList.toggle('has', !!el.value.trim());
  }
  if (el.dataset.f === 'content') refreshRow(r.id);
  saveSoon();
});
$('wrap').addEventListener('change', e => {
  const el = e.target;
  if (!el.dataset.f || !canEdit()) return;
  const r = D.rows.find(x => x.id === el.dataset.id);
  if (!r) return;
  if (el.tagName === 'SELECT' && el.dataset.f === 'trade') {
    if (el.value === '__new__') {
      manualTrade.add(r.id);
      renderTable();
      const inp = document.querySelector(`.rl input[data-id="${CSS.escape(String(r.id))}"][data-f=trade]`);
      if (inp) {
        inp.focus();
        inp.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    r.trade = el.value;
    save();
    document.querySelectorAll(`[data-id="${CSS.escape(String(r.id))}"][data-f=trade]`).forEach(o => {
      if (o !== el && o.tagName !== 'SELECT') o.value = r.trade;
    });
    renderSum();
    return;
  }
  if (el.type === 'checkbox') {
    r[el.dataset.f] = el.checked;
    if (el.dataset.f === 'photoOK' && el.checked) r.photoNA = false;
    if (el.dataset.f === 'photoNA' && el.checked) r.photoOK = false;
    if (el.dataset.f === 'photoOK' || el.dataset.f === 'photoNA') {
      const tr = document.querySelector(`[data-row="${CSS.escape(String(r.id))}"]`);
      tr.querySelector('[data-f=photoOK]').checked = r.photoOK;
      tr.querySelector('[data-f=photoNA]').checked = r.photoNA;
    }
    save();
    refreshRow(r.id);
    return;
  }
  r[el.dataset.f] = el.value;
  save();
  if (el.dataset.f === 'date') {
    renderAll();
  } else if (el.dataset.f === 'trade') {
    renderSum();
  }
});
$('wrap').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const id = b.dataset.id;
  if (b.dataset.act === 'tfilter') {
    const row = D.rows.find(x => x.id === b.closest('.row').dataset.row);
    if (row) {
      trFilter = trFilter === tradeOf(row) ? '' : tradeOf(row);
      pg = 0;
      renderSum();
      renderTable();
    }
    return;
  }
  if (b.dataset.act === 'tog') {
    const row = b.closest('.row'),
      dt = row.querySelector('.rdt');
    const open = dt.hasAttribute('hidden');
    dt.toggleAttribute('hidden', !open);
    open ? openIds.add(id) : openIds.delete(id);
    b.textContent = open ? '접기 ▴' : '상세 ▾';
    if (open) dt.querySelectorAll('textarea').forEach(autosize);
    return;
  }
  if (b.dataset.act === 'padd') {
    photoTarget = id;
    $('fp').click();
  }
  if (b.dataset.act === 'pview') openPhotos(id);
  if (b.dataset.act === 'pthumb') {
    await openPhotos(id);
    $('mdl').style.display = 'none';
    showLb(+b.dataset.i);
  }
  if (b.dataset.act === 'del' && canEdit()) {
    const r = D.rows.find(x => x.id === id);
    if (confirm(`'${r.cls || '이 행'}' 항목을 삭제할까요? 첨부된 사진도 함께 삭제됩니다.`)) {
      for (const p of await PH.ofRow(id)) await PH.del(p.id);
      D.rows = D.rows.filter(x => x.id !== id);
      save();
      await PH.refreshCounts();
      renderAll();
    }
  }
});
function renderAll() {
  syncEditUi();
  renderMonths();
  renderSum();
  renderTable();
  $('fab').style.display = canEdit() ? '' : 'none';
}
$('months').addEventListener('click', e => {
  const b = e.target.closest('[data-m]');
  if (!b) return;
  if (b.dataset.m === '+') {
    const v = prompt(
      '추가할 달 (예: 2026-12)',
      `${new Date().getFullYear()}-${pad(new Date().getMonth() + 2 > 12 ? 1 : new Date().getMonth() + 2)}`
    );
    if (v && /^\d{4}-\d{1,2}$/.test(v.trim())) {
      const [y, m] = v.trim().split('-');
      const ym = `${y}-${pad(+m)}`;
      D.extraMonths = D.extraMonths || [];
      if (!D.extraMonths.includes(ym)) D.extraMonths.push(ym);
      sel = ym;
      pg = 0;
      save();
      renderAll();
    } else if (v) toast('형식: 2026-12');
    return;
  }
  sel = b.dataset.m;
  pg = 0;
  renderAll();
});
function addRow() {
  if (!canWrite()) return;
  editMode = true;
  const now = new Date(),
    todayYm = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  const ym = sel === 'ALL' ? todayYm : sel;
  const ds = D.rows
      .filter(x => monthOf(x) === ym)
      .map(x => x.date || '')
      .filter(Boolean)
      .sort(),
    maxD = ds.length ? ds[ds.length - 1] : '',
    today = `${todayYm}-${pad(now.getDate())}`;
  const date = ym === todayYm ? (maxD > today ? maxD : today) : maxD || `${ym}-01`; // 같은 달 맨 아래에 놓이도록 가장 늦은 날짜 이후로
  const r = blankRow({ date, cls: nextCls(ym) });
  D.rows.push(r);
  newIds.add(r.id);
  save();
  if (sel === 'ALL') sel = ym;
  onlyMiss = false;
  trFilter = '';
  trSort = false;
  pg = 0;
  const i = visibleRows().findIndex(x => x.id === r.id);
  pg = Math.floor(i / calcPS());
  renderAll();
  const el = document.querySelector(`[data-id="${CSS.escape(String(r.id))}"][data-f=content]`);
  if (el) {
    autosize(el);
    el.focus();
    el.scrollIntoView({ block: 'center' });
  }
}
$('bEdit').onclick = startEdit;
$('bNew').onclick = addRow;
$('bDone').onclick = finishEdit;
$('bUnsavedBackup').onclick = () => {
  if (!canWrite() || !D) return;
  const data = new Blob([JSON.stringify(D, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(data),
    a = document.createElement('a');
  a.href = url;
  a.download = 'ONE-PAGE_미저장기록_' + sheKstToday() + '.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
  toast('미저장 기록을 JSON 파일로 백업했습니다. 서버에 자동 반영된 것은 아닙니다.', 5000);
};
$('fab').onclick = addRow;
let rsz;
window.addEventListener('resize', () => {
  clearTimeout(rsz);
  rsz = setTimeout(() => {
    if (D && calcPS() !== PSZ) renderTable();
  }, 200);
});
document.addEventListener('keydown', e => {
  if (
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName || '') ||
    $('lb').style.display === 'flex' ||
    $('pv').style.display === 'flex' ||
    $('mdl').style.display === 'flex'
  )
    return;
  if (e.key === 'ArrowRight' && !$('pgNext')?.disabled) goPg(pg + 1);
  if (e.key === 'ArrowLeft' && !$('pgPrev')?.disabled) goPg(pg - 1);
});

// ---------- 사진 추가/확인 ----------
let photoTarget = null,
  lbList = [],
  lbIdx = 0,
  lbRow = null,
  urls = [];
$('fp').onchange = async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length || !photoTarget || !canEdit()) return;
  let n = 0;
  for (const f of files) {
    try {
      toast(`사진 처리 중… ${n + 1}/${files.length}`, 30000);
      const { blob, w, h } = await compress(f);
      const ok = await PH.put({ id: uid('p'), rowId: photoTarget, name: f.name, blob, w, h, cap: '', t: Date.now() });
      if (ok) n++;
    } catch (err) {}
  }
  await PH.refreshCounts();
  const r = D.rows.find(x => x.id === photoTarget);
  if (r && n && !r.photoOK && !r.photoNA && confirm(`사진 ${n}장을 추가했습니다.\n'사진 제출'로 체크할까요?`)) {
    r.photoOK = true;
    save();
    renderAll();
  } else refreshStrip(photoTarget);
  toast(n ? `사진 ${n}장 저장 완료` : '사진을 저장하지 못했습니다.');
  if ($('mdl').style.display === 'flex' && lbRow === photoTarget) openPhotos(photoTarget);
};
async function openPhotos(rowId) {
  const r = D.rows.find(x => x.id === rowId);
  lbRow = rowId;
  urls.forEach(u => URL.revokeObjectURL(u));
  urls = [];
  lbList = await PH.ofRow(rowId);
  $('mt').textContent = `${r.cls || ''} ${r.trade || ''} — 사진 ${lbList.length}장`;
  $('mAct').innerHTML = canEdit() ? '<button class="btn pri" id="mAdd">사진 추가</button>' : '';
  $('mb').innerHTML =
    (r.content ? `<div style="margin-bottom:10px;white-space:pre-wrap;color:#334155">${esc(r.content)}</div>` : '') +
    (lbList.length
      ? `<div class="pgrid">${lbList
          .map((p, i) => {
            const u = URL.createObjectURL(p.blob);
            urls.push(u);
            return `<div class="ph" data-i="${i}"><img src="${u}" loading="lazy">${p.cap ? `<div class="cap">${esc(p.cap)}</div>` : ''}</div>`;
          })
          .join('')}</div>`
      : '<div class="empty">등록된 사진이 없습니다.</div>');
  $('mdl').style.display = 'flex';
  const a = $('mAdd');
  if (a)
    a.onclick = () => {
      photoTarget = rowId;
      $('fp').click();
    };
}
$('mClose').onclick = () => {
  $('mdl').style.display = 'none';
  urls.forEach(u => URL.revokeObjectURL(u));
  urls = [];
};
$('mb').addEventListener('click', e => {
  const p = e.target.closest('.ph');
  if (p) showLb(+p.dataset.i);
});
function showLb(i) {
  if (!lbList.length) {
    $('lb').style.display = 'none';
    return;
  }
  lbIdx = (i + lbList.length) % lbList.length;
  const p = lbList[lbIdx];
  const u = URL.createObjectURL(p.blob);
  urls.push(u);
  $('lbImg').src = u;
  $('lbCap').value = p.cap || '';
  $('lbCap').disabled = !canEdit();
  $('lbN').textContent = `${lbIdx + 1} / ${lbList.length}`;
  const d = $('lbDl');
  d.href = u;
  d.download = p.name || 'photo.jpg';
  $('lbDel').style.display = canEdit() ? '' : 'none';
  $('lb').style.display = 'flex';
}
$('lbClose').onclick = () => {
  $('lb').style.display = 'none';
};
$('lbPrev').onclick = () => showLb(lbIdx - 1);
$('lbNext').onclick = () => showLb(lbIdx + 1);
$('lbCap').onchange = async () => {
  const p = lbList[lbIdx];
  p.cap = $('lbCap').value;
  await PH.put(p);
};
$('lbDel').onclick = async () => {
  if (!confirm('이 사진을 삭제할까요?')) return;
  const p = lbList[lbIdx];
  await PH.del(p.id);
  lbList.splice(lbIdx, 1);
  await PH.refreshCounts();
  refreshStrip(lbRow);
  if (!lbList.length) {
    $('lb').style.display = 'none';
  } else showLb(Math.min(lbIdx, lbList.length - 1));
};
let tx = null;
$('lb').addEventListener(
  'touchstart',
  e => {
    tx = e.touches[0].clientX;
  },
  { passive: true }
);
$('lb').addEventListener('touchend', e => {
  if (tx == null) return;
  const dx = e.changedTouches[0].clientX - tx;
  if (Math.abs(dx) > 60) showLb(lbIdx + (dx < 0 ? 1 : -1));
  tx = null;
});
document.addEventListener('keydown', e => {
  if ($('lb').style.display === 'flex') {
    if (e.key === 'ArrowRight') showLb(lbIdx + 1);
    if (e.key === 'ArrowLeft') showLb(lbIdx - 1);
    if (e.key === 'Escape') $('lbClose').click();
  }
});

// ---------- 인쇄 (달별 1페이지) ----------
function thumbsPrint(id) {
  const L = (PT[id] || []).filter(t => t.url);
  if (!L.length) return '';
  const sh = L.slice(0, L.length > 8 ? 7 : 8);
  return sh.map(t => `<img src="${esc(t.url)}">`).join('') + (L.length > 8 ? `<span class="pm">+${L.length - 7}</span>` : '');
}
function printTable(rs, ym) {
  const idx = numMap(ym);
  const rows = rs.filter(r => !isBlank(r));
  const c = { prop: 0, orig: 0, photo: 0, mail: 0, sub: 0 };
  rows.forEach(r => missOf(r).forEach(k => c[k]++));
  const O = v => (v ? 'O' : ''),
    pn = r => (r.photoNA ? r.photoNote || '해당없음' : r.photoOK ? 'O' : r.photoNote || '미제출');
  return `<div class="ppage"><h2>ONE - PAGE 수시 위험성평가 실시 현황 (${esc(ymLabel(ym))})</h2><div class="ps"><span>총 ${rows.length}건 · 위평 제안 미등록 ${c.prop} · 원본 미제출 ${c.orig} · 사진 미제출 ${c.photo} · 메일 미송부 ${c.mail} · 제출 미완료 ${c.sub}</span><span>출력일 ${dShort(sheKstToday())}</span></div>
  <table><thead><tr><th rowspan="2" style="width:30px">번호</th><th rowspan="2" style="width:70px">실시일</th><th rowspan="2" style="width:56px">공종</th><th rowspan="2">위험성평가 실시 내용</th><th colspan="6">참여자</th><th rowspan="2" style="width:80px">위험성평가<br>제안</th><th rowspan="2" style="width:44px">원본<br>제출</th><th rowspan="2" style="width:56px">작업<br>예정일</th><th rowspan="2" style="width:86px">현장이행<br>사진공유</th><th rowspan="2" style="width:80px">비고</th><th rowspan="2" style="width:64px">메일송부</th><th rowspan="2" style="width:64px">제출일</th><th rowspan="2" style="width:70px">위험성평가<br>적용</th><th rowspan="2" style="width:178px">위험성평가<br>사진</th></tr><tr><th style="width:44px">팀리더</th><th style="width:50px">기술인</th><th style="width:48px">공사<br>관리자</th><th style="width:44px">물산<br>공사</th><th style="width:44px">물산<br>안전</th><th style="width:44px">추가</th></tr></thead><tbody>${rows
    .map(r => {
      const m = missOf(r);
      const mc = k => (m.includes(k) ? ' miss' : '');
      return `<tr><td>${idx.get(r.id)}</td><td>${esc(dShort(r.date))}</td><td style="${tbStyle(r.trade)};font-weight:700">${esc(r.trade)}</td><td class="l${m.length ? ' miss' : ''}">${esc(r.content)}${m.length ? `<span class="mt">${missChips(m)}</span>` : ''}</td><td>${esc(r.tl)}</td><td>${esc(r.tech)}</td><td>${esc(r.mgr)}</td><td>${esc(r.ssc)}</td><td>${esc(r.sss)}</td><td>${esc(r.extra)}</td><td class="${mc('prop').trim()}">${r.propOK ? '✓ ' : ''}${esc(r.proposal)}</td><td class="${mc('orig').trim()}">${O(r.orig)}</td><td>${esc(r.plan)}</td><td class="${mc('photo').trim()}">${esc(pn(r))}${PH.counts[r.id] ? `<br>(사진 ${PH.counts[r.id]})` : ''}</td><td>${esc(r.note)}</td><td class="${mc('mail').trim()}">${O(r.mail)}${r.mailDate ? '<br>' + esc(r.mailDate) : ''}</td><td>${r.subOK ? '✓ ' : ''}${esc(r.submit)}</td><td>${esc(r.apply)}</td><td class="ptd">${thumbsPrint(r.id)}</td></tr>`;
    })
    .join('')}</tbody></table>
  <div class="leg"><i></i>연한 자주색 = 원본 제출 · 사진 제출 · 메일 송부 중 미이행 항목 (해당 칸과 위험성평가 내용 칸에 표시)</div></div>`;
}
function cardPage(rs, ym) {
  const idx = numMap(ym),
    rows = rs.filter(r => !isBlank(r)),
    c = { prop: 0, orig: 0, photo: 0, mail: 0, sub: 0 };
  rows.forEach(r => missOf(r).forEach(k => c[k]++));
  const ck = (on, bad, l) => `<span class="ck ${on ? 'on' : ''} ${bad ? 'bad' : ''}"><i>${on ? '✓' : ''}</i>${l}</span>`;
  const ph = id => {
    const L = (PT[id] || []).filter(t => t.url);
    if (!L.length) return '<span class="pn">사진 없음</span>';
    const sh = L.slice(0, L.length > 2 ? 1 : 2);
    return (
      sh.map(t => `<img src="${esc(t.url)}">`).join('') + (L.length > sh.length ? `<span class="pm">+${L.length - sh.length}</span>` : '')
    );
  };
  return `<div class="ppage cv"><h2>ONE - PAGE 수시 위험성평가 실시 현황 (${esc(ymLabel(ym))})</h2><div class="ps"><span>총 ${rows.length}건 · 위평 제안 미등록 ${c.prop} · 원본 미제출 ${c.orig} · 사진 미제출 ${c.photo} · 메일 미송부 ${c.mail} · 제출 미완료 ${c.sub}</span><span>출력일 ${dShort(sheKstToday())}</span></div>
  ${rows
    .map(r => {
      const m = missOf(r);
      return `<div class="cr ${m.length ? 'm' : ''}"><span class="no">${idx.get(r.id)}</span><div class="dt"><b>${esc(dShort(r.date))}</b></div><span class="tb" style="${tbStyle(r.trade)}">${esc(r.trade) || '공종 미지정'}</span><div class="ct ${m.length ? 'miss' : ''}">${esc(r.content)}${r.note && r.note.trim() ? `<div class="rqn">★요청사항★ ${esc(r.note)}</div>` : ''}</div><div class="mx">${missChips(m)}</div><div class="cks">${ck(r.propOK, m.includes('prop'), '위평 제안')}${ck(r.orig, m.includes('orig'), '원본')}${ck(r.photoOK, m.includes('photo'), '사진')}${ck(r.mail, m.includes('mail'), '메일')}${ck(r.subOK, m.includes('sub'), '제출')}</div><div class="cph">${ph(r.id)}</div></div>`;
    })
    .join('')}</div>`;
}
let pvMode = (() => {
  try {
    return localStorage.getItem('HANYANG_OP_PVMODE') === 'card' ? 'card' : 'table';
  } catch (e) {
    return 'table';
  }
})();
const pageHtml = (rs, ym, mode) => (mode === 'card' ? cardPage : printTable)(rs, ym);
function fitPages() {
  const PW = 1062,
    PH_ = 720;
  document.querySelectorAll('#printArea .ppage').forEach(p => {
    p.style.zoom = 1;
    const h = p.scrollHeight;
    const k = p.classList.contains('cv') ? PW / 1500 : Math.min(PW / 1500, PH_ / h);
    p.style.zoom = k;
  });
}
function doPrint(list, mode) {
  const pa = $('printArea');
  pa.style.cssText = 'display:block;position:absolute;left:-99999px;top:0';
  pa.innerHTML = list
    .map(ym =>
      pageHtml(
        sortedRows().filter(r => monthOf(r) === ym),
        ym,
        mode
      )
    )
    .join('');
  fitPages();
  pa.style.cssText = '';
  setTimeout(() => {
    window.print();
  }, 60);
}
window.addEventListener('afterprint', () => {
  $('printArea').innerHTML = '';
});
$('bPrint').onclick = () => {
  const ym = sel === 'ALL' ? monthsList().slice(-1)[0] : sel;
  if (!ym) return toast('출력할 달이 없습니다.');
  if (sel === 'ALL') toast(`가장 최근 달(${ymLabel(ym)})을 출력합니다. 다른 달은 위에서 달을 선택하세요.`);
  doPrint([ym]);
};
$('bPrintAll').onclick = () => {
  const ms = monthsList().filter(m => D.rows.some(r => monthOf(r) === m && !isBlank(r)));
  if (!ms.length) return toast('출력할 내용이 없습니다.');
  doPrint(ms);
};

// ---------- 월 한페이지 화면 보기 / 이미지 저장 ----------
let pvYm = null,
  pvScale = 0;
function openPreview(ym) {
  if (!ym) return toast('볼 달이 없습니다.');
  pvYm = ym;
  pvScale = 0;
  $('pv').style.display = 'flex';
  drawPreview();
}
function drawPreview() {
  const ms = monthsList();
  $('pvTitle').textContent = ymLabel(pvYm);
  const b = $('pvb');
  b.innerHTML = pageHtml(
    sortedRows().filter(r => monthOf(r) === pvYm),
    pvYm,
    pvMode
  );
  const pg = b.firstElementChild;
  $('pvMode').textContent = pvMode === 'card' ? '엑셀 표 보기' : '디자인 보기';
  pg.style.zoom = 1;
  const fit = Math.min(1, (b.clientWidth - 24 - 28) / 1500);
  const k = pvScale || fit;
  pg.style.zoom = k;
  b.scrollTop = 0;
  $('pvPrev').disabled = ms.indexOf(pvYm) <= 0;
  $('pvNext').disabled = ms.indexOf(pvYm) >= ms.length - 1;
}
$('bView').onclick = () => openPreview(sel === 'ALL' ? monthsList().slice(-1)[0] : sel);
$('pvClose').onclick = () => {
  $('pv').style.display = 'none';
};
$('pvPrev').onclick = () => {
  const ms = monthsList(),
    i = ms.indexOf(pvYm);
  if (i > 0) {
    pvYm = ms[i - 1];
    drawPreview();
  }
};
$('pvNext').onclick = () => {
  const ms = monthsList(),
    i = ms.indexOf(pvYm);
  if (i < ms.length - 1) {
    pvYm = ms[i + 1];
    drawPreview();
  }
};
const curK = () => parseFloat($('pvb').firstElementChild.style.zoom) || 1;
$('pvZi').onclick = () => {
  pvScale = Math.min(2, curK() * 1.25);
  drawPreview();
};
$('pvZo').onclick = () => {
  pvScale = Math.max(0.2, curK() / 1.25);
  drawPreview();
};
$('pvFit').onclick = () => {
  pvScale = 0;
  drawPreview();
};
$('pvPrint').onclick = () => {
  $('pv').style.display = 'none';
  doPrint([pvYm], pvMode);
};
$('pvMode').onclick = () => {
  pvMode = pvMode === 'card' ? 'table' : 'card';
  try {
    localStorage.setItem('HANYANG_OP_PVMODE', pvMode);
  } catch (e) {}
  drawPreview();
};
function pageCss() {
  let c = '';
  for (const sh of document.styleSheets) {
    try {
      for (const r of sh.cssRules) {
        if (r.selectorText && r.selectorText.includes('.ppage')) c += r.cssText + '\n';
      }
    } catch (e) {}
  }
  return c.replace(/var\(--miss\)/g, '#ead9f7');
}
async function pagePng(ym) {
  const tmp = document.createElement('div');
  tmp.style.cssText = 'position:absolute;left:-99999px;top:0';
  tmp.innerHTML = pageHtml(
    sortedRows().filter(r => monthOf(r) === ym),
    ym,
    pvMode
  );
  document.body.appendChild(tmp);
  const pg = tmp.firstElementChild;
  const h = Math.ceil(pg.getBoundingClientRect().height) + 36;
  pg.style.padding = '10px';
  const xml = new XMLSerializer().serializeToString(pg);
  tmp.remove();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1520" height="${h}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${pageCss().replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${xml}</div></foreignObject></svg>`;
  const img = new Image();
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = rej;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  const S = 2,
    c = document.createElement('canvas');
  c.width = 1520 * S;
  c.height = h * S;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.scale(S, S);
  x.drawImage(img, 0, 0);
  return new Promise(r => c.toBlob(r, 'image/png'));
}
$('pvPng').onclick = async () => {
  try {
    toast('이미지를 만드는 중…', 20000);
    const blob = await pagePng(pvYm);
    if (!blob) throw 0;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ONE-PAGE_위험성평가_${pvYm}.png`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 3000);
    toast('이미지를 저장했습니다.');
  } catch (e) {
    toast('이미지 저장에 실패했습니다. 출력의 "PDF로 저장"을 이용해 주세요.');
  }
};
window.__op2 = { pagePng };

// ---------- 월별 사진 PDF ----------
let onepagePdfRendererPending = null;
function ensureOnepagePdfRenderer() {
  const ready = () =>
    window.EHSOnepagePdfRenderer?.version === '20261211-onepage-split4' && typeof window.EHSOnepagePdfRenderer.render === 'function';
  if (ready()) return Promise.resolve(window.EHSOnepagePdfRenderer);
  if (onepagePdfRendererPending) return onepagePdfRendererPending;
  onepagePdfRendererPending = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './onepage-photo-pdf-renderer.js?v=20261211-onepage-split4';
    script.async = true;
    let done = false,
      timer = null;
    const finish = error => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      script.onload = script.onerror = null;
      if (error) {
        script.remove();
        reject(error);
      } else resolve(window.EHSOnepagePdfRenderer);
    };
    script.onload = () => finish(ready() ? null : new Error('사진 PDF 모듈 초기화 실패'));
    script.onerror = () => finish(new Error('사진 PDF 모듈 로딩 실패'));
    timer = setTimeout(() => finish(new Error('사진 PDF 모듈 로딩 시간 초과')), 20000);
    try {
      document.head.appendChild(script);
    } catch (error) {
      finish(error);
    }
  }).finally(() => {
    onepagePdfRendererPending = null;
  });
  return onepagePdfRendererPending;
}
function onepagePhotoPdfCurrent() {
  return (
    !!V24.token &&
    V24.token === sessionStorage.getItem('she_v24_opaque_session_test') &&
    document.body.dataset.v24Ready === 'true' &&
    V24.account?.status === 'approved'
  );
}
function requireOnepagePhotoPdfCurrent() {
  if (!onepagePhotoPdfCurrent()) throw Error('로그인 세션이 변경되었습니다. 다시 접속하세요.');
}
async function monthPdfBytes(ym, onProg) {
  requireOnepagePhotoPdfCurrent();
  const rows = sortedRows()
    .filter(r => monthOf(r) === ym && !isBlank(r))
    .map(r => ({ ...r }));
  if (!rows.length) return null;
  const wanted = new Set(rows.map(r => r.id)),
    all = await PH.all(),
    grouped = new Map();
  requireOnepagePhotoPdfCurrent();
  for (const p of all) {
    if (!wanted.has(p.row_id)) continue;
    let list = grouped.get(p.row_id);
    if (!list) grouped.set(p.row_id, (list = []));
    list.push(p);
  }
  const items = rows.map(r => ({ r, ph: (grouped.get(r.id) || []).sort((a, b) => a.taken_at - b.taken_at) })).filter(x => x.ph.length);
  if (!items.length) return null;
  const renderer = await ensureOnepagePdfRenderer();
  requireOnepagePhotoPdfCurrent();
  return renderer.render(items, ym, onProg, { requireOnepagePhotoPdfCurrent, getPhoto: id => V24.photo('get', { id }), ymLabel, dShort });
}
let onepagePhotoPdfBusy = false;
$('bPhotoPdf').onclick = async () => {
  const ym = sel === 'ALL' ? monthsList().slice(-1)[0] : sel;
  if (!ym || onepagePhotoPdfBusy || !onepagePhotoPdfCurrent()) return;
  onepagePhotoPdfBusy = true;
  $('bPhotoPdf').disabled = true;
  toast('사진 PDF를 만드는 중…', 60000);
  try {
    const bytes = await monthPdfBytes(ym, (a, b) => toast(`사진 PDF 만드는 중… ${a}/${b}쪽`, 60000));
    requireOnepagePhotoPdfCurrent();
    if (!bytes) return toast(`${ymLabel(ym)}에 등록된 사진이 없습니다.`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    a.download = `ONE-PAGE_현장이행사진_${ym}.pdf`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 3000);
    toast(`${ymLabel(ym)} 사진 PDF를 저장했습니다.`);
  } catch (e) {
    toast('PDF 생성 중 오류가 발생했습니다. ' + (e?.message || ''));
  } finally {
    onepagePhotoPdfBusy = false;
    $('bPhotoPdf').disabled = false;
  }
};

// ---------- 엑셀 가져오기 / 내보내기 ----------
const OX = v =>
  String(v || '')
    .trim()
    .toUpperCase() === 'O';
const toIso = v => {
  const m = String(v || '')
    .trim()
    .match(/^(\d{2})\.(\d{1,2})\.(\d{1,2})$/);
  return m ? `20${m[1]}-${pad(+m[2])}-${pad(+m[3])}` : '';
};
let onepageExcelBusy = false;
function onepageExcelCurrent(write = false) {
  return (
    !!V24.token &&
    V24.token === sessionStorage.getItem('she_v24_opaque_session_test') &&
    document.body.dataset.v24Ready === 'true' &&
    (!write || canWrite())
  );
}
async function runOnepageExcel(write, work) {
  if (onepageExcelBusy || !onepageExcelCurrent(write)) return;
  onepageExcelBusy = true;
  try {
    if (!window.XLSX) toast('엑셀 처리 기능 불러오는 중…', 25000);
    const XLSX = await window.EHSLibs.ensure('xlsx');
    if ($('toast').textContent === '엑셀 처리 기능 불러오는 중…') {
      clearTimeout(toast.t);
      $('toast').style.display = 'none';
    }
    if (!onepageExcelCurrent(write)) return;
    await work(XLSX);
  } catch (error) {
    toast(error?.message || '엑셀 처리 중 오류가 발생했습니다.');
  } finally {
    onepageExcelBusy = false;
  }
}
$('bImport').onclick = () => {
  if (!canWrite()) return toast('읽기 전용 계정은 가져올 수 없습니다.');
  if (!onepageExcelBusy) $('fx').click();
};
$('fx').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !canWrite()) return;
  await runOnepageExcel(true, async XLSX => {
    const buffer = await f.arrayBuffer();
    if (!onepageExcelCurrent(true)) return;
    const wb = XLSX.read(buffer, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const A = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: true });
    let hr = -1,
      c0 = -1;
    for (let i = 0; i < Math.min(A.length, 15); i++) {
      const j = A[i].findIndex(v => String(v).replace(/\s/g, '') === '분류');
      if (j >= 0) {
        hr = i;
        c0 = j;
        break;
      }
    }
    if (hr < 0) return toast('표 머리글(분류)을 찾지 못했습니다.');
    const hasSub = String((A[hr + 1] && A[hr + 1][c0 + 4]) || '').includes('팀리더');
    const newL = [A[hr], A[hr + 1] || []].some(h => String(h[c0 + 18] || '').replace(/\s/g, '') === '완료일');
    const start = hr + (hasSub ? 2 : 1);
    const got = [];
    for (let i = start; i < A.length; i++) {
      const a = A[i];
      const g = k =>
        String(a[c0 + k] == null ? '' : a[c0 + k])
          .replace(/\r/g, '')
          .trim();
      const dash = s => (s === '-' ? '' : s);
      if (!g(3)) continue;
      const P = g(13);
      got.push(
        blankRow({
          cls: g(0),
          date: toIso(g(1)),
          trade: g(2),
          content: g(3),
          tl: dash(g(4)),
          tech: dash(g(5)),
          mgr: dash(g(6)),
          ssc: dash(g(7)),
          sss: dash(g(8)),
          extra: dash(g(9)),
          proposal: g(10),
          propOK: subGuess(g(10)),
          orig: OX(g(11)),
          plan: g(12),
          photoNote: P === 'O' ? '' : P,
          photoOK: P === 'O',
          photoNA: /^(작업미실시|작업방법)/.test(P),
          note: dash(g(14)),
          mail: OX(g(15)),
          mailDate: dash(g(16)),
          submit: newL ? dash(g(18)) : g(17),
          subOK: newL ? OX(g(17)) : subGuess(g(17)),
          apply: g(newL ? 19 : 18).replace(/\n/g, ' ')
        })
      );
    }
    const key = r => [r.cls, r.date, r.content].join('|');
    const have = new Set(D.rows.map(key));
    const add = got.filter(r => !have.has(key(r)));
    if (!got.length) return toast('가져올 행이 없습니다.');
    if (!confirm(`엑셀에서 ${got.length}건을 읽었습니다. (이미 있는 ${got.length - add.length}건 제외)\n${add.length}건을 추가할까요?`))
      return;
    if (!onepageExcelCurrent(true)) return;
    D.rows.push(...add);
    save();
    renderAll();
    toast(`${add.length}건을 가져왔습니다.`);
  });
};
$('bExport').onclick = () => {
  if (window.SHEMobileExportGuard?.block('onepage_excel')) return;
  void runOnepageExcel(false, async XLSX => {
    if (window.SHEMobileExportGuard?.block('onepage_excel')) return;
    const rows = sortedRows().filter(r => !isBlank(r));
    const aoa = [
      [],
      ['', 'ONE - PAGE 수시 위험성평가 실시 현황'],
      [],
      [
        '',
        '번호',
        '분류',
        '위험성평가 실시일',
        '공종',
        '위험성평가 실시 내용',
        '팀리더',
        '기술인',
        '공사관리자',
        '물산공사',
        '물산안전',
        '추가 참여자',
        '위험성평가 제안',
        '원본 사무실 제출',
        '작업 예정일',
        '현장이행 사진공유',
        '비고',
        '메일송부',
        '완료일',
        '제출',
        '완료일',
        '위험성평가 적용',
        '미비점'
      ]
    ];
    rows.forEach((r, i) =>
      aoa.push([
        '',
        (r.no != null && String(r.no).trim()) || i + 1,
        r.cls,
        dShort(r.date),
        r.trade,
        r.content,
        r.tl || '-',
        r.tech || '-',
        r.mgr || '-',
        r.ssc || '-',
        r.sss || '-',
        r.extra || '-',
        r.propOK ? (subGuess(r.proposal) ? r.proposal : '제안등록 완료') : subGuess(r.proposal) ? '' : r.proposal,
        r.orig ? 'O' : '',
        r.plan,
        r.photoOK ? 'O' : r.photoNote || (r.photoNA ? '해당없음' : ''),
        r.note || '-',
        r.mail ? 'O' : '',
        r.mailDate,
        r.subOK ? 'O' : '',
        r.submit,
        r.apply,
        missOf(r)
          .map(k => MLAB[k])
          .join(', ')
      ])
    );
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 2 },
      { wch: 6 },
      { wch: 11 },
      { wch: 12 },
      { wch: 10 },
      { wch: 60 },
      { wch: 9 },
      { wch: 12 },
      { wch: 10 },
      { wch: 9 },
      { wch: 9 },
      { wch: 10 },
      { wch: 14 },
      { wch: 10 },
      { wch: 11 },
      { wch: 16 },
      { wch: 16 },
      { wch: 8 },
      { wch: 12 },
      { wch: 8 },
      { wch: 14 },
      { wch: 16 },
      { wch: 18 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '현장수시');
    XLSX.writeFile(wb, `ONE-PAGE_수시위험성평가_${sheKstToday()}.xlsx`);
  });
};

// ---------- V24 서버 데이터 확인 후 ONE-PAGE 활성화 ----------
(async () => {
  try {
    D = await V24.init();
    D.rows.forEach(r => {
      if (r.subOK === undefined) r.subOK = subGuess(r.submit);
      if (r.propOK === undefined) r.propOK = subGuess(r.proposal);
    });
    await PH.refreshCounts();
    const ms = monthsList(),
      now = new Date(),
      cur = now.getFullYear() + '-' + pad(now.getMonth() + 1);
    sel = ms.includes(cur) ? cur : ms.slice(-1)[0] || 'ALL';
    document.body.dataset.v24Ready = 'true';
    const status = $('onepageConnection');
    status.textContent = 'V24 서버 연결 · ' + D.rows.length + '건 · ' + (canWrite() ? '조회·수정' : '조회 전용');
    renderAll();
  } catch (e) {
    document.body.dataset.v24Ready = 'false';
    const status = $('onepageConnection');
    status.textContent = '' + e.message;
    status.style.color = '#b91c1c';
  }
})();
window.__op = {
  get D() {
    return D;
  },
  PH,
  monthPdfBytes,
  compress,
  monthsList
};
