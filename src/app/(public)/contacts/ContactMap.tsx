"use client";

import Image from "next/image";
import { MapPin } from "lucide-react";
import { useRef, useState } from "react";
import styles from "../public.module.css";

const clamp = (value: number) => Math.max(-1, Math.min(1, value));

export default function ContactMap({ address }: { address: string }) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef({ x: 0, y: 0 });

  return (
    <div className={styles.map} onTouchStart={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
      <div className={styles.mapWindow} role="region" tabIndex={0}
        aria-label={`Карта, ${address}. Перемещайте перетаскиванием или стрелками клавиатуры.`}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerMove={event => {
          const view = event.currentTarget;
          if (!view.hasPointerCapture(event.pointerId)) return;
          const dx = event.clientX - drag.current.x;
          const dy = event.clientY - drag.current.y;
          drag.current = { x: event.clientX, y: event.clientY };
          const { width, height } = view.getBoundingClientRect();
          setOffset(({ x, y }) => ({ x: clamp(x + dx / (width * .15)), y: clamp(y + dy / (height * .15)) }));
        }}
        onKeyDown={event => {
          const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
          const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
          if (!dx && !dy) return;
          event.preventDefault();
          setOffset(({ x, y }) => ({ x: clamp(x + dx / 2), y: clamp(y + dy / 2) }));
        }}>
        <div className={styles.mapPlan} style={{ left: `${(offset.x - 1) * 15}%`, top: `${(offset.y - 1) * 15}%` }}>
          <Image src="/images/montazhnikov.webp" width={1260} height={540} alt="" unoptimized draggable={false} />
          <MapPin aria-hidden="true" className={styles.pin} size={32} fill="currentColor" />
        </div>
      </div>
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
    </div>
  );
}
