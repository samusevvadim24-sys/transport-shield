import { APP_NAME } from "@/lib/brand";
import Image from "next/image";
import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import styles from "./public.module.css";

const cars = { mers: "Mercedes-Benz", tesla: "Tesla Model 3", audi: "Audi" };
type Model = keyof typeof cars;
type Side = "left" | "right";

function Headlight({ car, side, on, toggle }: {
  car: Model; side: Side; on: boolean; toggle: () => void;
}) {
  const label = side === "left" ? "левую фару" : "правую фару";
  return (
    <>
      <button
        type="button"
        className={`${styles.light} ${styles[side]}`}
        onClick={toggle}
        aria-label={`${on ? "Выключить" : "Включить"} ${label}`} title={`${on ? "Выключить" : "Включить"} ${label}`}
        aria-pressed={on}
      />
      <span
        aria-hidden="true"
        className={styles.beam}
        style={{ backgroundImage: `url(/images/headlights/${car}.webp)` }}
      />
    </>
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
      <Image src={`/images/${car}.webp`} alt={`Такси ${cars[car]} ${APP_NAME}`}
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
        aria-label={hazards ? "Выключить аварийную сигнализацию" : "Включить аварийную сигнализацию"} title={hazards ? "Выключить аварийную сигнализацию" : "Включить аварийную сигнализацию"}
        aria-pressed={hazards}
      />
      <button
        type="button"
        className={styles.sign}
        onClick={() => setCheckersLit((value) => !value)}
        aria-label={checkersLit ? "Выключить подсветку шашечек" : "Включить подсветку шашечек"} title={checkersLit ? "Выключить подсветку шашечек" : "Включить подсветку шашечек"}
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
