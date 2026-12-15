"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "../public.module.css";
import inspection from "./inspection.module.css";

export default function LoginButton() {
  const slot = useRef<HTMLDivElement>(null);
  const [docked, setDocked] = useState(false);

  useEffect(() => {
    const threshold = 0.98;
    const observer = new IntersectionObserver(([entry]) => {
      setDocked(entry.intersectionRatio < threshold);
    }, { root: document, threshold });
    observer.observe(slot.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={slot} className={inspection.loginSlot} data-docked={docked}>
      <Link href="/login" className={styles.submit}>Перейти ко входу</Link>
    </div>
  );
}
