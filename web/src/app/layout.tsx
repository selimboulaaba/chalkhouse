import type { Metadata, Viewport } from "next";
import { Dela_Gothic_One, Onest } from "next/font/google";
import { Providers } from "./_components/Providers";
import { INSTALL_SCRIPT } from "@/lib/installScript";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Wide and heavy, one weight only: headings, names and scores.
const display = Dela_Gothic_One({
  variable: "--font-dela",
  weight: "400",
  subsets: ["latin"],
  display: "swap",
});

const ui = Onest({
  variable: "--font-onest",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Chalkhouse",
    template: "%s | Chalkhouse",
  },
  description: "Play 8-ball, 9-ball and snooker with your friends in a pool hall in your browser.",
  applicationName: "Chalkhouse",
  // On an iPhone or iPad home screen: its own window, without Safari around it.
  appleWebApp: { capable: true, title: "Chalkhouse", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Edge to edge on phones with a notch. The styles keep clear of it with env(safe-area-inset-*).
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f1f2" },
    { media: "(prefers-color-scheme: dark)", color: "#111113" },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${display.variable} ${ui.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
