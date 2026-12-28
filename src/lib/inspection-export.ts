import XLSX from "xlsx-js-style";
import { journalTimestamp, type JournalEntry, type JournalStage } from "./inspection-journal";

function mechanicResult(item: JournalEntry) {
  const reasons = (item.mechanicReasons ?? []).map((reason) => reason.trim()).filter(Boolean);
  if (reasons.length) return reasons.join("; ");
  return item.mechanicStatus === "Допущен" ? "Исправно" : "Причина не указана";
}

function isAnnulled(item: JournalEntry) {
  return item.status === "Аннулирован" || Boolean(item.annulledAt);
}

export function buildJournalWorkbook(stage: JournalStage, entries: JournalEntry[]) {
  const medical = stage === "medical";
  const headers = [
    "№ П/П",
    "Фамилия, собственное имя, Отчество (если таковое имеется) водителя механического транспортного средства",
    "Место работы водителя",
    medical
      ? "Дата и точное время проведения предрейсового и иного медицинского обследования водителя"
      : "Дата и точное время проведения предрейсового и иного осмотра водителя и ТС",
    "",
    medical
      ? "Результаты предрейсового и иного медицинского обследования (наличие/отсутствие паров алкоголя)"
      : "Результаты осмотра транспортного средства",
    "кол-во проверок",
    medical ? "Решение, принятое по результатам медицинского осмотра" : "Решение, принятое по результатам осмотра",
    medical
      ? "Фамилия, собственное имя, отчество и подпись лица, проводившего медицинский осмотр"
      : "Фамилия, собственное имя, отчество и подпись лица, проводившего осмотр",
    "ПОДПИСЬ",
    "Гос. Номер",
    "Автомобиль",
  ];

  let firstYear = "";
  let lastYear = "";
  const rows = entries.map((item, index) => {
    const stamp = journalTimestamp(item.performedAt);
    if (stamp) {
      firstYear ||= stamp.year;
      lastYear = stamp.year;
    }
    const status = medical ? item.medicStatus : item.mechanicStatus;
    const examiner = medical ? item.medic : item.mechanic;
    return [
      index + 1,
      item.driver,
      item.customer,
      stamp?.date ?? "—",
      stamp?.time ?? "—",
      medical ? item.alcohol ?? "" : mechanicResult(item),
      1,
      isAnnulled(item) ? `Аннулирован\n(было: ${status})` : status,
      examiner === "—" ? "" : examiner,
      "",
      item.car.number,
      item.car.brand,
    ];
  });

  // Keep the existing 12-column printable form and the merged cells in the heading.
  const title = medical
    ? "Журнал проведения предрейсовых и иных медицинских обследований водителей"
    : "Журнал проведения предрейсовых и иных осмотров водителей и транспортных средств";
  const heading = [
    medical ? "Приложение 2" : "Приложение",
    title,
    "Форма",
    `Начат "___" ____________ ${firstYear || "____"}г.`,
    `Окончен "___" ____________ ${lastYear || "____"}г.`,
  ].map((text) => [...Array<string>(7).fill(""), text]);
  const sheet = XLSX.utils.aoa_to_sheet([...heading, [], headers, ...rows]);
  sheet["!cols"] = [5, 16, 17.5, 11, 9, medical ? 8 : 20, 8, 18, 15.5, 6, 8.5, 18].map((wch) => ({ wch }));
  sheet["!rows"] = [];
  sheet["!rows"][1] = { hpt: 55 };
  sheet["!rows"][6] = { hpt: 54 };
  sheet["!merges"] = ["H1:J1", "H2:J2", "H3:J3", "H4:J4", "H5:J5", "D7:E7"].map((range) => XLSX.utils.decode_range(range));

  for (let row = 0; row < heading.length; row++) {
    sheet[`H${row + 1}`].s = {
      font: { name: "Calibri", sz: 9 },
      alignment: { vertical: "center", horizontal: row === 0 ? "left" : "center", wrapText: row === 1 },
    };
  }
  const edge = { style: "thin" };
  for (let row = 6; row < 7 + entries.length; row++) {
    for (let col = 0; col < headers.length; col++) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c: col })];
      const cancelled = row >= 7 && col === 7 && isAnnulled(entries[row - 7]);
      cell.s = {
        font: { name: "Calibri", sz: row === 6 ? 5 : 9, ...(cancelled && { bold: true, color: { rgb: "A61B1B" } }) },
        alignment: { vertical: "center", horizontal: "center", wrapText: true },
        border: { top: edge, bottom: edge, left: edge, right: edge },
      };
    }
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, medical ? "Журнал медика" : "Журнал механика");
  return workbook;
}

export function downloadJournal(stage: JournalStage, entries: JournalEntry[], period: string) {
  const prefix = stage === "medical" ? "Medical" : "Mechanic";
  XLSX.writeFile(buildJournalWorkbook(stage, entries), `${prefix}_Journal_${period}.xlsx`);
}
