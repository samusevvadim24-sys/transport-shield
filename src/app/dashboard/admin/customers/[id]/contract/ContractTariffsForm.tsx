import { useState, type FormEvent } from "react";
import { contractPointsError, validContractPoints, type ContractData } from "@/lib/contract";
import { formatCalendarDate } from "@/lib/minsk-time";
import type { InspectionPoint } from "@/types/database.types";

const empty = { id: "", name: "", address: "", medical_exam_price: "", mechanic_exam_price: "" };
const labels = {
  id: "Номер пункта", name: "Название пункта", address: "Адрес пункта",
  medical_exam_price: "Медосмотр, BYN", mechanic_exam_price: "Техосмотр, BYN",
};
type Field = keyof typeof empty;

function price(text: string) {
  return /^\d+([,.]\d{1,2})?$/.test(text.trim()) ? Number(text.replace(",", ".")) : NaN;
}

interface Props {
  data: ContractData;
  onConfirm: (points: InspectionPoint[]) => Promise<void>;
}

export default function ContractTariffsForm({ data: { customer, options }, onConfirm }: Props) {
  const [rows, setRows] = useState<typeof empty[]>(options.length ? [] : [empty]);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  function change(next: typeof rows) {
    setRows(next);
    setConfirmed(false);
    setError("");
  }
  function add(point: InspectionPoint) {
    change([...rows, {
      id: String(point.id), name: point.name, address: point.address,
      medical_exam_price: Number(point.medical_exam_price).toFixed(2),
      mechanic_exam_price: Number(point.mechanic_exam_price).toFixed(2),
    }]);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !confirmed) return;
    const points = rows.map((row) => ({
      id: /^\d+$/.test(row.id.trim()) ? Number(row.id) : NaN, name: row.name.trim(), address: row.address.trim(),
      medical_exam_price: price(row.medical_exam_price), mechanic_exam_price: price(row.mechanic_exam_price),
    }));
    if (!validContractPoints(points)) return setError(contractPointsError);
    setSaving(true);
    setError("");
    try {
      await onConfirm(points);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить условия договора");
      setSaving(false);
    }
  }
  return (
    <main className="frame max-w-3xl space-y-4 print:hidden">
      <h1 className="text-xl font-bold">{customer.name} · Договор № {customer.contract_number} от {formatCalendarDate(customer.contract_date)}</h1>
      <p>{options.length
        ? "Выберите пункты для приложения № 2. Показаны данные на момент оформления договора. Проверьте адреса и тарифы."
        : "Тарифы на дату договора не сохранены. Внесите пункты и цены из подписанного приложения № 2. Если приложения нет, уточните условия до печати."}</p>
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="space-y-4">
          {options.map((point) => (
            <button key={point.id} type="button" className="pill" onClick={() => add(point)}
              disabled={rows.some((row) => Number(row.id) === point.id)}>
              Добавить № {point.id} · {point.name} · {point.address || "Уточните адрес"}
            </button>
          ))}
          {rows.map((row, index) => (
            <fieldset key={index} className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2">
              <legend>Пункт {index + 1}</legend>
              {(Object.keys(labels) as Field[]).map((key) => (
                <label key={key} className={key === "address" ? "sm:col-span-2" : ""}>{labels[key]}
                  <input required className="field" name={key} value={row[key]}
                    inputMode={key === "id" ? "numeric" : key.endsWith("price") ? "decimal" : "text"}
                    onChange={(event) => change(rows.map((item, i) => i === index ? { ...item, [key]: event.target.value } : item))} />
                </label>
              ))}
              <button type="button" className="pill danger" onClick={() => change(rows.filter((_, i) => i !== index))}>Убрать пункт</button>
            </fieldset>
          ))}
          <button type="button" className="pill" onClick={() => change([...rows, empty])}>Добавить пункт вручную</button>
          <label className="block"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{" "}
            Сверил пункты и тарифы с договором. После сохранения изменить их нельзя.
          </label>
          {error && <p role="alert" className="danger">{error}</p>}
          <button type="submit" disabled={!confirmed || !rows.length} className="pill solid">
            {saving ? "Сохранение…" : "Зафиксировать и открыть договор"}
          </button>
        </fieldset>
      </form>
    </main>
  );
}
