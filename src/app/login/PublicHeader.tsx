import Link from "next/link";
import "@fontsource-variable/manrope";
import styles from "./login.module.css";

const links = {
  "/login": "Главная",
  "/about": "О нас",
  "/contacts": "Контакты",
};

export default function PublicHeader({ current }: { current: keyof typeof links }) {
  return (
    <header className={styles.header}>
      <Link className={styles.brand} href="/login">АТЭУХ</Link>
      <nav aria-label="Главная навигация">
        {Object.entries(links).map(([href, label]) => (
          <Link key={href} href={href} aria-current={current === href ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
