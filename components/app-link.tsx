"use client";

import { useMemo, type AnchorHTMLAttributes } from "react";

// These are separate document routes. Native links keep navigation independent
// of the framework's production-only RSC prefetch/navigation export issue.
export default function AppLink({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <a href={href} {...props} />;
}

function localUrl(href: string): string {
  const url = new URL(href, window.location.origin);
  if (!href.startsWith("/") || href.startsWith("//") || url.origin !== window.location.origin) {
    throw new Error("지원하지 않는 이동 경로예요.");
  }
  return url.href;
}

export function useAppNavigation() {
  return useMemo(() => ({
    push: (href: string) => window.location.assign(localUrl(href)),
    replace: (href: string) => window.location.replace(localUrl(href)),
  }), []);
}
