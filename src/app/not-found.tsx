import Link from "next/link";
import "@fontsource-variable/manrope";
import { APP_NAME, pageTitle } from "@/lib/brand";

export const metadata = { title: { absolute: pageTitle("Страница не найдена") } };

export default function NotFound() {
  return (
    <main className="grid min-h-svh place-content-center gap-5 px-6 text-center font-sans">
      <p className="font-extrabold tracking-[.22em]">{APP_NAME} · 404</p>
      <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">Страница не найдена</h1>
      <Link className="mt-3 justify-self-center rounded-full bg-foreground px-8 py-4 text-background" href="/login">
        Перейти ко входу
      </Link>
    </main>
  );
}
