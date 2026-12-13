"use client";
export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <section className="wait whole" role="alert">
      <strong>Не удалось открыть страницу</strong>
      <button className="pill solid" onClick={reset}>
        Повторить
      </button>
      <a className="underline" href="/login">
        Вернуться ко входу
      </a>
    </section>
  );
}
