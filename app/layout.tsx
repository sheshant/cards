import type { Metadata, Viewport } from "next";
import { Hind, Yatra_One } from "next/font/google";
import "./taash.css";

const display = Yatra_One({ variable: "--font-display", subsets: ["latin"], weight: "400" });
const body = Hind({ variable: "--font-body", subsets: ["latin"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: "Taash: card games with friends",
  description: "Play Callbreak online with your friends. Sign in with Google, share a 6-digit code, and play.",
};

export const viewport: Viewport = {
  themeColor: "#3a0c16",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="maroon" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}
