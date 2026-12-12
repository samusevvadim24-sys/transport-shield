import Image from "next/image";
import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import styles from "./public.module.css";

const cars = {
  mers: {
    name: "Mercedes-Benz",
    strip: "M16 14 Q33 23 44 31 L56 53 M14 21 Q15 39 26 43 L42 49 M57 23 Q87 29 96 43 L108 66",
    bulbs: [78],
  },
  bmw: {
    name: "BMW",
    strip: "M15 22 Q9 35 19 48 L39 51 Q47 50 51 35 Q53 53 61 54 L79 55 L92 45 H109 M11 15 L107 30",
    bulbs: [29, 67],
  },
  audi: {
    name: "Audi",
    strip: "M12 24 L15 43 L89 51 L105 37 M26 51 L35 52 M53 54 L62 55 M79 56 L88 57",
    bulbs: [31, 70],
  },
};
type Model = keyof typeof cars;
type Side = "left" | "right";

function Headlight({ car, side, on, toggle }: {
  car: Model; side: Side; on: boolean; toggle: () => void;
}) {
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
        <path d={cars[car].strip} stroke="#e5f7ff" strokeWidth="3" />
        {cars[car].bulbs.map((x) => (
          <circle key={x} cx={x} cy={car === "mers" ? 49 : 32 + x / 10} r={car === "mers" ? 11 : 6} fill="white" />
        ))}
      </svg>
    </button>
  );
}

type Lights = Record<Side, boolean>;

function Vehicle({ car, lights, toggle, active, offset }: {
  car: Model; lights: Lights; toggle: (side: Side) => void; active: boolean; offset: number;
}) {
  const [hazards, setHazards] = useState(false);
  const [checkersLit, setCheckersLit] = useState(false);

  return (
    <div
      className={styles.car}
      data-car={car}
      data-hazards={active && hazards}
      inert={!active}
      aria-hidden={!active}
      style={{ transform: `translateX(${Math.sign(offset) * 86}%)` }}
    >
      <Image src={`/images/${car}.webp`} alt={`Такси ${cars[car].name} АТЭУХ`}
        width={800} height={600} unoptimized loading="eager" draggable={false}
        fetchPriority={active ? "high" : "low"} />
      {(["left", "right"] as const).map((side) => (
        <Headlight
          key={side}
          car={car}
          side={side}
          on={lights[side]}
          toggle={() => toggle(side)}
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
  );
}

export default function Taxi({ models, index, dark, onTheme }: {
  models: Model[]; index: number; dark: boolean; onTheme: (dark: boolean) => void;
}) {
  const [overrides, setOverrides] = useState<Partial<Record<Model, Lights>>>({});
  const defaults = { left: dark, right: dark };

  function toggle(car: Model, side: Side) {
    setOverrides((prev) => {
      const lights = prev[car] ?? defaults;
      return { ...prev, [car]: { ...lights, [side]: !lights[side] } };
    });
  }

  function changeTheme(night: boolean) {
    onTheme(night);
    setOverrides({});
  }
  return (
    <section className={styles.scene} aria-label="Интерактивное такси">
      <div className={styles.stage}>
        {models.map((car, i) => (
          <Vehicle key={car} car={car} active={i === index} offset={i - index}
            lights={overrides[car] ?? defaults} toggle={(side) => toggle(car, side)} />
        ))}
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
