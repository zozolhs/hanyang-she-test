'use strict';
(()=>{
function build(ExcelJS,exportRows){
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Chkup");

      const headers = [
        "프로젝트코드", "근로자번호", "근로자명", "생년월일", "협력업체명", "업체구분", "취업일자",
        "입력여부", "건강검진구분 *", "건강검진차수 *", "건강검진일자 *", "검진결과 *", "위험도",
        "질병소견자여부", "고혈압", "당뇨", "고지혈증", "이상지질", "간장질환",
        "심전도", "흉부질환", "신장질환", "기타", "소견서여부", "최고혈압수치",
        "최저혈압수치", "혈당수치", "병원명", "비고사항"
      ];

      const colWidths = [
        14, 14, 14, 15, 16, 22, 14,
        12, 16, 16, 16, 14, 14,
        16, 12, 12, 12, 12, 12,
        12, 12, 12, 12, 13, 15,
        15, 13, 16, 52
      ];

      ws.columns = colWidths.map((w) => ({ width: w }));

      const thinBorder = {
        top: { style: "thin", color: { argb: "FF000000" } },
        left: { style: "thin", color: { argb: "FF000000" } },
        bottom: { style: "thin", color: { argb: "FF000000" } },
        right: { style: "thin", color: { argb: "FF000000" } }
      };

      const purpleFill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFCCCCFF" }
      };

      const yellowFill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFFFFF00" }
      };

      ws.getCell(1, 1).value = "검진결과";
      ws.mergeCells(1, 1, 1, 8);

      const topLabels = ["", "정상A", "정상B", "정상C1", "정상C2", "질환D1", "질환D2", "2차검진대상"];
      const topCodes = ["검진결과", "ML04901", "ML04902", "ML04903", "ML04904", "ML04905", "ML04906", "ML04907"];

      for (let c = 1; c <= 8; c++) {
        ws.getCell(2, c).value = topLabels[c - 1];
        ws.getCell(3, c).value = topCodes[c - 1];
      }

      for (let r = 1; r <= 3; r++) {
        ws.getRow(r).height = 16.5;
        for (let c = 1; c <= 8; c++) {
          const cell = ws.getCell(r, c);
          const isHeaderArea = r === 1 || c === 1;
          cell.font = { name: "맑은 고딕", size: 9, bold: isHeaderArea, color: { argb: "FF000000" } };
          cell.alignment = { vertical: "middle", horizontal: "center" };
          cell.border = thinBorder;
          if (isHeaderArea) {
            cell.fill = purpleFill;
          }
        }
      }

      ws.getRow(4).height = 15;

      ws.getRow(5).height = 14;
      ws.getRow(6).height = 14;

      for (let c = 1; c <= 29; c++) {
        ws.getCell(5, c).value = headers[c - 1];
        ws.mergeCells(5, c, 6, c);

        const isYellowCol = c >= 9 && c <= 13;
        const headerFill = isYellowCol ? yellowFill : purpleFill;

        for (let r = 5; r <= 6; r++) {
          const hCell = ws.getCell(r, c);
          hCell.font = { name: "맑은 고딕", size: 9, bold: true, color: { argb: "FF000000" } };
          hCell.alignment = { vertical: "middle", horizontal: "center", wrapText: false };
          hCell.fill = headerFill;
          hCell.border = thinBorder;
        }
      }

      let currentRow = 7;
      for (const pdata of exportRows) {
        const row = ws.getRow(currentRow);
        row.height = 16.5;

        const rowValues = [
          "19VQ",
          "",
          pdata.근로자명,
          pdata.생년월일,
          "한양이엔지㈜",
          "P5 FAB1 Ph1 (FAB)",
          "",
          "Y",
          "일반검진",
          1,
          pdata.건강검진일자,
          pdata.검진결과,
          pdata.위험도,
          pdata.질병소견자여부,
          pdata.고혈압,
          pdata.당뇨,
          pdata.고지혈증,
          pdata.이상지질,
          pdata.간장질환,
          pdata.심전도,
          pdata.흉부질환,
          pdata.신장질환,
          pdata.기타,
          pdata.소견서여부,
          pdata.최고혈압수치,
          pdata.최저혈압수치,
          pdata.혈당수치,
          pdata.병원명,
          pdata.비고사항
        ];

        for (let c = 1; c <= 29; c++) {
          const cell = row.getCell(c);
          cell.value = rowValues[c - 1];
          cell.font = { name: "맑은 고딕", size: 9, bold: false, color: { argb: "FF000000" } };
          cell.alignment = {
            vertical: "middle",
            horizontal: c === 29 ? "left" : "center",
            wrapText: false
          };
          cell.border = thinBorder;
        }

        currentRow++;
      }


return wb;
}
window.EHSHealthExcelRenderer=Object.freeze({version:'20261211-health-split4',build});
})();
