import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { Shell } from "@/components/layout/Shell";
import { appearanceBootstrap } from "@/lib/storage";
import { defaults, themeStyles } from "@/lib/themes";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "MyChessMate", template: "%s · MyChessMate" },
  description: "Your personal chess practice space.",
};
export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme={defaults.theme} data-mode={defaults.mode}
      data-board={defaults.board} suppressHydrationWarning>
      <head>
        <style dangerouslySetInnerHTML={{ __html: themeStyles }} />
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} />
      </head>
      <body>
        <ThemeProvider><Shell>{children}</Shell></ThemeProvider>
      </body>
    </html>
  );
}
