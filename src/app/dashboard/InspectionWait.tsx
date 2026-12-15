import { useEffect, useState } from "react";

export function InspectionWait({ since }: { since?: string }) {
  const start = Date.parse(since ?? "");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  if (!Number.isFinite(start)) return null;
  const minutes = Math.max(0, Math.floor((now - start) / 60000));
  if (minutes >= 720) return <small>Срок истёк</small>;
  return (
    <small className="block" title="Срок действия заявки — 12 часов">
      Ожидание: {minutes >= 60 && `${Math.floor(minutes / 60)} ч `}{minutes % 60} мин
    </small>
  );
}
