/* 신규자 신청과 퇴사 요청: 신청 엑셀 읽기와 값 확인 규칙. 신청 화면, 담당자 화면, 서버 함수가 같은 파일을 쓴다.
   고치면 supabase/functions/she-v24-newcomer/newcomer-rules.js 로 그대로 복사한다 (tests/newcomer.mjs가 확인). */
(() => {
  "use strict";
  const OX = ["O", "X"];
  const JOIN = [
    { key: "name", label: "이름", need: true, max: 40 },
    { key: "birth", label: "생년월일", need: true, max: 30, hint: "예: 960711" },
    { key: "gender", label: "성별", need: true, options: ["남", "여"] },
    { key: "blood", label: "혈액형", options: ["A", "B", "O", "AB"].flatMap(t => [t + "(+) 형", t + "(-) 형"]) },
    { key: "educationType", label: "교육구분", need: true, options: ["입문", "보수", "수료"] },
    { key: "company", label: "업체명", need: true, max: 60 },
    { key: "job", label: "직종", need: true, max: 60, suggest: ["보통인부", "배관공", "덕트공", "용접공", "도장공", "밀폐작업감시자",
      "공사관리자(협력사)", "관리자(협력사)", "품질관리자(협력사)", "설계담당(협력사)", "공무담당(협력사)", "안전관리자(협력사)", "보건관리자(협력사)"] },
    { key: "educationBatch", label: "차수", need: true, max: 20, hint: "예: 1차" },
    { key: "educationStartDate", label: "교육시작일", need: true, date: true },
    { key: "samsungStartDate", label: "홍채등록일", date: true },
    { key: "phone", label: "연락처", need: true, max: 30, hint: "예: 01012345678" },
    { key: "phoneModel", label: "기종", max: 30, suggest: ["삼성", "아이폰", "LG"] },
    { key: "rehire", label: "재입사여부", need: true, options: OX },
    { key: "experienceUnder1", label: "건설업경력 1년미만", need: true, options: OX },
    { key: "helmet", label: "안전모", max: 20 },
    { key: "vest", label: "조끼", max: 20 },
    { key: "shoes", label: "안전화 사이즈", max: 20 },
    { key: "qualificationStatus", label: "자격인증(교육예정포함)", max: 200 },
    { key: "notes", label: "비고", max: 300 }
  ];
  const pickField = (key, change) => ({ ...JOIN.find(f => f.key === key), ...change });
  const LEAVE = [
    pickField("name"), pickField("birth"),
    { key: "leaveDate", label: "퇴사일", need: true, date: true },
    { key: "workerNo", label: "근로번호", max: 30, hint: "알면 적어 주세요" },
    pickField("phone", { label: "핸드폰번호", need: false })
  ];
  const JOIN_HEADS = {
    name: ["이름", "성명"], birth: ["생년월일"], gender: ["성별"], blood: ["혈액형"], educationType: ["교육구분"], company: ["업체명", "업체", "소속업체"], job: ["직종"],
    educationBatch: ["차수"], educationStartDate: ["교육시작일"], samsungStartDate: ["홍채등록일", "흥채등록일"], phone: ["연락처", "휴대폰", "전화번호"],
    phoneModel: ["기종", "휴대폰기종", "핸드폰기종"], rehire: ["재입사여부", "재입사"], experienceUnder1: ["건설업경력"], helmet: ["안전모"], vest: ["조끼"], shoes: ["안전화"],
    qualificationStatus: ["자격인증", "자격현황"], notes: ["비고"]
  };
  const LEAVE_HEADS = { name: ["이름", "성명"], birth: ["생년월일"], leaveDate: ["퇴사일", "퇴사일자", "퇴사예정일", "퇴직일", "퇴직일자"], workerNo: ["근로번호", "근로자번호"], phone: ["핸드폰번호", "핸드폰", "휴대폰번호", "휴대폰", "휴대전화", "연락처", "전화번호"] };
  // least: 이만큼의 제목이 있어야 그 양식으로 본다. key: 꼭 있어야 하는 제목.
  const KINDS = {
    join: { fields: JOIN, heads: JOIN_HEADS, key: "birth", least: 5, form: "신규자 신청 양식", tab: "신규자 신청", other: "leave" },
    leave: { fields: LEAVE, heads: LEAVE_HEADS, key: "leaveDate", least: 3, form: "퇴사 요청서", tab: "퇴사 요청", other: "join" }
  };
  const MAX_PEOPLE = 200;
  const text = v => String(v ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  const bare = v => text(v).replace(/[\s()[\]{}.,/·_-]/g, "");
  function realDate(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    return y >= 1900 && y < 2100 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  function toDate(v) {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(v) || /^(\d{4})\s?[-./년]\s?(\d{1,2})\s?[-./월]\s?(\d{1,2})\s?[일.]?$/.exec(v);
    return m && realDate(+m[1], +m[2], +m[3]) ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : null;
  }
  // 앞 6자리만 남긴다. 주민등록번호를 적어도 뒷자리는 여기서 버려져 화면과 서버에 남지 않는다.
  function toBirth(v) {
    const parts = /^(\d{2}|\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*$/.exec(v);
    let n = parts ? parts[1] + parts[2].padStart(2, "0") + parts[3].padStart(2, "0") : v.replace(/\D/g, "");
    if (n.length === 5) n = "0" + n;
    if (n.length === 8) n = n.slice(2);
    if (n.length === 13 || (n.length === 7 && /^\d{6}-\d/.test(v))) n = n.slice(0, 6);
    return /^\d{6}$/.test(n) && [1900, 2000].some(c => realDate(c + +n.slice(0, 2), +n.slice(2, 4), +n.slice(4))) ? n : null;
  }
  const oneOf = (v, map) => { const k = bare(v).toUpperCase(); return Object.keys(map).find(x => map[x].includes(k)) || null; };
  const FIX = {
    birth: v => toBirth(v),
    gender: v => oneOf(v, { 남: ["남", "남자", "남성", "M"], 여: ["여", "여자", "여성", "F"] }),
    blood: v => { const m = /^([+-])?(AB|A|B|O|0)([+-])?형?$/.exec(v.toUpperCase().replace(/RH/g, "").replace(/[\s()]/g, "")); return m ? m[2].replace("0", "O") + "(" + (m[1] || m[3] || "+") + ") 형" : null; },
    educationType: v => oneOf(v, { 입문: ["입문"], 보수: ["보수"], 수료: ["수료"] }),
    job: v => v.replace(/\s*\(\s*/g, "(").replace(/\s*\)/g, ")"),
    educationBatch: v => { const m = /^([1-9]\d{0,3})\s?(?:차\s?수?)?$/.exec(v); return m ? m[1] + "차" : null; },
    educationStartDate: toDate,
    samsungStartDate: toDate,
    leaveDate: toDate,
    workerNo: v => v.replace(/\s/g, ""),
    phone: v => { let n = v.replace(/[\s.()-]/g, "").replace(/^\+?82/, "0"); if (/^1[016789]\d{7,8}$/.test(n)) n = "0" + n; return /^01[016789]\d{7,8}$/.test(n) ? n : null; },
    rehire: v => oneOf(v, { O: ["O", "○", "예", "Y"], X: ["X", "×", "아니오", "N"] }),
    experienceUnder1: v => oneOf(v, { O: ["O", "○", "예", "Y"], X: ["X", "×", "아니오", "N"] })
  };
  const WRONG = {
    birth: "생년월일 6자리를 적어 주세요. 예: 960711", educationBatch: "차수를 숫자로 적어 주세요. 예: 1차",
    educationStartDate: "날짜를 다시 골라 주세요", samsungStartDate: "날짜를 다시 골라 주세요", leaveDate: "날짜를 다시 골라 주세요", phone: "휴대폰 번호를 확인해 주세요"
  };
  /** 한 사람의 값을 정리한다. value는 고친 값, errors는 {칸: 안내}. */
  function check(raw, kind = "join") {
    const value = {}, errors = {};
    for (const f of KINDS[kind].fields) {
      const v = text(raw?.[f.key]);
      value[f.key] = "";
      if (!v) { if (f.need) errors[f.key] = f.options ? "골라 주세요" : "적어 주세요"; continue; }
      const fixed = FIX[f.key] ? FIX[f.key](v) : v;
      if (fixed === null) errors[f.key] = (WRONG[f.key] || f.options.slice(0, 3).join(", ") + (f.options.length > 3 ? " 등" : "") + " 중 하나를 골라 주세요") + (f.key === "birth" ? "" : ` (적힌 값: ${v.slice(0, 20)})`);
      else if (f.max && fixed.length > f.max) errors[f.key] = f.max + "자까지 적을 수 있어요";
      else value[f.key] = fixed;
    }
    return { value, errors };
  }
  const personKey = v => v.name && v.birth ? v.name.replace(/\s/g, "").toLowerCase() + "|" + v.birth : "";
  /** 여러 사람을 한꺼번에 확인한다. 같은 이름과 생년월일이 두 번 나오면 뒤에 나온 사람에 표시한다. */
  function checkAll(list, kind = "join") {
    const seen = new Map();
    return list.map((raw, i) => {
      const r = check(raw, kind), k = personKey(r.value);
      if (k && seen.has(k)) r.errors.name = `${seen.get(k) + 1}번과 같은 사람이에요`;
      else if (k) seen.set(k, i);
      return r;
    });
  }
  /** 숨긴 시트는 읽지 않는다. 업체가 모르는 자료가 들어 있을 수 있다. */
  const shownSheets = book => book.SheetNames.filter((n, i) => !book.Workbook?.Sheets?.[i]?.Hidden);
  /** 엑셀 시트를 글자 표로 바꾼다. 날짜 칸은 YYYY-MM-DD, 앞자리 0은 보이는 그대로 둔다. */
  function sheetRows(XLSX, sheet) {
    if (!sheet?.["!ref"]) return [];
    const r = XLSX.utils.decode_range(sheet["!ref"]), out = [];
    for (let y = r.s.r; y <= Math.min(r.e.r, r.s.r + 1999); y++) {
      const row = [];
      for (let x = r.s.c; x <= Math.min(r.e.c, r.s.c + 59); x++) {
        const c = sheet[XLSX.utils.encode_cell({ r: y, c: x })];
        let v = c?.v ?? "";
        if (c?.t === "n" && c.z && XLSX.SSF.is_date(c.z)) { const d = XLSX.SSF.parse_date_code(c.v); if (d?.y) v = `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`; }
        else if (c?.t === "n" && /^0\d+$/.test(text(c.w))) v = c.w;
        else if (c?.t === "e") v = "";
        row.push(text(v));
      }
      out.push(row);
    }
    return out;
  }
  function headerOf(rows, kind) {
    const { heads, key: must, least } = KINDS[kind];
    for (let y = 0; y < Math.min(rows.length, 40); y++) {
      const at = {};
      rows[y].forEach((cell, x) => {
        const h = bare(cell);
        if (!h) return;
        const key = Object.keys(heads).find(k => heads[k].includes(h)) || Object.keys(heads).find(k => heads[k].some(a => a.length > 2 && h.startsWith(a)));
        if (key && at[key] === undefined) at[key] = x;
      });
      if (at.name !== undefined && at[must] !== undefined && Object.keys(at).length >= least) return { y, at };
    }
    return null;
  }
  /** 시트들에서 사람을 찾는다. 양식의 예시 줄(홍길동)과 아래쪽 안내 표는 뺀다. */
  function readSheets(sheets, kind = "join") {
    const { fields, heads, form, other } = KINDS[kind];
    const people = [], missing = new Set();
    let found = false, examples = 0;
    for (const { rows } of sheets) {
      const head = headerOf(rows, kind);
      if (!head) continue;
      found = true;
      for (const f of fields) if (head.at[f.key] === undefined) missing.add(f.label);
      for (const row of rows.slice(head.y + 1)) {
        const p = Object.fromEntries(fields.map(f => [f.key, head.at[f.key] === undefined ? "" : row[head.at[f.key]] || ""]));
        if (["입문", "보수", "수료"].every(w => row.includes(w))) break;
        if (!p.name && !p.phone && !p.birth) continue;
        if (heads.name.includes(bare(p.name))) continue;
        if (p.name === "홍길동" && toBirth(p.birth) === "960711") { examples++; continue; }
        people.push(p);
      }
    }
    if (!found && sheets.some(s => headerOf(s.rows, other))) throw new Error(`이 파일은 ${KINDS[other].form}${other === "join" ? "이에요" : "예요"}. 위의 ‘${KINDS[other].tab}’ 탭을 누른 뒤 올려 주세요.`);
    if (!found) throw new Error(`이름과 ${kind === "join" ? "생년월일" : "퇴사일"} 제목이 있는 표를 찾지 못했어요. ${form}인지 확인해 주세요.`);
    if (!people.length) throw new Error(examples ? "양식은 잘 읽었지만 홍길동 예시 줄만 있어요. 엑셀에 신청할 사람을 적고 저장한 뒤 다시 올려 주세요." : "양식은 잘 읽었지만 적힌 사람이 없어요. 엑셀에 신청할 사람을 적고 저장한 뒤 다시 올려 주세요.");
    return { people, examples, missing: [...missing] };
  }
  globalThis.EHSNewcomer = Object.freeze({ KINDS, MAX_PEOPLE, text, check, checkAll, personKey, shownSheets, sheetRows, readSheets });
})();
