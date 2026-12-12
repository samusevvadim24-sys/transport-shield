import Link from "next/link";
import styles from "../public.module.css";

export const metadata = { title: "АТЭУХ | О нас" };

export default function AboutPage() {
  return (
    <article className={styles.info}>
      <h1>О нас</h1>
      <p>
        АТЭУХ — Автоматизированная система подтверждения прохождения предрейсового
        осмотра водителями такси. Мы обеспечиваем своевременное и качественное
        прохождение предрейсового осмотра водителей и автомобилей такси.
      </p>
      <hr />
      <Link href="/login" className={styles.submit}>Перейти ко входу</Link>
    </article>
  );
}
