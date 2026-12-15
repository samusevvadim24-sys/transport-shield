import { useLayoutEffect, useRef, useState } from "react";
import { Stethoscope, Wrench, X } from "lucide-react";
import type { Inspection } from "@/types/database.types";
import { Status } from "./CheckRow";
import { InspectionWait } from "../../../InspectionWait";

type Props = {
  item: Inspection;
  close: () => void;
  approve: () => Promise<void>;
  summon: () => Promise<void>;
  reset: () => Promise<void>;
  reject: () => void;
  remove: () => void;
};
function lookup(value: string, company = false) {
  window.dispatchEvent(
    new CustomEvent(company ? "transport-shield:company" : "transport-shield:open-customer", { detail: value }),
  );
  window.scrollTo(0, 0);
}
export function CheckCard({ item, close, approve, summon, reset, reject, remove }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    const d = dialog.current!;
    const small = matchMedia("(max-width: 1099px)");
    function present() {
      if (d.open) d.close();
      if (small.matches) d.showModal();
      else d.show();
    }
    present();
    small.addEventListener("change", present);
    return () => {
      small.removeEventListener("change", present);
      d.close();
    };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }
  const docs = item.documents;
  return (
    <dialog
      ref={dialog}
      className="inspection"
      aria-label={`Осмотр № ${item.docId}`}
      onCancel={close}
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <div className="sheet-top">
        Осмотр № {item.docId}
        <button aria-label="Закрыть осмотр" title="Закрыть осмотр" onClick={close}>
          <X />
        </button>
      </div>
      <div className="inspection-body">
        <small>{item.date}</small>
        {item.status === "Ожидание" && <InspectionWait since={item.dateISO} />}
        {item.status === "Просрочен" && <small>Срок ожидания истёк через 12 часов</small>}
        <h2>
          <button className="link" onClick={() => lookup(item.driver)}>
            {item.driver}
          </button>
        </h2>
        <button className="link" onClick={() => lookup(item.customer, true)}>
          {item.customer}
        </button>{" "}
        · ID {String(item.id).split("_")[0]}
        {item.isBlacklisted && <p className="danger">Примечание</p>}
        <p className="mt-3">
          <Status value={item.status} />
        </p>
        <section>
          <h3>Автомобиль</h3>
          {item.car.number} · {item.car.brand}
        </section>
        <section>
          <h3>Документы</h3>
          <dl>
            <dt>ВУ {docs.license}</dt>
            <dd>до {docs.licenseExpires}</dd>
            <dt>Медсправка</dt>
            <dd>{docs.medical}</dd>
            <dt>Техосмотр</dt>
            <dd>{docs.inspection}</dd>
          </dl>
        </section>
        {item.inspectionScope !== "mechanic" && (
          <section>
            <h3>
              <Stethoscope size={20} />
              Медосмотр
            </h3>
            <Status value={item.medicStatus} />
            <p>
              {item.medic} · {item.medicTime}
            </p>
            {item.medicTime !== "—" && (
              <dl>
                <dt>Давление</dt>
                <dd>
                  {item.bloodPressureSystolic != null && item.bloodPressureDiastolic != null
                    ? `${item.bloodPressureSystolic}/${item.bloodPressureDiastolic}`
                    : "—"}
                </dd>
                <dt>Алкоголь, мг/л</dt>
                <dd>{item.alcohol ?? "—"}</dd>
                <dt>Наркотест</dt>
                <dd className={item.drugIntoxication ? "danger" : ""}>
                  {item.drugIntoxication ? "Положительный" : "Отрицательный"}
                </dd>
              </dl>
            )}
          </section>
        )}
        {item.inspectionScope !== "medical" && (
          <section>
            <h3>
              <Wrench size={20} />
              Техосмотр
            </h3>
            <Status value={item.mechanicStatus} />
            <p>
              {item.mechanic} · {item.mechanicTime}
            </p>
            {item.mechanicTime !== "—" && <p>{item.mechanicReasons?.join(", ") || "Без замечаний"}</p>}
          </section>
        )}
      </div>
      {item.status !== "Просрочен" && <fieldset className="decisions" disabled={busy}>
        {item.status === "Ожидание" ? (
          <>
            <button className="pill solid" onClick={() => run(approve)}>
              Допустить
            </button>
            <button className="pill" onClick={reject}>
              Не допустить
            </button>
            <button className="underline" onClick={() => run(summon)}>
              Вызвать на пункт
            </button>
          </>
        ) : (
          <>
            <button className="pill" onClick={() => run(reset)}>
              В ожидание
            </button>
            <button className="pill danger" onClick={remove}>
              Удалить
            </button>
          </>
        )}
      </fieldset>}
    </dialog>
  );
}
