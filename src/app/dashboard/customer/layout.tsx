import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Кабинет заказчика',
};

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
