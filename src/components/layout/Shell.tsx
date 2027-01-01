"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Icon, Knight } from "@/components/ui/Icon";
import { routes } from "@/lib/routes";

const mobile = ["home", "train", "play", "more"] as const;
const desktop = ["home", "train", "stats", "play", "analysis", "tournaments", "lessons", "settings"] as const;

export function Shell({ children, immersive = false }: { children: ReactNode; immersive?: boolean }) {
  const pathname = usePathname();
  if (immersive) return <main>{children}</main>;

  function links(items: readonly (keyof typeof routes)[]) {
    return items.map(key => {
      const { href, label } = routes[key];
      const nestedTrain = pathname.startsWith("/train/");
      const parent = (key === "train" && nestedTrain) ||
        (key === "more" && !nestedTrain && !mobile.some(id => routes[id].href === pathname));
      return (
        <Link key={key} href={href} prefetch={key === "stats" ? false : null}
          aria-current={pathname === href ? "page" : parent ? "location" : undefined}>
          <Icon name={key} />{label}
        </Link>
      );
    });
  }

  return (
    <>
      <a className="skip" href="#content">Skip to content</a>
      <header>
        <Link className="brand" href="/"><Knight />MyChessMate</Link>
        <Link href="/settings" className="gear" aria-label="Settings"
          aria-current={pathname === "/settings" ? "page" : undefined}><Icon name="settings" /></Link>
        <nav aria-label="Main">{links(desktop)}</nav>
      </header>
      <main id="content" data-practice={["/train/coordinates", "/train/notation"].includes(pathname) || undefined} tabIndex={-1}>{children}</main>
      <nav className="bottom" aria-label="Main">{links(mobile)}</nav>
    </>
  );
}
