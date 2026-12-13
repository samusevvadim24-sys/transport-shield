import "@fontsource-variable/manrope";
import "./desk.css";
import "./dialogs.css";
import { Desk } from "./Desk";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <Desk>{children}</Desk>;
}
