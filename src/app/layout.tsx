import type { Metadata } from "next";
import { Sora, Manrope, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const sora = Sora({
  variable: "--font-sora",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  display: "swap",
});

const manrope = Manrope({
  variable: "--font-manrope",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  display: "swap",
});

const mono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Gesto — Plan with purpose. Move with intent.",
  description:
    "A premium, multi-user personal productivity planner. Calendar, tasks, habits, goals, notes, mind maps and analytics — no AI, just intent.",
  openGraph: {
    siteName: "Gesto",
    title: "Gesto — Plan with purpose. Move with intent.",
    description: "A premium, multi-user personal productivity planner.",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${sora.variable} ${manrope.variable} ${mono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Apply the stored theme before React hydrates so there is no flash. */}
        <script
          id="gesto-theme-init"
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var c=document.cookie.match(/(?:^|; )gesto_theme=([^;]+)/);var v=c?decodeURIComponent(c[1]):"system";if(v==="system")v=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.classList.toggle("dark",v==="dark");document.documentElement.classList.toggle("light",v!=="dark");document.documentElement.style.colorScheme=v==="dark"?"dark":"light";}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-obsidian text-text selection:bg-emerald/30">
        {children}
      </body>
    </html>
  );
}
