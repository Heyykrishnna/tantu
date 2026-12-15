import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import MotionBoundary from "../components/ui/motion-boundary";

const inter = localFont({
  src: "./fonts/Inter-Variable.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});
const poppins = localFont({
  src: [
    { path: "./fonts/Poppins-Medium.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Poppins-SemiBold.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-poppins",
  display: "swap",
});

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f9fa" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0c0e" },
  ],
};

export const metadata: Metadata = {
  title: "tantu — Your work, considered",
  description: "A private, connected place for your tasks and pages.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="dark"
      className={`${inter.variable} ${poppins.variable} scheme-light dark:scheme-dark`}
    >
      <body className="min-h-dvh bg-[#f8f9fa] font-[family-name:var(--font-inter)] text-[13px] leading-relaxed text-zinc-900 antialiased selection:bg-zinc-500/20 dark:bg-[#0c0c0e] dark:text-zinc-100">
        <MotionBoundary>{children}</MotionBoundary>
      </body>
    </html>
  );
}
