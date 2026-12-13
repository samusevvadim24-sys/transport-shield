import Image from "next/image";
import { ArrowUpRight, MapPin } from "lucide-react";
import styles from "../public.module.css";

export const metadata = { title: "Контакты" };

const address = "г. Минск, ул. Монтажников, 2";
const mapUrl = "https://www.openstreetmap.org/way/685090844#map=17/53.873836/27.416212";

export default function ContactsPage() {
  return (
    <article className={styles.info}>
      <h1>Контакты</h1>
      <address>
        <a href="tel:+375445024900">+375 44 502 49 00</a>
        <a href={mapUrl} target="_blank" rel="noreferrer" aria-label={`${address} — открыть на карте в новой вкладке`}>{address}</a>
      </address>
      <div className={styles.map}>
        <a href={mapUrl} target="_blank" rel="noreferrer" aria-label={`Открыть карту: ${address}`}>
          {/* Local plan drawn from OpenStreetMap ways, pin on building 685090844. */}
          <Image src="/images/montazhnikov.webp" width={1260} height={540} alt="" unoptimized />
          <MapPin aria-hidden="true" className={styles.pin} size={34} fill="currentColor" />
          <ArrowUpRight aria-hidden="true" className={styles.expand} size={30} />
        </a>
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap contributors
        </a>
      </div>
    </article>
  );
}
