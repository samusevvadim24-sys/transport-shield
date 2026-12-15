import { Check, ChevronRight, X } from "lucide-react";
import type { Inspection } from "@/types/database.types";
import { InspectionWait } from "../../../InspectionWait";

export function Status({ value }: { value: string }) {
  return (
    <span className="result">
      <i className="dot" data-value={value} />
      {value}
    </span>
  );
}
function Stage({ status, time }: { status: string; time: string }) {
  return (
    <span className="stage" title={`${status} · ${time}`}>
      {status === "Допущен" ? (
        <Check size={17} />
      ) : status === "Не допущен" ? (
        <X className="danger" size={17} />
      ) : null}
      {time.split(", ").at(-1)}
    </span>
  );
}
export function CheckRow({ item, selected, open }: { item: Inspection; selected: boolean; open: () => void }) {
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
        {item.status === "Ожидание" && <InspectionWait since={item.dateISO} />}
      </span>
      <span className="plate">
        {item.car.number}
        <small>{item.car.brand}</small>
      </span>
      {item.inspectionScope !== "mechanic" ? (
        <Stage status={item.medicStatus} time={item.medicTime} />
      ) : (
        <span className="stage">—</span>
      )}
      {item.inspectionScope !== "medical" ? (
        <Stage status={item.mechanicStatus} time={item.mechanicTime} />
      ) : (
        <span className="stage">—</span>
      )}
      <Status value={item.status} />
      <ChevronRight size={17} />
    </button>
  );
}
