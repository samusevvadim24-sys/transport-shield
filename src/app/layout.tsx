import type { Metadata } from "next";
import { APP_NAME, pageTitle } from "@/lib/brand";
import AuthSync from "@/components/auth/AuthSync";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: APP_NAME,
  title: { default: APP_NAME, template: pageTitle("%s") },
  description: `${APP_NAME} — система предрейсовых осмотров водителей и автомобилей такси.`,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ru"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">
        <AuthSync />
        {children}
      </body>
    </html>
  );
}
