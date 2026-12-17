import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sidekick | Verified research workspace",
  description: "An approval-first autonomous research agent."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
