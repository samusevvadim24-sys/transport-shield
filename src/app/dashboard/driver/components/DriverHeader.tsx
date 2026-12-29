import { Menu } from "lucide-react";
import { Topbar } from "../../Desk";
export default function DriverHeader({
  onMenuOpen,
  onLogout,
  name,
}: {
  onMenuOpen: () => void;
  onLogout: () => void | Promise<void>;
  name: string;
}) {
  return (
    <Topbar
      logout={onLogout}
      account={name || "Водитель"}
      menu={
        <button aria-label="Открыть меню" title="Открыть меню" className="md:hidden" onClick={onMenuOpen}>
          <Menu />
        </button>
      }
    >
      <span className="role-title">Кабинет водителя</span>
    </Topbar>
  );
}
