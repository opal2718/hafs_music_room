import type { Metadata } from "next";
import "./globals.css";
import { AppProvider } from "@/components/app-provider";
import { MobileShell } from "@/components/mobile-ui";

export const metadata: Metadata = {
  title: "MY ROOM — 취향이 머무는 나만의 방",
  description: "나의 음악으로 꾸미는 작은 공간. 좋아하는 음악을 모으고 친구의 취향을 만나보세요.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className="antialiased"><AppProvider><MobileShell>{children}</MobileShell></AppProvider></body>
    </html>
  );
}
