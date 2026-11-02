"use client";

import { useId } from "react";

export type AlbumArtProps = {
  seed?: number | string;
  size?: number;
  className?: string;
  title?: string;
};

export function artworkSeed(seed: number | string = 0) {
  if (typeof seed === "number") return Math.abs(Math.floor(seed));
  return Math.abs([...seed].reduce((value, character) => value * 31 + character.charCodeAt(0), 0));
}

/** Original, code-drawn cover artwork. It is intentionally independent of music-provider images. */
export function AlbumArtContent({ seed = 0 }: { seed?: number | string }) {
  const variant = artworkSeed(seed) % 10;
  if (variant === 0) return <>
    <rect width="100" height="100" fill="#182e39" />
    <rect x="15" y="15" width="70" height="70" fill="#28434a" />
    <circle cx="66" cy="33" r="12" fill="#e2cfa1" />
    <path d="M15 76 37 41 58 65 68 49 85 75V85H15Z" fill="#718c83" />
    <path d="m15 82 25-29 23 32H15Z" fill="#bdbea2" />
    <path d="M26 18v67m24-67v67m24-67v67M15 50h70" stroke="#182e39" strokeWidth="3" opacity=".8" />
    <path d="M20 92h42" stroke="#d8caa9" strokeWidth="1" />
  </>;
  if (variant === 1) return <>
    <rect width="100" height="100" fill="#ad5942" />
    <rect x="9" y="9" width="82" height="82" rx="40" fill="#e4b28b" />
    <path d="M52 85V32m0 37C31 70 25 57 24 47c18-1 28 7 28 22Zm0-15c0-17 12-25 25-25-1 16-10 24-25 25Z" fill="#465b42" />
    <path d="M52 44c-16 0-23-10-24-21 14-1 24 8 24 21Z" fill="#79856a" />
    <circle cx="53" cy="22" r="9" fill="#e8d5ad" />
    <path d="M38 89h29" stroke="#8d4937" strokeWidth="2" />
  </>;
  if (variant === 2) return <>
    <rect width="100" height="100" fill="#e9e3d4" />
    <circle cx="72" cy="28" r="13" fill="#c1a47d" />
    <path d="M0 66c20-28 29-25 48-13S79 62 100 44v56H0Z" fill="#9baa9e" />
    <path d="M0 78c30-22 40-10 62-8s27-3 38-13v43H0Z" fill="#6f8887" />
    <path d="M0 91c25-12 43-11 67-2s24-6 33-9v20H0Z" fill="#365558" />
    <path d="M12 15h30m-30 4h20" stroke="#607878" strokeWidth="1.1" />
  </>;
  if (variant === 3) return <>
    <rect width="100" height="100" fill="#324e45" />
    <path d="M18 80V37a32 32 0 0 1 64 0v43Z" fill="#c2c7a9" />
    <path d="M30 80V39a20 20 0 0 1 40 0v41Z" fill="#668777" />
    <path d="M43 80V39a7 7 0 0 1 14 0v41Z" fill="#ede4cc" />
    <circle cx="50" cy="80" r="9" fill="#c1835d" />
    <path d="M11 91h78" stroke="#b1b99d" strokeWidth=".8" />
  </>;
  if (variant === 4) return <>
    <rect width="100" height="100" fill="#dbc1b4" />
    <path d="M53 98V48m0 27C28 72 25 59 24 50c17 0 29 9 29 25Zm0 10c0-18 10-25 27-25-3 16-11 25-27 25Z" fill="#717d62" />
    <g fill="#9d5f63"><ellipse cx="50" cy="24" rx="12" ry="18" /><ellipse cx="50" cy="24" rx="12" ry="18" transform="rotate(60 50 38)" /><ellipse cx="50" cy="24" rx="12" ry="18" transform="rotate(120 50 38)" /><ellipse cx="50" cy="24" rx="12" ry="18" transform="rotate(180 50 38)" /><ellipse cx="50" cy="24" rx="12" ry="18" transform="rotate(240 50 38)" /><ellipse cx="50" cy="24" rx="12" ry="18" transform="rotate(300 50 38)" /></g>
    <circle cx="50" cy="38" r="11" fill="#e6c68c" />
  </>;
  if (variant === 5) return <>
    <rect width="100" height="100" fill="#e8c98b" />
    <circle cx="50" cy="50" r="32" fill="#c76b3f" />
    <circle cx="50" cy="50" r="21" fill="#eadcaa" />
    <circle cx="50" cy="50" r="10" fill="#9a4936" />
    <path d="M0 71h100v29H0Z" fill="#e8c98b" />
    <path d="M0 78h100M0 84h100M0 90h100" stroke="#c76b3f" strokeWidth="3" />
    <path d="M18 12h64" stroke="#915b3c" strokeWidth="1.5" />
  </>;
  if (variant === 6) return <>
    <rect width="100" height="100" fill="#53646b" />
    <circle cx="72" cy="23" r="11" fill="#d9d0b3" />
    <path d="m0 80 34-59 38 59Z" fill="#b6b8ab" />
    <path d="m34 21 38 59H34Z" fill="#7e9797" />
    <path d="m42 90 30-48 28 48Z" fill="#d1c8b1" />
    <path d="M0 80c36-7 61 7 100-5v25H0Z" fill="#293f45" />
    <path d="M10 92h42" stroke="#b6b8ab" strokeWidth=".8" />
  </>;
  if (variant === 7) return <>
    <rect width="100" height="100" fill="#252a41" />
    <path d="m20 25 23 17 28-24 8 47-36-23-14 38" fill="none" stroke="#a6a1b3" strokeWidth=".7" />
    <g fill="#e0d7bc"><circle cx="20" cy="25" r="3" /><circle cx="43" cy="42" r="4" /><circle cx="71" cy="18" r="2.5" /><circle cx="79" cy="65" r="3" /><circle cx="29" cy="80" r="2" /><circle cx="52" cy="78" r="1" /><circle cx="15" cy="60" r="1" /><circle cx="86" cy="32" r="1" /><circle cx="47" cy="13" r="1" /></g>
    <circle cx="68" cy="79" r="11" fill="#a9a5b1" />
    <circle cx="72" cy="74" r="11" fill="#252a41" />
  </>;
  if (variant === 8) return <>
    <rect width="100" height="100" fill="#e8deca" />
    <rect x="17" y="14" width="66" height="72" fill="#8a9ca3" />
    <path d="M17 54c14-18 28-20 37-5s21 12 29-2v39H17Z" fill="#dfc6a3" />
    <path d="M17 69c17-7 33 2 45 7s16 1 21-3v13H17Z" fill="#a36e51" />
    <path d="M48 19v61M23 48h54" stroke="#f2e7cf" strokeWidth="4" />
    <circle cx="67" cy="33" r="7" fill="#eddfb5" />
  </>;
  return <>
    <rect width="100" height="100" fill="#834b3e" />
    <path d="M17 17h66v66H17Z" fill="#c79771" />
    <path d="m17 17 66 66H17Zm66 0L17 83h66Z" fill="#e1c69d" />
    <circle cx="50" cy="50" r="20" fill="#596750" />
    <circle cx="50" cy="50" r="9" fill="#d8b88b" />
    <path d="M17 91h66" stroke="#d8b88b" strokeWidth="1" />
  </>;
}

export function AlbumArt({ seed = 0, size = 80, className, title = "오리지널 음악 포스터" }: AlbumArtProps) {
  const id = useId().replace(/:/g, "");
  return <svg viewBox="0 0 100 100" width={size} height={size} className={className} role="img" aria-labelledby={`${id}-title`} style={{ display: "block", flexShrink: 0 }}>
    <title id={`${id}-title`}>{title}</title>
    <AlbumArtContent seed={seed} />
  </svg>;
}
