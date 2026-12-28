/* 일일테마점검: reads the registered PPTX form and fills it, so the monthly file keeps the exact
   layout of the original. No form text lives in this file: the form is company-confidential and is
   served by she-v24-theme after login. Uses the JSZip inside vendor/pptxgen (window.JSZip). */
(() => {
  "use strict";
  const A = "http://schemas.openxmlformats.org/drawingml/2006/main",
    P = "http://schemas.openxmlformats.org/presentationml/2006/main",
    R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    REL = "http://schemas.openxmlformats.org/package/2006/relationships";
  const DAYS = [
    ["mon", "월"],
    ["tue", "화"],
    ["wed", "수"],
    ["thu", "목"],
    ["fri", "금"]
  ];
  const clean = v => String(v ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, "");
  const squash = v => clean(v).replace(/\s+/g, "");
  const parse = text => {
    const d = new DOMParser().parseFromString(text, "application/xml");
    if (d.getElementsByTagName("parsererror").length) throw Error("PPTX 내용을 읽을 수 없습니다.");
    return d;
  };
  const write = d => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + new XMLSerializer().serializeToString(d.documentElement);
  const kids = (n, name) => [...n.children].filter(x => x.namespaceURI === A && x.localName === name);
  const text = n =>
    [...n.getElementsByTagNameNS(A, "p")]
      .map(p => [...p.getElementsByTagNameNS(A, "t")].map(t => t.textContent).join(""))
      .join("\n")
      .trim();
  const span = c => Number(c.getAttribute("gridSpan")) || 1;
  async function read(zip, name) {
    const f = zip.file(name);
    if (!f) throw Error("PPTX 구성 파일이 없습니다: " + name);
    return f.async("string");
  }
  const relsOf = name => name.replace(/([^/]+)$/, "_rels/$1.rels");
  const resolve = (from, target) => {
    if (target.startsWith("/")) return target.slice(1);
    const out = from.split("/").slice(0, -1);
    for (const x of target.split("/")) {
      if (x === "..") out.pop();
      else if (x !== ".") out.push(x);
    }
    return out.join("/");
  };
  async function slidePaths(zip) {
    const doc = parse(await read(zip, "ppt/presentation.xml")),
      rels = parse(await read(zip, "ppt/_rels/presentation.xml.rels"));
    const map = new Map([...rels.getElementsByTagNameNS(REL, "Relationship")].map(r => [r.getAttribute("Id"), r.getAttribute("Target")]));
    return [...doc.getElementsByTagNameNS(P, "sldId")].map(s => resolve("ppt/presentation.xml", map.get(s.getAttributeNS(R, "id"))));
  }
  // Finds the cells of one check sheet by their labels, never by fixed positions.
  function locate(doc) {
    const tbl = doc.getElementsByTagNameNS(A, "tbl")[0];
    if (!tbl) throw Error("점검표 표를 찾을 수 없습니다.");
    const rows = kids(tbl, "tr"),
      cells = rows.map(r => kids(r, "tc")),
      names = cells.map(r => r.map(c => squash(text(c))));
    const head = names.findIndex(r => r.includes("점검수") && r.includes("양호") && r.includes("불량"));
    const photo = names.findIndex((r, i) => i > head && r.some(x => x === "점검사진") && r.some(x => x === "조치사진"));
    if (head < 1 || photo < head + 2 || !rows[photo + 1]) throw Error("점검수 · 양호 · 불량 · 점검사진 · 조치사진 칸을 확인하세요.");
    const col = (f, label) => {
      const i = names[head].findIndex(f);
      if (i < 0) throw Error(label + " 칸을 찾을 수 없습니다.");
      return i;
    };
    const cols = {
      no: 0,
      text: col(x => x === "점검내용", "점검내용"),
      t: col(x => x === "점검수", "점검수"),
      g: col(x => x === "양호", "양호"),
      b: col(x => x === "불량", "불량"),
      n: col(x => x.startsWith("불합리"), "불합리 내용")
    };
    const field = label => {
      for (let r = 0; r < head; r++) {
        const i = names[r].indexOf(label);
        if (i >= 0) {
          let j = i + 1;
          while (cells[r][j]?.getAttribute("hMerge") === "1") j++;
          return cells[r][j] || null;
        }
      }
      return null;
    };
    return { tbl, rows, cells, names, head, photo, cols, field };
  }
  function describe(doc) {
    const loc = locate(doc),
      { cells, head, photo, cols, field } = loc;
    const outside = [...doc.getElementsByTagNameNS(P, "sp")].map(text),
      day = DAYS.find(([, k]) => outside.some(t => t.includes(k + "요일")));
    // A weekly sheet names no weekday; its key (w1, w2 …) comes from its place among the weekly slides.
    const week = !day && outside.some(t => /주간\s*테마\s*점검/.test(t));
    if (!day && !week) return null;
    if (!field("점검기간") || !field("점검자"))
      throw Error((day ? day[1] + "요일" : "주간") + " 양식의 점검기간 · 점검자 칸을 확인하세요.");
    const items = [];
    for (let r = head + 1; r < photo; r++) {
      const raw = cells[r][cols.text].textContent;
      items.push({
        no: clean(text(cells[r][cols.no])),
        text: clean(text(cells[r][cols.text])).replace(/^\s*-\s*/, ""),
        sub: /^\s*-\s/.test(raw)
      });
    }
    const value = l => {
      const c = field(l);
      return c ? clean(text(c)) : "";
    };
    return {
      day: day ? day[0] : "week",
      form: {
        title: clean(text(cells[0][0])),
        basis: clean(outside.find(t => /근거/.test(t)) || ""),
        site: value("현장명"),
        manager: value("현장소장"),
        items
      }
    };
  }
  async function open(data) {
    const Z = window.JSZip;
    if (!Z) throw Error("PPTX 처리 라이브러리를 불러오지 못했습니다.");
    try {
      return await Z.loadAsync(data);
    } catch {
      throw Error("PPTX 파일을 열 수 없습니다.");
    }
  }
  /** Reads a form file: the five day sheets {mon:{title,basis,site,manager,items:[{no,text,sub}]},…}, weekly sheets {w1:…}, or both. */
  async function readForm(data) {
    const zip = await open(data),
      forms = {};
    let weeks = 0;
    for (const path of await slidePaths(zip)) {
      const d = describe(parse(await read(zip, path)));
      if (!d) continue;
      if (d.day === "week") {
        if (Object.entries(forms).some(([k, f]) => /^w/.test(k) && squash(f.title) === squash(d.form.title)))
          throw Error("같은 주간 테마의 양식이 두 장 있습니다.");
        if (weeks >= 20) throw Error("주간 양식은 한 파일에 20장까지 넣을 수 있습니다.");
        forms["w" + ++weeks] = d.form;
        continue;
      }
      if (forms[d.day]) throw Error("같은 요일의 양식이 두 장 있습니다.");
      forms[d.day] = d.form;
    }
    const missing = DAYS.filter(([k]) => !forms[k]).map(([, k]) => k);
    if (missing.length === DAYS.length && weeks) return forms;
    if (missing.length)
      throw Error(
        missing.join(" · ") + "요일 양식이 없습니다. 제목에 '(월요일)'처럼 요일이 있거나 '주간테마점검'이라고 적혀 있어야 합니다."
      );
    return forms;
  }
  const el = (d, name, attrs = {}, ...children) => {
    const n = d.createElementNS(A, "a:" + name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    n.append(...children);
    return n;
  };
  function put(cell, value, size, align) {
    const d = cell.ownerDocument,
      body = kids(cell, "txBody")[0],
      ps = kids(body, "p"),
      p = ps[0];
    for (const x of ps.slice(1)) x.remove();
    for (const x of [...p.children]) if (["r", "br", "fld"].includes(x.localName)) x.remove();
    if (align) {
      let pr = kids(p, "pPr")[0];
      if (!pr) {
        pr = el(d, "pPr");
        p.prepend(pr);
      }
      pr.setAttribute("algn", align);
    }
    const end = kids(p, "endParaRPr")[0];
    if (end) end.setAttribute("sz", String(size));
    if (value === "" || value === null || value === undefined) return;
    const font = "맑은 고딕",
      t = el(d, "t");
    t.textContent = clean(value);
    const run = el(
      d,
      "r",
      {},
      el(
        d,
        "rPr",
        { lang: "ko-KR", sz: size },
        el(d, "latin", { typeface: font }),
        el(d, "ea", { typeface: font }),
        el(d, "cs", { typeface: font })
      ),
      t
    );
    if (end) end.before(run);
    else p.append(run);
  }
  /** 해당없음 per item: nothing in the row, on a sheet whose other items do have counts. A sheet without counts has none. */
  const naRows = items => {
    const has = v => v !== null && v !== undefined && v !== "",
      counted = items.some(v => has(v.t));
    return items.map(v => counted && ![v.t, v.g, v.b, v.n, v.w].some(has));
  };
  /** One diagonal line through the cell, a real cell border so it can be changed in PowerPoint. */
  function strike(cell) {
    const d = cell.ownerDocument;
    let pr = kids(cell, "tcPr")[0];
    if (!pr) cell.append((pr = el(d, "tcPr")));
    for (const x of kids(pr, "lnBlToTr")) x.remove();
    const line = el(
        d,
        "lnBlToTr",
        { w: 9525, cap: "flat", cmpd: "sng", algn: "ctr" },
        el(d, "solidFill", {}, el(d, "srgbClr", { val: "7F7F7F" })),
        el(d, "prstDash", { val: "solid" })
      ),
      // Schema order: the side borders and lnTlToBr come first.
      before = [...pr.children].filter(x => ["lnL", "lnR", "lnT", "lnB", "lnTlToBr"].includes(x.localName)).pop();
    if (before) before.after(line);
    else pr.prepend(line);
  }
  /** Light gray cell. The fill follows every border in the schema. */
  function shade(cell) {
    const d = cell.ownerDocument;
    let pr = kids(cell, "tcPr")[0];
    if (!pr) cell.append((pr = el(d, "tcPr")));
    for (const x of [...pr.children]) if (/^(no|solid|grad|blip|patt|grp)Fill$/.test(x.localName)) x.remove();
    const fill = el(d, "solidFill", {}, el(d, "srgbClr", { val: "EDEDED" })),
      before = [...pr.children].filter(x => /^(ln|cell3D)/.test(x.localName)).pop();
    if (before) before.after(fill);
    else pr.prepend(fill);
  }
  const units = s => [...s].reduce((n, c) => n + (/[\u0000-\u00ff]/.test(c) ? 0.56 : 1), 0);
  // Long notes make their row taller; the photo row gives up the same height so the sheet stays on one page.
  function noteLayout(notes, width, heights, spare) {
    let plan;
    for (const size of [900, 800, 700, 600]) {
      const per = Math.max(1, Math.floor((width / 12700 - 6) / (size / 100)));
      let extra = 0;
      const tall = notes.map((n, i) => {
        const lines = n ? Math.ceil((units(n) * 1.06) / per) : 1,
          need = Math.ceil((((lines * size) / 100) * 1.36 + 1) * 12700),
          h = Math.max(heights[i], need);
        extra += h - heights[i];
        return h;
      });
      plan = { size, tall, extra };
      if (extra <= spare) break;
    }
    return plan;
  }
  const dot = d => String(d).replace(/-/g, ".");
  const period = (a, b) => (a === b ? dot(a) : dot(a) + " ~ " + dot(a.slice(0, 4) === b.slice(0, 4) ? b.slice(5) : b));
  const ratioOf = p => p.width / p.height;
  /**
   * Same-size cells that cover the box; each photo fills its cell and the overhang is hidden (cut = share per side).
   * The number of columns is the one that hides least and leaves no cell empty. One photo alone is shown whole.
   */
  function photoPlan(list, width, height, gap) {
    const n = list.length,
      mean = Math.exp(list.reduce((t, p) => t + Math.log(ratioOf(p)), 0) / n);
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols),
        full = (width - gap * (cols + 1)) / cols,
        h = (height - gap * (rows + 1)) / rows,
        // Never hide more than about half of a usual photo: then the cells get narrower instead.
        w = Math.min(full, h * mean * 2),
        seen = list.reduce((t, p) => t + Math.min(w / h / ratioOf(p), (ratioOf(p) * h) / w), 0) / n,
        score = seen * (w / full) * (n / (rows * cols)) ** 2;
      if (!best || score > best.score) best = { cols, w, h, score };
    }
    let { cols, w, h } = best;
    if (n === 1) {
      h = Math.min(height - gap * 2, (width - gap * 2) / mean);
      w = h * mean;
    }
    return list.map((p, i) => {
      const row = Math.floor(i / cols),
        inRow = Math.min(cols, n - row * cols),
        rows = Math.ceil(n / cols),
        k = ratioOf(p) / (w / h);
      return {
        x: (width - inRow * w - (inRow - 1) * gap) / 2 + (i % cols) * (w + gap),
        y: (height - rows * h - (rows - 1) * gap) / 2 + row * (h + gap),
        w,
        h,
        cutX: Math.max(0, (1 - 1 / k) / 2),
        cutY: Math.max(0, (1 - k) / 2)
      };
    });
  }
  function fill(doc, sheet, pictures) {
    const { tbl, rows, cells, head, photo, cols, field } = locate(doc);
    put(field("점검기간"), period(sheet.check_from, sheet.check_to), 900, "ctr");
    const who = [sheet.trade, sheet.inspector].filter(Boolean).join(" / "),
      whoCell = field("점검자");
    const grid = [...tbl.getElementsByTagNameNS(A, "gridCol")].map(g => Number(g.getAttribute("w")));
    const xOf = (row, i) => grid.slice(0, i).reduce((a, b) => a + b, 0),
      wOf = (row, i) => grid.slice(i, i + span(cells[row][i])).reduce((a, b) => a + b, 0);
    // 공종 / 점검자 share the form's one 점검자 cell: one line if it fits, else two smaller ones.
    const whoRow = cells.findIndex(r => r.includes(whoCell)),
      room = wOf(whoRow, cells[whoRow].indexOf(whoCell)) / 12700 - 6,
      need = units(who) * 1.06;
    put(
      whoCell,
      who,
      [900, 800].find(z => (need * z) / 100 <= room) || [700, 600, 500].find(z => (need * z) / 100 <= room * 1.8) || 400,
      "ctr"
    );
    const count = photo - head - 1,
      heights = rows.map(r => Number(r.getAttribute("h"))),
      na = naRows(sheet.items),
      notes = [];
    if (sheet.items.length !== count) throw Error("점검표와 양식의 항목 수가 다릅니다.");
    for (let i = 0; i < count; i++) {
      const v = sheet.items[i],
        r = cells[head + 1 + i];
      for (const k of ["t", "g", "b"]) put(r[cols[k]], v[k], 900, "ctr");
      if (na[i]) {
        for (const k of ["t", "g", "b"]) strike(r[cols[k]]);
        shade(r[cols.n]);
      }
      notes.push(clean((v.w ? "[" + v.w + "] " : "") + v.n));
    }
    const body = photo + 1,
      plan = noteLayout(notes, wOf(head, cols.n), heights.slice(head + 1, photo), Math.max(0, heights[body] - 620000));
    notes.forEach((n, i) => {
      const r = head + 1 + i;
      put(cells[r][cols.n], n, plan.size, "l");
      heights[r] = plan.tall[i];
      rows[r].setAttribute("h", String(plan.tall[i]));
    });
    heights[body] = Math.max(620000, heights[body] - plan.extra);
    rows[body].setAttribute("h", String(heights[body]));
    if (!pictures.length) return;
    const frame = [...doc.getElementsByTagNameNS(P, "graphicFrame")].find(f => f.contains(tbl)),
      off = frame.getElementsByTagNameNS(A, "off")[0];
    const x0 = Number(off.getAttribute("x")),
      y0 = Number(off.getAttribute("y")) + heights.slice(0, body).reduce((a, b) => a + b, 0),
      pad = 36000;
    const tree = doc.getElementsByTagNameNS(P, "spTree")[0];
    let id = Math.max(...[...doc.getElementsByTagNameNS(P, "cNvPr")].map(n => Number(n.getAttribute("id")) || 0));
    for (const [kind, label] of [
      ["before", "점검사진"],
      ["after", "조치사진"]
    ]) {
      const list = pictures.filter(p => p.kind === kind);
      if (!list.length) continue;
      const i = cells[photo].findIndex(c => squash(text(c)) === label),
        spots = photoPlan(list, wOf(photo, i), heights[body], pad);
      list.forEach((pic, n) => {
        const cx = Math.round(spots[n].cutX * 100000),
          cy = Math.round(spots[n].cutY * 100000),
          w = Math.round(spots[n].w),
          h = Math.round(spots[n].h),
          x = Math.round(x0 + xOf(photo, i) + spots[n].x),
          y = Math.round(y0 + spots[n].y);
        const xml =
          '<p:pic xmlns:p="' +
          P +
          '" xmlns:a="' +
          A +
          '" xmlns:r="' +
          R +
          '"><p:nvPicPr><p:cNvPr id="' +
          ++id +
          '" name="' +
          label +
          " " +
          (n + 1) +
          '" descr="' +
          label +
          " " +
          (n + 1) +
          '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' +
          pic.rel +
          '"/><a:srcRect l="' +
          cx +
          '" t="' +
          cy +
          '" r="' +
          cx +
          '" b="' +
          cy +
          '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' +
          x +
          '" y="' +
          y +
          '"/><a:ext cx="' +
          w +
          '" cy="' +
          h +
          '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
        const node = doc.importNode(parse(xml).documentElement, true),
          ext = [...tree.children].find(c => c.localName === "extLst");
        if (ext) ext.before(node);
        else tree.append(node);
      });
    }
  }
  // ---- report slides (dashboard, 실적, 불합리): drawn on the form's own slide layout, under its own title style.
  const NAVY = "1F4E79",
    BLUE = "5B9BD5",
    SOFT = "DEEBF7",
    SUM = "BDD7EE",
    C = "http://schemas.openxmlformats.org/drawingml/2006/chart";
  const esc = v => clean(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const EMU = 914400,
    emu = n => Math.round(n * EMU);
  /** x,y,widths,heights in inches; a cell is text or {t,fill,color,bold,align,span,size}. */
  function tableXml(id, name, x, y, widths, rows, heights, size) {
    const edge = ["L", "R", "T", "B"]
      .map(k => "<a:ln" + k + ' w="6350"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:ln' + k + ">")
      .join("");
    const body = rows
      .map(
        (row, i) =>
          '<a:tr h="' +
          emu(heights[i]) +
          '">' +
          row
            .map(v => {
              const c = typeof v === "object" && v ? v : { t: v },
                z = c.size || size;
              const pr = 'lang="ko-KR" sz="' + z + '"' + (c.bold ? ' b="1"' : ""),
                fmt =
                  '<a:solidFill><a:srgbClr val="' +
                  (c.color || "000000") +
                  '"/></a:solidFill><a:latin typeface="맑은 고딕"/><a:ea typeface="맑은 고딕"/>';
              return (
                "<a:tc" +
                (c.span ? ' gridSpan="' + c.span + '"' : "") +
                '><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="' +
                (c.align || "ctr") +
                '"/>' +
                (c.t === "" || c.t === null || c.t === undefined
                  ? ""
                  : "<a:r><a:rPr " + pr + ">" + fmt + "</a:rPr><a:t>" + esc(c.t) + "</a:t></a:r>") +
                '<a:endParaRPr lang="ko-KR" sz="' +
                z +
                '"/></a:p></a:txBody><a:tcPr marL="27432" marR="27432" marT="13716" marB="13716" anchor="ctr">' +
                edge +
                (c.fill ? '<a:solidFill><a:srgbClr val="' + c.fill + '"/></a:solidFill>' : "<a:noFill/>") +
                "</a:tcPr></a:tc>" +
                (c.span
                  ? '<a:tc hMerge="1"><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ko-KR"/></a:p></a:txBody><a:tcPr/></a:tc>'.repeat(
                      c.span - 1
                    )
                  : "")
              );
            })
            .join("") +
          "</a:tr>"
      )
      .join("");
    return (
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="' +
      id +
      '" name="' +
      esc(name) +
      '"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="' +
      emu(x) +
      '" y="' +
      emu(y) +
      '"/><a:ext cx="' +
      emu(widths.reduce((a, b) => a + b, 0)) +
      '" cy="' +
      emu(heights.reduce((a, b) => a + b, 0)) +
      '"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid>' +
      widths.map(w => '<a:gridCol w="' + emu(w) + '"/>').join("") +
      "</a:tblGrid>" +
      body +
      "</a:tbl></a:graphicData></a:graphic></p:graphicFrame>"
    );
  }
  const chartFrame = (id, rel, x, y, w, h) =>
    '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="' +
    id +
    '" name="월별 추이 차트" descr="월별 점검팀 · 불량팀 막대 그래프"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="' +
    emu(x) +
    '" y="' +
    emu(y) +
    '"/><a:ext cx="' +
    emu(w) +
    '" cy="' +
    emu(h) +
    '"/></p:xfrm><a:graphic><a:graphicData uri="' +
    C +
    '"><c:chart xmlns:c="' +
    C +
    '" r:id="' +
    rel +
    '"/></a:graphicData></a:graphic></p:graphicFrame>';
  function chartXml(title, names, series) {
    const fmt = (z, b) =>
        '<a:defRPr sz="' +
        z +
        '" b="' +
        b +
        '"><a:solidFill><a:srgbClr val="404040"/></a:solidFill><a:latin typeface="맑은 고딕"/><a:ea typeface="맑은 고딕"/></a:defRPr>',
      txt = z => "<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr>" + fmt(z, 0) + '</a:pPr><a:endParaRPr lang="ko-KR"/></a:p></c:txPr>';
    const col = i => String.fromCharCode(66 + i),
      pt = list =>
        '<c:ptCount val="' + list.length + '"/>' + list.map((v, i) => '<c:pt idx="' + i + '"><c:v>' + esc(v) + "</c:v></c:pt>").join("");
    const ser = series
      .map(
        (s, i) =>
          '<c:ser><c:idx val="' +
          i +
          '"/><c:order val="' +
          i +
          '"/><c:tx><c:strRef><c:f>Sheet1!$' +
          col(i) +
          "$1</c:f><c:strCache>" +
          pt([s.name]) +
          '</c:strCache></c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="' +
          s.color +
          '"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/><c:cat><c:strRef><c:f>Sheet1!$A$2:$A$' +
          (names.length + 1) +
          "</c:f><c:strCache>" +
          pt(names) +
          "</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>Sheet1!$" +
          col(i) +
          "$2:$" +
          col(i) +
          "$" +
          (names.length + 1) +
          "</c:f><c:numCache><c:formatCode>General</c:formatCode>" +
          pt(s.values) +
          "</c:numCache></c:numRef></c:val></c:ser>"
      )
      .join("");
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="' +
      C +
      '" xmlns:a="' +
      A +
      '" xmlns:r="' +
      R +
      '"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr>' +
      fmt(900, 1) +
      '</a:pPr><a:r><a:rPr lang="ko-KR" sz="900" b="1"/><a:t>' +
      esc(title) +
      '</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>' +
      ser +
      '<c:gapWidth val="60"/><c:axId val="111"/><c:axId val="112"/></c:barChart><c:catAx><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>' +
      txt(800) +
      '<c:crossAx val="112"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="112"/><c:scaling><c:orientation val="minMax"/><c:min val="0"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>' +
      txt(800) +
      '<c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/>' +
      txt(800) +
      '</c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="6350"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:ln></c:spPr></c:chartSpace>'
    );
  }
  const th = (t, o = {}) => ({ t, fill: BLUE, color: "FFFFFF", bold: true, ...o }),
    bar = (t, span) => ({ t, fill: NAVY, color: "FFFFFF", bold: true, align: "l", span }),
    left = t => ({ t, align: "l" }),
    bad = n => (Number(n) ? { t: n, color: "C00000", bold: true } : n);
  // Lines a text needs in a cell, for page breaks and row heights.
  const linesOf = (t, w, size) => Math.max(1, Math.ceil((units(clean(t)) * 1.08) / Math.max(1, (w * 72 - 5) / (size / 100))));
  /** Pages of one long table: header repeated, rows never split. */
  function pages(widths, header, rows, size, top, bottom) {
    const headH = 0.3,
      out = [];
    let page = [],
      heights = [],
      y = top + headH;
    for (const row of rows) {
      const h = Math.max(0.24, (((Math.max(...row.map((c, i) => linesOf(c?.t ?? c, widths[i], size))) * size) / 100) * 1.3) / 72 + 0.05);
      if (page.length && y + h > bottom) {
        out.push({ page, heights });
        page = [];
        heights = [];
        y = top + headH;
      }
      page.push(row);
      heights.push(h);
      y += h;
    }
    if (page.length) out.push({ page, heights });
    return out.map(p => ({ rows: [header, ...p.page], heights: [headH, ...p.heights] }));
  }
  /** [{title,sub,shapes(top) → xml[], chart?}] in slide order. */
  function reportSlides(rep, W, top, bottom) {
    const [y, m] = rep.month.split("-"),
      label = y + "년 " + Number(m) + "월",
      out = [],
      D = window.EHSThemeData,
      t = rep.total,
      x0 = (W - 9.8) / 2;
    const kpi = [
      [
        ["점검횟수", t.n],
        ["점검팀", t.teams],
        ["불량팀", t.bad],
        ["불량률", t.rate || "-"]
      ],
      [
        ["누적 점검팀", t.allTeams],
        ["누적 불량팀", t.allBad],
        ["미종결 (접수+조치중)", rep.open],
        ["누적 종결률", rep.closed || "-"]
      ]
    ];
    const cards = kpi.flatMap(r => [r.map(([k]) => th(k)), r.map(([, v]) => ({ t: v, size: 1600, bold: true, color: NAVY }))]);
    const lineOf = (r, names) => [...names, r.n, r.teams, bad(r.bad), r.rate, r.allTeams, bad(r.allBad)],
      heads = ["횟수", "팀", "불량", "불량률", "누적팀", "누적불량"];
    const total = (first, r) => [
      { ...first, fill: SUM, bold: true },
      ...[r.n, r.teams, r.bad, r.rate, r.allTeams, r.allBad].map(v => ({ t: v, fill: SUM, bold: true }))
    ];
    // A long list keeps the first rows and folds the rest into one line, so the page never overflows.
    const fold = (list, max, name) => {
      if (list.length <= max) return list;
      const rest = list.slice(max - 1),
        s = k => rest.reduce((n, r) => n + r[k], 0);
      return [
        ...list.slice(0, max - 1),
        {
          ...name("외 " + rest.length + "개"),
          n: s("n"),
          teams: s("teams"),
          bad: s("bad"),
          rate: D.rate(s("bad"), s("teams")),
          allTeams: s("allTeams"),
          allBad: s("allBad")
        }
      ];
    };
    const y1 = top + 0.05,
      y2 = y1 + 1.55,
      themes = fold(rep.themes, 14, n => ({ kind: "", name: n })),
      trades = fold(rep.trades, 14, n => ({ name: n }));
    const themeRows = [
      [bar("테마별 점검 현황", 8)],
      [th("구분"), th("테마명"), ...heads.map(h => th(h))],
      ...themes.map(r =>
        lineOf(r, [
          { t: r.kind, fill: SOFT },
          { t: r.name, fill: SOFT, align: "l" }
        ])
      ),
      total({ t: "합 계", span: 2 }, t)
    ];
    const tradeRows = [
      [bar("공종별 현황", 7)],
      [th("공종"), ...heads.map(h => th(h))],
      ...trades.map(r => lineOf(r, [{ t: r.name, fill: SOFT, align: "l" }])),
      total({ t: "합 계" }, t)
    ];
    out.push({
      title: "테마점검 실적 대시보드",
      sub: label + " · 누적은 " + label + "까지",
      shapes: id => [
        tableXml(id(), "핵심 지표", x0, y1, [2.45, 2.45, 2.45, 2.45], cards, [0.25, 0.42, 0.25, 0.42], 900),
        tableXml(
          id(),
          "테마별 점검 현황",
          x0,
          y2,
          [0.45, 2.05, 0.5, 0.5, 0.5, 0.6, 0.55, 0.6],
          themeRows,
          themeRows.map(() => 0.24),
          800
        ),
        tableXml(
          id(),
          "공종별 현황",
          x0 + 5.95,
          y2,
          [0.75, 0.45, 0.45, 0.45, 0.6, 0.55, 0.6],
          tradeRows,
          tradeRows.map(() => 0.24),
          800
        )
      ]
    });
    const st = [
      [bar("불합리 조치상태 현황", 3)],
      [th("조치상태"), th("선택월"), th("누적")],
      ...rep.statuses.map(s => [{ t: s.name, fill: SOFT }, s.n, s.all]),
      [
        { t: "합 계", fill: SUM, bold: true },
        ...["n", "all"].map(k => ({ t: rep.statuses.reduce((n, s) => n + s[k], 0), fill: SUM, bold: true }))
      ]
    ];
    const small = (title, first, list, sum) => [
      [bar(title, 5)],
      [th(first), ...["횟수", "점검팀", "불량팀", "불량률"].map(h => th(h))],
      ...list.map(r => [{ t: r.name, fill: SOFT }, r.n, r.teams, bad(r.bad), r.rate]),
      [{ t: "합 계", fill: SUM, bold: true }, ...[sum.n, sum.teams, sum.bad, sum.rate].map(v => ({ t: v, fill: SUM, bold: true }))]
    ];
    const wk = small("주차별 현황", "주차", rep.weeks, t),
      mo = small("월별 추이 (" + y + "년)", "월", rep.months, rep.year),
      h = 0.24;
    out.push({
      title: "테마점검 월별 · 주차별 추이",
      sub: label,
      chart: chartXml(
        y + "년 월별 점검팀 · 불량팀",
        rep.months.map(r => r.name),
        [
          { name: "점검팀", color: "4F81BD", values: rep.months.map(r => r.teams) },
          { name: "불량팀", color: "C0504D", values: rep.months.map(r => r.bad) }
        ]
      ),
      shapes: (id, rel) => [
        tableXml(
          id(),
          "월별 추이",
          x0,
          y1,
          [0.8, 0.8, 0.8, 0.8, 0.8],
          mo,
          mo.map(() => h),
          800
        ),
        tableXml(
          id(),
          "불합리 조치상태 현황",
          x0 + 4.2,
          y1,
          [0.9, 0.75, 0.75],
          st,
          st.map(() => h),
          800
        ),
        tableXml(
          id(),
          "주차별 현황",
          x0 + 6.75,
          y1,
          [0.65, 0.55, 0.6, 0.6, 0.65],
          wk,
          wk.map(() => h),
          800
        ),
        chartFrame(id(), rel, x0 + 4.2, y1 + 2.4, 5.6, Math.min(3, bottom - y1 - 2.4))
      ]
    });
    const photosOf = r => (r.photos?.length ? "O" : "X"),
      size = 700;
    const lists = [
      [
        "테마점검 실적",
        [1.06, 0.6, 0.27, 0.27, 0.32, 0.74, 0.6, 1, 0.7, 0.4, 0.3, 0.3, 0.42, 1.26, 0.27, 0.85],
        [
          "관리번호",
          "일자",
          "주차",
          "요일",
          "구분",
          "테마명",
          "공종",
          "점검구간",
          "점검자",
          "점검수",
          "양호",
          "불량",
          "불량률",
          "불합리 요약",
          "사진",
          "비고"
        ],
        rep.rows.map(r => [
          r.no,
          r.check_from,
          D.week(r.check_from),
          D.DOW[D.weekday(r.check_from)],
          r.kind,
          r.theme_name,
          r.trade,
          r.zone,
          r.inspector,
          r.teams,
          r.good,
          bad(r.bad),
          D.rate(r.bad || 0, r.teams || 0),
          left(r.summary),
          photosOf(r),
          r.remark
        ])
      ],
      [
        "테마점검 불합리",
        [0.98, 0.6, 0.34, 0.78, 0.52, 0.7, 0.46, 0.4, 0.6, 1.5, 1.3, 0.46, 0.5, 0.28, 0.66],
        [
          "관리번호",
          "일시",
          "구분",
          "테마명",
          "공종",
          "위치",
          "적발자",
          "소속",
          "불량팀",
          "내용",
          "조치사항",
          "조치상태",
          "조치담당자",
          "사진",
          "비고"
        ],
        rep.issues.map(r => [
          r.no,
          r.issue_date,
          r.kind,
          r.theme_name,
          r.trade,
          r.place,
          r.finder,
          r.org,
          left(r.bad_team || ""),
          left(r.content),
          left(r.measure),
          r.status === "종결" ? r.status : { t: r.status, color: "C00000", bold: true },
          r.manager,
          r.photo || "",
          r.remark
        ])
      ]
    ];
    for (const [title, widths, names, rows] of lists) {
      if (!rows.length) continue;
      const list = pages(
        widths,
        names.map(n => th(n)),
        rows,
        size,
        top + 0.05,
        bottom
      );
      list.forEach((p, i) =>
        out.push({
          title,
          sub: label + " · 총 " + rows.length + "건 · " + (i + 1) + "/" + list.length,
          shapes: id => [
            tableXml(
              id(),
              title,
              x0,
              top + 0.05,
              widths.map(w => (w * 9.8) / widths.reduce((a, b) => a + b, 0)),
              p.rows,
              p.heights,
              size
            )
          ]
        })
      );
    }
    return out;
  }
  /** sheets: [{form_id,theme,check_from,check_to,trade,inspector,items,pictures:[{kind,width,height,data}]}] in slide order.
   *  templates: Map(form_id → PPTX bytes). Returns a Blob. */
  async function build(sheets, templates, report = null) {
    if (!sheets.length && !report) throw Error("내려받을 점검표가 없습니다.");
    const forms = new Map();
    for (const id of new Set([...sheets.map(s => s.form_id), ...(report ? [report.form_id] : [])])) {
      const zip = await open(templates.get(id)),
        days = {};
      let weeks = 0;
      for (const path of await slidePaths(zip)) {
        const xml = await read(zip, path),
          d = describe(parse(xml));
        if (d) days[d.day === "week" ? "w" + ++weeks : d.day] = { xml, path, rels: parse(await read(zip, relsOf(path))) };
      }
      forms.set(id, { zip, days });
    }
    // The package of the last sheet's form carries theme, logo and layout for the whole file.
    const baseId = report ? report.form_id : sheets[sheets.length - 1].form_id,
      out = await open(templates.get(baseId));
    const types = parse(await read(out, "[Content_Types].xml")),
      pres = parse(await read(out, "ppt/presentation.xml")),
      prels = parse(await read(out, "ppt/_rels/presentation.xml.rels"));
    const CT = types.documentElement.namespaceURI,
      addType = (tag, attrs) => {
        const n = types.createElementNS(CT, tag);
        for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
        if (tag === "Default") types.documentElement.prepend(n);
        else types.documentElement.append(n);
      };
    const hasDefault = ext => [...types.getElementsByTagName("Default")].some(n => n.getAttribute("Extension").toLowerCase() === ext);
    const mime = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      gif: "image/gif",
      emf: "image/x-emf",
      wmf: "image/x-wmf",
      svg: "image/svg+xml"
    };
    const needType = ext => {
      if (!hasDefault(ext)) addType("Default", { Extension: ext, ContentType: mime[ext] });
    };
    for (const name of Object.keys(out.files)) if (/^ppt\/(slides|notesSlides|comments)\//.test(name)) out.remove(name);
    for (const n of [...types.getElementsByTagName("Override")])
      if (/^\/ppt\/(slides|notesSlides|comments)\//.test(n.getAttribute("PartName"))) n.remove();
    for (const n of [...prels.getElementsByTagNameNS(REL, "Relationship")]) if (/\/slide$/.test(n.getAttribute("Type"))) n.remove();
    const list = pres.getElementsByTagNameNS(P, "sldIdLst")[0];
    list.replaceChildren();
    for (const n of [...pres.getElementsByTagName("*")]) if (n.localName === "sectionLst") n.parentNode.remove();
    let media = 0,
      slideNo = 0;
    const copied = new Map();
    const place = (path, doc, rels) => {
      out.file(path, write(doc));
      out.file(relsOf(path), write(rels));
      addType("Override", { PartName: "/" + path, ContentType: "application/vnd.openxmlformats-officedocument.presentationml.slide+xml" });
      const link = prels.createElementNS(REL, "Relationship");
      link.setAttribute("Id", "rIdCheck" + slideNo);
      link.setAttribute("Type", R + "/slide");
      link.setAttribute("Target", "slides/slide" + slideNo + ".xml");
      prels.documentElement.append(link);
      const sld = pres.createElementNS(P, "p:sldId");
      sld.setAttribute("id", String(1000 + slideNo));
      sld.setAttributeNS(R, "r:id", "rIdCheck" + slideNo);
      list.append(sld);
    };
    if (report) {
      // The form's first slide lends its layout and title box; its table and the other boxes are taken off.
      const tpl = forms.get(baseId).days.mon,
        size = pres.getElementsByTagNameNS(P, "sldSz")[0],
        first = parse(tpl.xml),
        frame = [...first.getElementsByTagNameNS(P, "graphicFrame")].find(f => f.getElementsByTagNameNS(A, "tbl").length);
      const top = Number(frame.getElementsByTagNameNS(A, "off")[0].getAttribute("y")) / EMU,
        bottom = Math.min(
          Number(size.getAttribute("cy")) / EMU - 0.4,
          top + [...frame.getElementsByTagNameNS(A, "tr")].reduce((n, r) => n + Number(r.getAttribute("h")), 0) / EMU
        );
      let charts = 0;
      for (const page of reportSlides(report, Number(size.getAttribute("cx")) / EMU, top, bottom)) {
        const path = "ppt/slides/slide" + ++slideNo + ".xml",
          doc = parse(tpl.xml),
          tree = doc.getElementsByTagNameNS(P, "spTree")[0],
          rels = tpl.rels.cloneNode(true);
        const boxes = [...tree.children].filter(n => n.localName === "sp"),
          head = boxes.find(n => /월요일/.test(text(n))),
          basis = boxes.find(n => /근거/.test(text(n)));
        for (const n of [...tree.children])
          if (!["nvGrpSpPr", "grpSpPr", "extLst"].includes(n.localName) && n !== head && n !== basis) n.remove();
        for (const n of [...doc.documentElement.children]) if (n.localName === "timing") n.remove();
        for (const [box, value] of [
          [head, page.title],
          [basis, page.sub]
        ]) {
          if (!box) continue;
          const ts = [...box.getElementsByTagNameNS(A, "t")];
          ts.forEach((t, i) => {
            t.textContent = i ? "" : value;
          });
        }
        for (const r of [...rels.getElementsByTagNameNS(REL, "Relationship")])
          if (!/\/slideLayout$/.test(r.getAttribute("Type"))) r.remove();
        let id = Math.max(...[...doc.getElementsByTagNameNS(P, "cNvPr")].map(n => Number(n.getAttribute("id")) || 0));
        if (page.chart) {
          const name = "ppt/charts/chartTheme" + ++charts + ".xml",
            n = rels.createElementNS(REL, "Relationship");
          out.file(name, page.chart);
          addType("Override", { PartName: "/" + name, ContentType: "application/vnd.openxmlformats-officedocument.drawingml.chart+xml" });
          n.setAttribute("Id", "rIdChart");
          n.setAttribute("Type", R + "/chart");
          n.setAttribute("Target", "../charts/chartTheme" + charts + ".xml");
          rels.documentElement.append(n);
        }
        const ext = [...tree.children].find(c => c.localName === "extLst");
        for (const xml of page.shapes(() => ++id, "rIdChart")) {
          const node = doc.importNode(
            parse('<x xmlns:p="' + P + '" xmlns:a="' + A + '" xmlns:r="' + R + '">' + xml + "</x>").documentElement.firstElementChild,
            true
          );
          if (ext) ext.before(node);
          else tree.append(node);
        }
        place(path, doc, rels);
      }
    }
    for (const s of sheets) {
      const f = forms.get(s.form_id),
        tpl = f.days[s.theme];
      if (!tpl) throw Error("양식에 해당 점검표가 없습니다.");
      slideNo++;
      const path = "ppt/slides/slide" + slideNo + ".xml",
        doc = parse(tpl.xml),
        rels = tpl.rels.cloneNode(true);
      for (const r of [...rels.getElementsByTagNameNS(REL, "Relationship")]) {
        const type = r.getAttribute("Type");
        if (/\/(notesSlide|comments)$/.test(type)) {
          r.remove();
          continue;
        }
        if (r.getAttribute("TargetMode") === "External" || s.form_id === baseId) continue;
        const from = resolve(tpl.path, r.getAttribute("Target"));
        if (/\/slideLayout$/.test(type)) {
          if (!out.file(from)) r.setAttribute("Target", "../slideLayouts/slideLayout1.xml");
          continue;
        }
        const key = s.form_id + ":" + from,
          ext = from.split(".").pop().toLowerCase();
        if (!/\/image$/.test(type) || !mime[ext]) throw Error("이전 양식의 구성 요소를 합칠 수 없습니다.");
        if (!copied.has(key)) {
          const name = "form" + ++media + "." + ext;
          out.file("ppt/media/" + name, await f.zip.file(from).async("uint8array"));
          needType(ext);
          copied.set(key, name);
        }
        r.setAttribute("Target", "../media/" + copied.get(key));
      }
      const pictures = (s.pictures || []).map((p, i) => {
        const name = "check" + ++media + ".jpg",
          rel = "rIdPhoto" + (i + 1);
        out.file("ppt/media/" + name, p.data, { compression: "STORE" });
        needType("jpg");
        const n = rels.createElementNS(REL, "Relationship");
        n.setAttribute("Id", rel);
        n.setAttribute("Type", R + "/image");
        n.setAttribute("Target", "../media/" + name);
        rels.documentElement.append(n);
        return { ...p, rel };
      });
      fill(doc, s, pictures);
      place(path, doc, rels);
    }
    out.file("[Content_Types].xml", write(types));
    out.file("ppt/presentation.xml", write(pres));
    out.file("ppt/_rels/presentation.xml.rels", write(prels));
    // Folder entries are not part of an Office package; some cloud viewers refuse files that have them.
    for (const name of Object.keys(out.files)) if (out.files[name].dir) delete out.files[name];
    return out.generateAsync({
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
      mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    });
  }
  window.EHSThemePptx = Object.freeze({ DAYS, readForm, build, period, naRows });
})();
