import type { Metadata, Viewport } from "next";
import { Kalam } from "next/font/google";
import "@copilotkit/react-core/v2/styles.css";
import "./globals.css";
import "./styles/controls.css";
import "./styles/shell.css";
import "./styles/cv.css";
import "./styles/interview.css";
import "./styles/prepare.css";
import "./styles/projects.css";
import "./styles/brief.css";

export const metadata: Metadata = {
  title: "JIA · Job Intelligence Assistant",
  description: "From one brief to interview-ready applications. Fictional demo data only.",
  icons: { icon: "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 64 64%22%3E%3Ccircle cx=%2232%22 cy=%2232%22 r=%2228%22 fill=%22%235848e0%22/%3E%3Cellipse cx=%2224.5%22 cy=%2230%22 rx=%223.6%22 ry=%225%22 fill=%22white%22/%3E%3Cellipse cx=%2239.5%22 cy=%2230%22 rx=%223.6%22 ry=%225%22 fill=%22white%22/%3E%3Cpath d=%22M26 41q6 4.5 12 0%22 stroke=%22white%22 stroke-width=%223%22 fill=%22none%22 stroke-linecap=%22round%22/%3E%3C/svg%3E" },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1,
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f2f2f7" }, { media: "(prefers-color-scheme: dark)", color: "#0d0d12" }],
};

// the whiteboard's handwritten notes only (the classroom); everything else keeps the system font
const hand = Kalam({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-hand", display: "swap" });

const THEME_BOOT = `try{var t=localStorage.getItem("jia-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="light"}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={hand.variable} suppressHydrationWarning>
      <head>
        {/* Set the theme before first paint: the saved choice, else the system setting. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
