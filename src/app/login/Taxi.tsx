import Image from "next/image";
import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import styles from "./login.module.css";

type Side = "left" | "right";

function Headlight({ side, on, toggle }: { side: Side; on: boolean; toggle: () => void }) {
  const label = side === "left" ? "левую фару" : "правую фару";
  return (
    <button
      type="button"
      className={`${styles.light} ${styles[side]}`}
      onClick={toggle}
      aria-label={`${on ? "Выключить" : "Включить"} ${label}`}
      aria-pressed={on}
    >
      <svg viewBox="0 0 120 80" aria-hidden="true" fill="none" strokeLinecap="round">
        <path d="M16 14 Q33 23 44 31 L56 53 M14 21 Q15 39 26 43 L42 49 M57 23 Q87 29 96 43 L108 66" stroke="#e5f7ff" strokeWidth="3" />
        <circle cx="78" cy="49" r="11" fill="white" />
      </svg>
    </button>
  );
}

export default function Taxi({ dark, onTheme }: { dark: boolean; onTheme: (dark: boolean) => void }) {
  const [lights, setLights] = useState({ left: false, right: false });
  const [hazards, setHazards] = useState(false);
  const [checkersLit, setCheckersLit] = useState(false);

  function changeTheme(night: boolean) {
    onTheme(night);
    setLights({ left: night, right: night });
  }

  return (
    <section className={styles.scene} aria-label="Интерактивное такси">
      <div className={styles.car} data-hazards={hazards}>
        <Image src="/images/login-taxi.webp" alt="Белое такси Mercedes-Benz АТЭУХ" width={640} height={480} unoptimized preload />
        {(["left", "right"] as const).map((side) => (
          <Headlight
            key={side}
            side={side}
            on={lights[side]}
            toggle={() => setLights((prev) => ({ ...prev, [side]: !prev[side] }))}
          />
        ))}
        <button
          type="button"
          className={styles.hazards}
          onClick={() => setHazards((value) => !value)}
          aria-label={hazards ? "Выключить аварийную сигнализацию" : "Включить аварийную сигнализацию"}
          aria-pressed={hazards}
        />
        <button
          type="button"
          className={styles.sign}
          onClick={() => setCheckersLit((value) => !value)}
          aria-label={checkersLit ? "Выключить подсветку шашечек" : "Включить подсветку шашечек"}
          aria-pressed={checkersLit}
        />
      </div>
      <div className={styles.themes} role="group" aria-label="Тема оформления">
        <button type="button" aria-pressed={!dark} onClick={() => changeTheme(false)}>
          <Sun size={16} aria-hidden="true" /> Светлая
        </button>
        <button type="button" aria-pressed={dark} onClick={() => changeTheme(true)}>
          <Moon size={16} aria-hidden="true" /> Тёмная
        </button>
      </div>
    </section>
  );
}
