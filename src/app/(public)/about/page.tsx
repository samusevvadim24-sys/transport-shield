import { APP_NAME } from "@/lib/brand";
import LoginButton from "./LoginButton";
import styles from "../public.module.css";

export const metadata = { title: "О нас" };

export default function AboutPage() {
  return (
    <article className={styles.info}>
      <h1>О нас</h1>
      <p>
        {APP_NAME} — система предрейсовых осмотров водителей и автомобилей такси.
        Она помогает фиксировать результаты медицинских и технических осмотров
        и отслеживать сроки действия документов.
      </p>
      <hr />
      <LoginButton />
    </article>
  );
}
