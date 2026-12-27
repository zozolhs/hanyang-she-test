"use strict";
// V2.0 candidate only; no source medical grade or clinical diagnosis is synthesized.
window.HCHealthV2 = Object.freeze({
  analyze: function analyzeHealthV2(pages) {
    const first = String(pages?.[0] || "").normalize("NFKC"),
      all = (pages || []).map(x => String(x || "").normalize("NFKC")).join("\n");
    const s = all.includes("성모병원"),
      g = all.includes("굿모닝병원"),
      hospital = s === g ? "확인필요" : s ? "평택성모병원" : "굿모닝병원";
    const kind = /특수\s*건\s*강\s*진\s*단\s*개\s*인\s*표/.test(first)
      ? "특수"
      : /배치(?:전)?\s*건\s*강\s*진\s*단\s*개\s*인\s*표/.test(first)
        ? "배치전"
        : /일반\s*건\s*강\s*진\s*단\s*개\s*인\s*표/.test(first)
          ? "일반"
          : "확인필요";
    const rows = [],
      notes = [],
      push = (name, value, grade, rule) => rows.push({ name, value: value ?? "미추출", grade: value == null ? "보류" : grade, rule });
    const numeric = (t, re) => {
      const m = t.match(re);
      return m && Number.isFinite(Number(m[1])) ? Number(m[1]) : null;
    };
    const gen = label => numeric(first, new RegExp(label + "\\s+[\\d.]+\\s*(?:미만|이하|이상)\\s+([\\d.]+)"));
    const gradeNames = ["A", "B", "C", "D2 검토"];
    const band = (v, c, d, b) => (v == null ? "보류" : gradeNames[d(v) ? 3 : c(v) ? 2 : b && b(v) ? 1 : 0]);
    const sourceRegion = first.match(/건\s*강\s*구\s*분([\s\S]{0,650}?)(?=소\s*견\s*및\s*조\s*치|검\s*진\s*기\s*관|$)/);
    // A source label is only trusted in a recognized general form. Uncertain or partial labels must not be treated as absence.
    // Some general forms print the grade immediately before the health division label.
    const sourceWindow = first.match(/(?:심\s*전\s*도|기\s*타\s*검\s*사)([\s\S]*?)(?=소\s*견\s*및\s*조\s*치|검\s*진\s*기\s*관|$)/);
    const generalGradeText = sourceWindow?.[1] || sourceRegion?.[1] || "";
    const explicit = kind === "일반" && !!sourceRegion && /\b(?:A|B|C|D1|D2|C1|C2)\s+[가-힣]/.test(generalGradeText);
    const sourceGrades =
      kind === "일반"
        ? explicit
          ? [...generalGradeText.matchAll(/\b(?:D1|D2|C1|C2|C|B|A)\s+[가-힣]+(?:[ \t]+[가-힣]+)*/g)].map(m => m[0])
          : []
        : all
            .split("\n")
            .filter(l =>
              /^\s*(?:A|C1|C2|D1|D2|R|CN|DN)\s+[^\n]+\s(?:A|C1|C2|D1|D2|R|CN|DN)\s*$|^[^\n]+:\s*[^\n]+\s(?:A|C1|C2|D1|D2|R|CN|DN)\s*$/.test(
                l
              )
            )
            .map(l => l.trim().match(/\b(?:A|C1|C2|D1|D2|R|CN|DN)$/)?.[0])
            .filter(Boolean);
    const sourceStatus =
      explicit || sourceGrades.length ? "기재" : kind === "일반" && sourceRegion && !sourceRegion[1].trim() ? "미기재" : "확인필요";
    if (hospital === "확인필요" || kind === "확인필요")
      return {
        hospital,
        kind,
        sourceStatus: "확인필요",
        rows,
        notes: ["병원 또는 검진유형 확인 필요"],
        summary: "판정 보류",
        exportable: false
      };
    if (kind === "일반") {
      const bp = first.match(/혈\s*압\s+\d+\/\d+\s*(?:미만|이하)\s+(\d+)\s*\/\s*(\d+)\s*mmHg/i);
      const sys = bp ? Number(bp[1]) : null,
        dia = bp ? Number(bp[2]) : null;
      push(
        "혈압",
        bp ? `${sys}/${dia}` : null,
        sys == null
          ? "보류"
          : sys >= 160 || dia >= 100
            ? "D2 검토"
            : sys >= 140 || dia >= 90
              ? "C"
              : s && (sys >= 120 || dia >= 80 || dia < 60)
                ? "B"
                : "A",
        "병원별 혈압 경계값"
      );
      const f = gen("혈당\\(식전\\)");
      push(
        "공복혈당",
        f,
        band(
          f,
          v => v >= (s ? 111 : 126),
          v => v >= 140 || (s && v <= 60),
          v => s && v >= 100
        ),
        "병원별 공복혈당"
      );
      const tc = gen("총콜레스테롤"),
        tg = gen("중성지방"),
        hdl = gen("HDL\\s*콜레스테롤"),
        ldl = gen("LDL\\s*콜레스테롤");
      push(
        "총콜레스테롤",
        tc,
        band(
          tc,
          v => v >= (s ? 240 : 260),
          () => false,
          v => g && v >= 240
        ),
        "단독 D2 확정 금지"
      );
      push(
        "중성지방",
        tg,
        band(
          tg,
          v => v >= 200,
          v => v >= 500
        ),
        "200/500"
      );
      push(
        "HDL",
        hdl,
        band(
          hdl,
          v => v < 40,
          () => false
        ),
        "40 미만 관리, 단독 D2 금지"
      );
      push(
        "LDL",
        ldl,
        band(
          ldl,
          v => v >= (s ? 150 : 160),
          v => v >= 190
        ),
        "병원별 LDL"
      );
      const ast = gen("혈청\\s*GOT"),
        alt = gen("혈청\\s*GPT"),
        ggt = numeric(first, /감마\s*GTP\s+(?:\d+\s*이하|M\s*:\s*\d+\s*-\s*\d+)\s+([\d.]+)/);
      const sex = all.match(/성\s*별\s*\/\s*연\s*령\s*(남|여)/)?.[1] ?? null;
      push(
        "AST",
        ast,
        band(
          ast,
          v => v > (s ? 50 : 55),
          v => v >= 100,
          v => g && v > 45
        ),
        "병원별 AST"
      );
      push(
        "ALT",
        alt,
        band(
          alt,
          v => v > (s ? 45 : 55),
          v => v >= 100,
          v => v > (s ? 35 : 45)
        ),
        "병원별 ALT"
      );
      push(
        "r-GTP",
        ggt,
        s && !sex
          ? "보류"
          : band(
              ggt,
              v => v >= (s ? (sex === "여" ? 46 : 78) : 75),
              v => v >= (s && sex === "여" ? 100 : 200),
              v => s && sex === "남" && v > 63
            ),
        "성별·병원별 경계"
      );
      const hb = numeric(first, /혈색소량\s+([\d.]+)\s*g\/dL/);
      push(
        "혈색소",
        hb,
        !sex
          ? "보류"
          : band(
              hb,
              v => v < (sex === "여" ? 11 : 12),
              v => v < (sex === "여" ? 10 : 11),
              v => s && v > (sex === "여" ? 15.5 : 16.5)
            ),
        "성별 기준, 여성 과다 검증 필요"
      );
      const cr = gen("크레아티닌"),
        egfr = gen("신사구체여과율");
      push(
        "크레아티닌",
        cr,
        band(
          cr,
          v => v >= (s ? 1.5 : 1.6),
          () => false
        ),
        "단독 D2 확정 금지"
      );
      push(
        "eGFR",
        egfr,
        band(
          egfr,
          v => (s ? v <= 60 : v < 60),
          v => v < 45
        ),
        "45/60"
      );
      const u = first.match(/요\s*단\s*백\s+음성\(-\)\s+(음성|약양성\s*\([+\/-]+\)|TRACE|[1234]\+|양성\s*\([+]+\))/i)?.[1] ?? null;
      push(
        "요단백",
        u,
        u == null ? "보류" : /음성/.test(u) ? "A" : /약양성|trace/i.test(u) ? (s ? "A" : "B") : /1\+|양성\(\+\)/.test(u) ? "C" : "보류",
        "양성 정도 확인; 미검증 범위 보류"
      );
      notes.push("병력·치료 이력 및 흉부·심전도 소견 별도 확인. 수치만으로 공식 판정 확정 금지.");
    } else {
      const sections = [];
      for (const p of pages) {
        const t = String(p || "").normalize("NFKC");
        const stage = t.match(/(?:특수|배치(?:전)?)\s*건\s*강\s*진\s*단\s*개\s*인\s*표\s*\(([12])차\)/)?.[1];
        if (stage || !sections.length) sections.push({ stage: stage || "?", text: t });
        else sections[sections.length - 1].text += "\n" + t;
      }
      for (const sec of sections) {
        const t = sec.text,
          stage = sec.stage;
        const get = (f, side, bc = false) =>
          numeric(
            t,
            new RegExp(
              "(?:^|\\n)\\s*(?:" +
                (bc ? "골도청력" : "기도청력") +
                "\\s*" +
                f +
                "Hz\\s*\\(" +
                side +
                "\\)|" +
                (bc ? "BC" : "AC") +
                "\\(" +
                f +
                "Hz\\s*" +
                (side === "좌" ? "Lt" : "Rt") +
                "\\))\\s+(-?\\d+(?:\\.\\d+)?)"
            )
          );
        const freqs = kind === "배치전" ? [500, 1000, 2000, 3000, 4000] : s ? [1000, 2000, 3000, 4000] : [2000, 3000, 4000];
        const pair = ["좌", "우"].map(side => ({ side, v: freqs.map(f => get(f, side)) }));
        if (stage === "1" && pair.some(o => o.v.some(v => v != null))) {
          const hit = o => o.v.some((v, i) => v != null && v >= (freqs[i] === 2000 || (g && freqs[i] <= 1000) ? 30 : 40));
          for (const o of pair) {
            const r = o.v.some(v => v == null)
              ? "보류"
              : hit(o) || (s && pair.some(hit))
                ? "R"
                : s || kind !== "배치전"
                  ? "A"
                  : get(6000, o.side) == null
                    ? "보류"
                    : get(6000, o.side) >= 40
                      ? "C2 검토"
                      : "A";
            push(`1차 청력 ${o.side}`, o.v.map(v => v ?? "?").join("/"), r, "주파수별 추가검사 후보");
          }
        } else if (stage === "2") {
          for (const side of ["좌", "우"]) {
            const v = [500, 1000, 2000].map(f => get(f, side)),
              a = get(4000, side),
              b = get(4000, side, true);
            if (v.every(x => x == null) && a == null && b == null) continue;
            const avg = v.every(x => x != null) ? v.reduce((x, y) => x + y, 0) / 3 : null;
            push(
              `2차 청력 ${side}`,
              avg == null ? null : `평균 ${avg.toFixed(1)} / 기도 ${a ?? "?"} / 골도 ${b ?? "?"}`,
              "보류",
              avg != null && a != null && b != null && avg >= 30 && a >= 40 && b >= 35 && a - b >= 0 && a - b <= 15
                ? "D1·D2 정밀검토 조건 충족; 직업성 확인"
                : "C1·C2·D1·D2 구분은 의료진 검토"
            );
          }
        }
        const fvc = numeric(t, /(?:^|\n)\s*(?:%FVC|FVC\(%\))\s+([\d.]+)/),
          ratio = numeric(t, /(?:^|\n)\s*FEV1\/FVC\s*\(%\)\s+([\d.]+)/);
        if (fvc != null || ratio != null)
          push(
            `${stage}차 폐기능`,
            fvc == null || ratio == null ? null : `${fvc} / ${ratio}`,
            fvc == null || ratio == null || fvc <= 0 || ratio <= 0 ? "보류" : fvc < 80 || ratio < 70 ? "C2 검토" : "A",
            "FVC 80%, FEV1/FVC 70%; 흉부 판독 별도"
          );
        const xr = t.match(/(?:^|\n)\s*(?:흉부판독|흉부X-선\(특검\))\s+([^\n]+)/);
        if (xr) {
          const result = xr[1].trim();
          if (!/^정상(?:\s|$)/.test(result)) push(stage + "차 흉부 방사선", "판독 문구 확인", "보류", "현재 이상·과거 수술 흔적 구분 필요");
        }
        if (/톨루엔|페놀/.test(t)) {
          const positive =
            /(?:Glucose요당|Protein요단백|LEUKO백혈구|Occult Blood요잠혈반응|요당\(Glucose\)|요단백\(Protein\)|요잠혈)\s+양성/.test(t);
          const bun = numeric(t, /BUN혈중요소질소\s+([\d.]+)/);
          push(
            `${stage}차 유기화합물`,
            positive ? "소변 양성" : bun != null ? `BUN ${bun}` : null,
            positive && stage === "1" ? "R 검토" : stage === "2" && (positive || bun > 20) ? "C2 검토" : "보류",
            "비뇨기계 후보; 기타 표적장기 확인"
          );
        }
      }
      notes.push("특수·배치전의 공식 유해인자별 판정 및 사내 출력 코드 확인 전에는 엑셀 출력 보류.");
    }
    const order = { "A": 0, "B": 1, "C": 2, "C2 검토": 2, "R": 3, "R 검토": 3, "D2 검토": 4, "보류": 5 };
    const summary = rows.length ? rows.reduce((a, r) => ((order[r.grade] ?? 5) > (order[a] ?? 5) ? r.grade : a), "A") : "보류";
    return { hospital, kind, sourceStatus, sourceGrades: [...new Set(sourceGrades)], rows, notes, summary, exportable: false };
  }
});
