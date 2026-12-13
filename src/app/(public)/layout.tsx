"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import "@fontsource-variable/manrope";
import Taxi from "./Taxi";
import styles from "./public.module.css";

const pages = [
  { href: "/login", label: "Главная", car: "mers" },
  { href: "/about", label: "О нас", car: "bmw" },
  { href: "/contacts", label: "Контакты", car: "audi" },
] as const;

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const index = Math.max(
    0,
    pages.findIndex(({ href }) => href === pathname),
  );
  const [dark, setDark] = useState(false);
  const previous = useRef(index);
  const panel = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const wheel = useRef({ time: 0, distance: 0, moved: false });

  useLayoutEffect(() => {
    const direction = Math.sign(index - previous.current);
    previous.current = index;
    if (!direction || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    panel.current?.animate(
      [
        { transform: `translateX(${direction * 35}%)`, opacity: 0 },
        { transform: "translateX(0)", opacity: 1 },
      ],
      { duration: 390, easing: "cubic-bezier(.22,.7,.25,1)" },
    );
  }, [index]);

  function step(direction: number) {
    const next = pages[index + direction];
    if (next) router.push(next.href);
  }

  return (
    <div
      className={styles.page}
      data-info={index !== 0}
      data-dark={dark}
      onTouchStart={(event) => {
        const first = event.touches[0];
        touch.current =
          event.touches.length === 1 && !(event.target instanceof HTMLInputElement)
            ? { x: first.clientX, y: first.clientY }
            : null;
      }}
      onTouchCancel={() => {
        touch.current = null;
      }}
      onTouchEnd={(event) => {
        const start = touch.current;
        touch.current = null;
        if (!start || event.touches.length) return;
        const end = event.changedTouches[0];
        const dx = start.x - end.clientX;
        if (Math.abs(dx) > Math.max(48, Math.abs(start.y - end.clientY) * 1.6)) step(Math.sign(dx));
      }}
      onWheel={(event) => {
        if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
        // Treat trackpad inertia as part of the original gesture.
        const gesture = wheel.current;
        if (event.timeStamp - gesture.time > 180) {
          gesture.distance = 0;
          gesture.moved = false;
        }
        gesture.time = event.timeStamp;
        gesture.distance += event.deltaX;
        if (!gesture.moved && Math.abs(gesture.distance) >= 55) {
          gesture.moved = true;
          step(Math.sign(gesture.distance));
        }
      }}
    >
      <header className={styles.header}>
        <Link className={styles.brand} href="/login">
          АТЭУХ
        </Link>
        <nav aria-label="Главная навигация">
          {pages.map(({ href, label }, i) => (
            <Link key={href} href={href} aria-current={i === index ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
      </header>
      <main className={styles.content} aria-label={pages[index].label}>
        <div ref={panel} className={styles.panel}>
          {children}
        </div>
        {index === 0 ? (
          <Taxi models={[pages[0].car]} index={index} dark={dark} onTheme={setDark} />
        ) : (
          <div className={styles.themes} role="group" aria-label="Тема оформления">
            <button aria-pressed={!dark} onClick={() => setDark(false)}>
              Светлая
            </button>
            <button aria-pressed={dark} onClick={() => setDark(true)}>
              Тёмная
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
