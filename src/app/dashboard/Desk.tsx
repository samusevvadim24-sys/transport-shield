"use client";

import { APP_NAME } from "@/lib/brand";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, LogOut, Moon, RotateCcw, Search, Sun, X } from "lucide-react";

const themeKey = "ts:appearance";
let preference: string | null = null;
function isDark() {
  try {
    return (localStorage.getItem(themeKey) ?? preference) === "night";
  } catch {
    return preference === "night";
  }
}
function watch(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener(themeKey, update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(themeKey, update);
  };
}
function setMode(night: boolean) {
  preference = night ? "night" : "day";
  try {
    localStorage.setItem(themeKey, preference);
  } catch {
    /* Private browsing */
  }
  window.dispatchEvent(new Event(themeKey));
}
function useNight() {
  return useSyncExternalStore(watch, isDark, () => false);
}
export function Desk({ children }: { children: ReactNode }) {
  useEffect(() => {
    function dismiss(e: Event) {
      if (!(e.target instanceof Element)) return;
      for (const d of document.querySelectorAll<HTMLDetailsElement>(".desk details[open]"))
        if (!d.contains(e.target)) d.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
    };
  }, []);
  return (
    <div className="desk" data-night={useNight()}>
      {children}
    </div>
  );
}
export function Appearance() {
  const night = useNight();
  return (
    <div className="appearance" role="group" aria-label="Оформление">
      <button aria-label="Светлая тема" title="Светлая тема" aria-pressed={!night} onClick={() => setMode(false)}>
        <Sun size={18} />
      </button>
      <button aria-label="Тёмная тема" title="Тёмная тема" aria-pressed={night} onClick={() => setMode(true)}>
        <Moon size={18} />
      </button>
    </div>
  );
}
export function LogoutButton({ logout, className, children }: {
  logout: () => void | Promise<void>;
  className?: string;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <>
    <button type="button" className={className} disabled={busy} aria-busy={busy} onClick={async () => {
      setBusy(true);
      setError("");
      try { await logout(); }
      catch (error) { setError(error instanceof Error ? error.message : "Не удалось выйти. Повторите попытку."); }
      finally { setBusy(false); }
    }}>{busy ? "Выход…" : children ?? "Выйти"}</button>
    {error && <p className="logout-error" role="alert">{error}</p>}
  </>;
}
export function Topbar({
  children,
  menu,
  account,
  logout,
}: {
  children?: ReactNode;
  menu?: ReactNode;
  account: string;
  logout: () => void | Promise<void>;
}) {
  const profile = useRef<HTMLDetailsElement>(null);
  return (
    <header className="mast">
      <div className="frame mast-inner">
        <div className="mast-left">
          {menu}
          <span className="wordmark">{APP_NAME}</span>
        </div>
        {children}
        <div className="mast-right">
          <Appearance />
          <details
            className="profile"
            ref={profile}
            onKeyDown={(e) => {
              if (e.key === "Escape" && profile.current) profile.current.open = false;
            }}
            onBlur={(e) => {
              // Touch browsers can blur the summary without focusing the
              // tapped button. Outside pointerdown is handled by Desk.
              if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
            }}
          >
            <summary aria-label={`Профиль: ${account}`}>
              <b>
                {account
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((x) => x[0])
                  .join("")
                  .toUpperCase()}
              </b>
              <ChevronDown size={16} />
            </summary>
            <div>
              <strong>{account}</strong>
              <LogoutButton logout={logout}>
                <LogOut size={18} />
                Выйти
              </LogoutButton>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
export function Wait({ children, full = false }: { children: ReactNode; full?: boolean }) {
  return (
    <div className={full ? "wait whole" : "wait"} role="status">
      <span className="wordmark">{APP_NAME}</span>
      <i />
      {children}
    </div>
  );
}
export function ResetFilters({ active, reset }: { active: boolean; reset: () => void }) {
  return (
    <button
      type="button"
      className="pill reset-filters"
      aria-label="Сбросить фильтры"
      title="Сбросить фильтры"
      disabled={!active}
      onClick={reset}
    >
      <RotateCcw size={17} />
      <span>Сбросить фильтры</span>
    </button>
  );
}

export function Query({
  value,
  onChange,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  hint: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className="query">
      <Search size={22} />
      <input
        ref={field}
        type="text"
        onKeyDown={(e) => {
          if (e.key === "Escape" && value && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onChange("");
          }
        }}
        aria-label={hint}
        placeholder={hint}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          aria-label="Очистить поиск" title="Очистить поиск"
          onClick={() => {
            onChange("");
            field.current?.focus();
          }}
        >
          <X size={18} />
        </button>
      )}
    </div>
  );
}
export function Pager({
  total,
  size,
  page,
  setPage,
  busy,
}: {
  total: number;
  size: number;
  page: number;
  setPage: (p: number) => void;
  busy: boolean;
}) {
  const last = Math.max(1, Math.ceil(total / size));
  const numbers = Array.from(
    new Set([1, page - 1, page, page + 1, last].filter((i) => i > 0 && i <= last)),
  ).sort((a, b) => a - b);
  function go(p: number) {
    setPage(p);
    window.scrollTo(0, 0);
  }
  if (!total) return null;
  return (
    <div className="pager">
      <span>
        {(page - 1) * size + 1}–{Math.min(total, page * size)} из {total}
      </span>
      {last > 1 && (
        <nav aria-label="Страницы">
          <button aria-label="Назад" title="Назад" disabled={busy || page <= 1} onClick={() => go(page - 1)}>
            <ChevronLeft size={18} />
          </button>
          {numbers.map((n, i) => (
            <span key={n}>
              {i > 0 && n > numbers[i - 1] + 1 && "…"}
              <button aria-current={page === n ? "page" : undefined} disabled={busy} onClick={() => go(n)}>
                {n}
              </button>
            </span>
          ))}
          <button aria-label="Вперёд" title="Вперёд" disabled={busy || page >= last} onClick={() => go(page + 1)}>
            <ChevronRight size={18} />
          </button>
        </nav>
      )}
    </div>
  );
}
