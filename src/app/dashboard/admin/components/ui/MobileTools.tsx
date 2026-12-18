"use client";

import { useState } from "react";
import { Modal } from "../../../Modal";
import { Calendar, Download } from "lucide-react";

export function LoadingDialog() {
  return (
    <div className="opening-dialog">
      <div role="status">Загрузка…</div>
    </div>
  );
}

// Keep all fields mounted: browser validation and unsaved edits survive section jumps.
export function FormLinks({ labels }: { labels: string[] }) {
  return (
    <nav className="form-links" aria-label="Разделы формы">
      {labels.map((label, index) => (
        <button type="button" key={label} onClick={(event) => {
          const form = event.currentTarget.form;
          if (!form) return;
          const section = index ? form.querySelectorAll("h3")[index - 1] : form;
          section?.scrollIntoView({ block: "start" });
        }}>
          {label}
        </button>
      ))}
    </nav>
  );
}

type Dates = { start: string; end: string };
type PeriodProps = Dates & {
  apply: (range: Dates) => void;
  today: () => void;
  week: () => void;
  month: () => void;
  progress: string;
  medical?: () => void;
  mechanic?: () => void;
};

function shortDate(date: string) {
  return date ? date.split("-").reverse().join(".") : "…";
}

function DateSheet({ start, end, apply, today, week, month, close }: PeriodProps & { close: () => void }) {
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);
  const invalid = Boolean(from && to && from > to);
  function select(action: () => void) {
    action();
    close();
  }
  return (
    <Modal size="compact" title="Период осмотров" onClose={close} dismissOutside actions={
      <>
        <button onClick={() => select(() => apply({ start: "", end: "" }))}>Все даты</button>
        <button disabled={invalid} onClick={() => select(() => apply({ start: from, end: to }))}>Применить</button>
      </>
    }>
      <div className="period-shortcuts">
        <button onClick={() => select(today)}>Сегодня</button>
        <button onClick={() => select(week)}>Неделя</button>
        <button onClick={() => select(month)}>Месяц</button>
      </div>
      <div className="date-range">
        <label>С<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>По<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {invalid && <p role="alert">Дата начала не может быть позже даты окончания.</p>}
    </Modal>
  );
}

export function JournalTools(props: PeriodProps) {
  const [sheet, setSheet] = useState<"dates" | "export" | null>(null);
  const { start, end, progress, medical, mechanic } = props;
  const label = !start && !end ? "Все даты" : start === end ? shortDate(start) : `${shortDate(start)} — ${shortDate(end)}`;
  const close = () => setSheet(null);
  return (
    <>
      <button className="pill mobile-period" aria-haspopup="dialog" onClick={() => setSheet("dates")}>
        <Calendar size={17} /><span>{label}</span>
      </button>
      {medical && mechanic && (
        <button className="pill solid mobile-export" aria-haspopup="dialog" disabled={!!progress} onClick={() => setSheet("export")}>
          <Download size={17} />{progress || "Экспорт"}
        </button>
      )}
      {sheet === "dates" && <DateSheet {...props} close={close} />}
      {sheet === "export" && medical && mechanic && (
        <Modal size="compact" title="Экспорт в Excel" subtitle={label} onClose={close} dismissOutside>
          <div className="export-options">
            <button className="pill" onClick={() => { close(); medical(); }}><Download size={18} />Журнал медика</button>
            <button className="pill" onClick={() => { close(); mechanic(); }}><Download size={18} />Журнал механика</button>
          </div>
        </Modal>
      )}
    </>
  );
}
