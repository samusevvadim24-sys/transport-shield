import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import ContactMap from "./ContactMap";
import styles from "../public.module.css";

export const metadata = { title: "Контакты" };

const address = "г. Минск, ул. Монтажников, 2";
const lat = 53.873836;
const lon = 27.416212;
const mapUrl = `https://www.openstreetmap.org/way/685090844#map=17/${lat}/${lon}`;

export default function ContactsPage() {
  return (
    <article className={styles.info}>
      <h1>Контакты</h1>
      <address>
        <a href="tel:+375445024900">+375 44 502 49 00</a>
        <a href={mapUrl} target="_blank" rel="noreferrer" aria-label={`${address} — открыть на карте в новой вкладке`}>{address}</a>
      </address>
      <ContactMap address={address} />
      <div className={styles.mapLinks}>
        <a href={`https://www.google.com/maps/search/?api=1&query=${lat}%2C${lon}`} target="_blank" rel="noreferrer" aria-label="Открыть в Google Картах">
          Google Карты <ArrowUpRight size={16} aria-hidden="true" />
        </a>
        <a href={`https://yandex.by/maps/?ll=${lon}%2C${lat}&z=17&pt=${lon}%2C${lat},pm2rdm`} target="_blank" rel="noreferrer" aria-label="Открыть в Яндекс Картах">
          Яндекс Карты <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </div>
      <hr />
      <Link href="/login" className={styles.submit}>Перейти ко входу</Link>
    </article>
  );
}
