import type { Metadata } from "next";
import AuthSync from "@/components/auth/AuthSync";
import "./globals.css";

export const metadata: Metadata = {
  title: "Транспортный щит",
  description: "Цифровая система предрейсового контроля",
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
