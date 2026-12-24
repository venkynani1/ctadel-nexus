import { strToU8 } from "fflate";
import { COLUMN_KEYS, COLUMNS, type Group } from "./figures";
import { writeXlsx } from "./xlsx";

/** The deck's own status colours. Scheduled is a lighter step of On Going. */
const COLORS = {
  completed: "1E8E5A",
  ongoing: "1C6FD6",
  scheduled: "8DB8EC",
  wip: "D9A520",
  cancelled: "C0392B",
};
const text = (size: number) =>
  `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}"><a:solidFill><a:srgbClr val="4B5563"/></a:solidFill><a:latin typeface="Calibri"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;

/** A native PowerPoint chart with its own small workbook, so "Edit data" works. */
export function chartParts(months: Group[]): Record<string, Uint8Array> {
  const last = months.length + 1;
  const names = `<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$${last}</c:f><c:strCache><c:ptCount val="${months.length}"/>${months.map((m, i) => `<c:pt idx="${i}"><c:v>${m.name}</c:v></c:pt>`).join("")}</c:strCache></c:strRef></c:cat>`;
  const used = COLUMN_KEYS.filter((k) => months.some((m) => m[k]));
  const series = used.map((k, i) => {
    const l = String.fromCharCode(66 + i);
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>Sheet1!$${l}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${COLUMNS[k]}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="${COLORS[k]}"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></c:spPr><c:invertIfNegative val="0"/>${names}<c:val><c:numRef><c:f>Sheet1!$${l}$2:$${l}$${last}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${months.length}"/>${months.map((m, n) => `<c:pt idx="${n}"><c:v>${m[k]}</c:v></c:pt>`).join("")}</c:numCache></c:numRef></c:val></c:ser>`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="stacked"/><c:varyColors val="0"/>${series.join("")}<c:gapWidth val="70"/><c:overlap val="100"/><c:axId val="111"/><c:axId val="222"/></c:barChart><c:catAx><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="D1D5DB"/></a:solidFill></a:ln></c:spPr>${text(1100)}<c:crossAx val="222"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E5E7EB"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${text(1000)}<c:crossAx val="111"/><c:crosses val="autoZero"/></c:valAx></c:plotArea><c:legend><c:legendPos val="t"/><c:overlay val="0"/>${text(1100)}</c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`;
  const workbook = writeXlsx(
    [
      {
        name: "Sheet1",
        widths: [12, ...used.map(() => 12)],
        rows: [
          [{ value: "Month" }, ...used.map((k) => ({ value: COLUMNS[k] }))],
          ...months.map((m) => [{ value: m.name }, ...used.map((k) => ({ value: m[k] }))]),
        ],
      },
    ],
    "Monthly comparison",
  );
  return {
    "ppt/charts/chart1.xml": strToU8(xml),
    "ppt/charts/_rels/chart1.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/package" Target="../embeddings/chart1.xlsx"/></Relationships>`,
    ),
    "ppt/embeddings/chart1.xlsx": new Uint8Array(workbook),
  };
}
