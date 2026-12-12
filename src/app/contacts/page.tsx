import PublicHeader from "../login/PublicHeader";
import styles from "../login/login.module.css";

export default function Page() {
  return (
    <div className={styles.page}>
      <PublicHeader current="/contacts" />
    </div>
  );
}
