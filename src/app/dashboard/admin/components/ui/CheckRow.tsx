import { Check, ChevronRight, X } from "lucide-react";
import type { Inspection } from "@/types/database.types";
import { InspectionWait, useCurrentInspection } from "../../../InspectionWait";

export function Status({ value }: { value: string }) {
  return (
    <span className="result">
      <i className="dot" data-value={value} />
      {value}
    </span>
  );
}
function Stage({ role, status, time, examiner }: {
  role: "Медик" | "Механик";
  status: string;
  time: string;
  examiner: string;
}) {
  const completed = status === "Допущен" || status === "Не допущен";
  const name = completed && examiner !== "—" && examiner !== role ? examiner : "";
  return (
    <span className="stage" data-completed={completed} title={[role, status, time, name].filter(Boolean).join(" · ")}>
      <span className="touch-label">{role}</span>
      {status === "Допущен" ? (
        <Check size={17} />
      ) : status === "Не допущен" ? (
        <X className="danger" size={17} />
      ) : null}
      {time.split(", ").at(-1)}
      {name && <small>{name}</small>}
    </span>
  );
}
export function CheckRow({ item: record, selected, open }: { item: Inspection; selected: boolean; open: () => void }) {
  const item = useCurrentInspection(record);
  const [day, time] = item.date.split(", ");
  return (
    <button className="entry" aria-expanded={selected} onClick={open}>
      <span className="stamp">
        {time || day} <small>{time && day}</small>
      </span>
      <span className="identity">
        <strong className={item.isBlacklisted ? "danger" : ""}>{item.driver}</strong>
        {item.isBlacklisted && <small className="danger">Примечание</small>}
        <small>{item.customer}</small>
        {(item.status === "Ожидание" || item.status === "Явиться") && <InspectionWait since={item.dateISO} />}
      </span>
      <span className="plate">
        {item.car.number}
        <small>{item.car.brand}</small>
      </span>
      {item.inspectionScope !== "mechanic" ? (
        <Stage role="Медик" status={item.medicStatus} time={item.medicTime} examiner={item.medic} />
      ) : (
        <span className="stage">—</span>
      )}
      {item.inspectionScope !== "medical" ? (
        <Stage role="Механик" status={item.mechanicStatus} time={item.mechanicTime} examiner={item.mechanic} />
      ) : (
        <span className="stage">—</span>
      )}
      <Status value={item.status} />
      <ChevronRight size={17} />
    </button>
  );
}
