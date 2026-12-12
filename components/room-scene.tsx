"use client";

import { useId, useState } from "react";
import type { Track } from "@/lib/types";

export type RoomConfig = {
  wall?: string;
  floor?: string;
  rug?: string;
  chair?: string;
  poster?: string;
  head?: string;
  accessory?: string;
  slotTracks?: (string | null)[];
};

export type RoomSceneProps = {
  room?: RoomConfig;
  tracks?: Track[];
  compact?: boolean;
  onSlotClick?: (slot: number) => void;
  className?: string;
};

const colors: Record<string, string> = {
  cream: "#eee5d6", ivory: "#f5ecdc", sage: "#c7d1be", blush: "#e6c7be", sand: "#dfcba9",
  white: "#faf6ed", oak: "#ba8d64", walnut: "#806044", pine: "#d1ad7e", terracotta: "#bb795c",
  moss: "#8d9978", olive: "#7d8c6a", oatmeal: "#d5c7ad", lavender: "#b1a4c2", brown: "#7d5840",
  peach: "#e2b29b", blue: "#9eb7c2", pink: "#dba5b3", black: "#3b3833", mint: "#b8cebf",
  clay: "#d5ae91", ash: "#d3c2a5", charcoal: "#696356",
};

function color(value: string | undefined, fallback: string) {
  return value && /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : colors[value ?? ""] ?? fallback;
}

function shade(hex: string, amount: number) {
  let plain = hex.replace("#", "");
  if (plain.length === 3) plain = plain.split("").map((item) => item + item).join("");
  if (plain.length !== 6) return hex;
  return `#${[0, 2, 4].map((index) => Math.max(0, Math.min(255, parseInt(plain.slice(index, index + 2), 16) + amount)).toString(16).padStart(2, "0")).join("")}`;
}

function Poster({ slot, track, frame, onClick, small = false }: { slot: number; track?: Track; frame: string; onClick?: (slot: number) => void; small?: boolean }) {
  const width = small ? 76 : 86;
  const [failedArtwork, setFailedArtwork] = useState<string | null>(null);
  const artwork = track?.artwork && track.artwork !== failedArtwork ? track.artwork : undefined;
  const title = `${slot + 1}번 액자${track ? `: ${track.title} · ${track.artist}${artwork ? "" : " · 앨범 커버 없음"}` : ": 비어 있음"}`;
  return <g className={onClick ? "room-poster interactive-poster" : "room-poster"} role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined} aria-label={title} style={{ cursor: onClick ? "pointer" : undefined }} onClick={() => onClick?.(slot)} onKeyDown={(event) => { if (onClick && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onClick(slot); } }}>
    <title>{title}</title>
    <rect x="2" y="3" width={width} height={width + 8} rx="1" fill="#6b4932" opacity=".13" />
    <rect width={width} height={width + 8} rx="1" fill={frame} stroke={shade(frame, -30)} strokeWidth="1.5" />
    <rect x="4" y="4" width={width - 8} height={width} fill="#f4ebd9" />
    {artwork && <image href={artwork} x="8" y="8" width={width - 16} height={width - 16} preserveAspectRatio="xMidYMid meet" aria-hidden="true" onError={() => setFailedArtwork(artwork)} />}
  </g>;
}

export function LoungeChair({ fill }: { fill: string }) {
  const chair = fill;
  return <g strokeLinecap="round" strokeLinejoin="round">
    {/* Short feet sit under the upholstered base. */}
    <path d="m523 442-3 20m56 0v17m47-48 3 18" fill="none" stroke="#634b38" strokeWidth="5" />
    {/* Backrest: a single soft silhouette with a shallow inset cushion. */}
    <path d="M553 373q0-9 10-13l7-3q7-3 14 1l48 24q9 5 9 16v41q0 8-8 12l-9 4-66-33Z" fill={shade(chair, -13)} stroke={shade(chair, -32)} strokeWidth="1.8" />
    <path d="M554 375q0-9 9-5l53 27q9 5 9 15v34l-63-31q-8-4-8-13Z" fill={shade(chair, 17)} stroke={shade(chair, -20)} strokeWidth="1.6" />
    <path d="m567 381 43 22q5 3 5 9v17" fill="none" stroke={shade(chair, 37)} strokeWidth="2" opacity=".55" />
    {/* Rounded front apron, shaded right side, and seat cushion. */}
    <path d="M510 411q0-7 8-10l48-24 65 32v26q0 8-8 12l-42 22q-8 4-16 0l-47-24q-8-4-8-12Z" fill={chair} stroke={shade(chair, -30)} strokeWidth="1.8" />
    <path d="M575 439l56-28v24q0 8-8 12l-42 22q-3 2-6 2Z" fill={shade(chair, -12)} />
    <path d="m520 406 43-21q6-3 12 0l44 22q8 4 0 9l-41 21q-7 4-14 0l-44-22q-8-4 0-9Z" fill={shade(chair, 30)} stroke={shade(chair, -19)} strokeWidth="1.6" />
    <path d="m521 417 43 22q7 4 14 0l40-20" fill="none" stroke={shade(chair, -23)} strokeWidth="1" opacity=".5" />
    {/* The far arm has a padded cap rather than a sharp plank. */}
    <path d="m589 418 34-17q7-3 14 1l3 2q5 3 5 10v19q0 6-6 9l-35 18v-25Z" fill={shade(chair, -5)} stroke={shade(chair, -29)} strokeWidth="1.8" />
    <path d="m589 418 34-17q7-3 14 1l3 2q6 4-1 8l-35 18q-6 3-12-1l-3-2q-7-5 0-9Z" fill={shade(chair, 23)} stroke={shade(chair, -22)} strokeWidth="1.5" />
    {/* The near arm is lower, leaving the resting hands and legs readable. */}
    <path d="M506 401q0-5 6-8l5-2q5-2 10 1l10 5q5 3 5 9v27q0 6-6 9l-5 2-19-10q-6-3-6-9Z" fill={shade(chair, 3)} stroke={shade(chair, -29)} strokeWidth="1.8" />
    <path d="m511 395 6-3q5-2 10 1l10 5q6 4 0 7l-6 3q-5 2-10-1l-10-5q-6-4 0-7Z" fill={shade(chair, 28)} stroke={shade(chair, -21)} strokeWidth="1.4" />
  </g>;
}

export function RoomScene({ room = {}, tracks = [], compact = false, onSlotClick, className }: RoomSceneProps) {
  const id = `room${useId().replace(/:/g, "")}`;
  const wall = color(room.wall, "#eee5d6");
  const floor = color(room.floor, "#b98c64");
  const rug = color(room.rug, "#d1bca0");
  const chair = color(room.chair, "#87644c");
  const head = color(room.head, "#fff9eb");
  const frame = ({ indie: "#a47d55", jazz: "#574536", nature: "#74816d" } as Record<string, string>)[room.poster ?? "indie"] ?? "#a47d55";
  const poster = (slot: number, small = false) => {
    const track = tracks.find(item => item.id === room.slotTracks?.[slot]);
    return <Poster key={`${slot}:${track?.id ?? ""}:${track?.artwork ?? ""}`} slot={slot} track={track} frame={frame} onClick={onSlotClick} small={small} />;
  };
  const accessory = room.accessory ?? "headphones";

  return <svg viewBox="0 0 900 650" className={className} role={onSlotClick ? "group" : "img"} aria-labelledby={`${id}-title ${id}-description`} style={{ width: "100%", height: "auto", display: "block", overflow: "visible" }}>
    <title id={`${id}-title`}>음악 취향이 머무는 나의 작은 방</title>
    <desc id={`${id}-description`}>따뜻한 나무 바닥과 두 벽의 액자, 레코드 플레이어와 식물, 러그 위 의자에서 쉬는 둥근 캐릭터가 있는 등각투영 방입니다. 음악을 연결한 액자에는 해당 앨범 커버를 표시합니다.</desc>
    <defs>
      <linearGradient id={`${id}-left-wall`} x1="0" y1="0" x2="1" y2="1"><stop stopColor={shade(wall, 7)} /><stop offset="1" stopColor={shade(wall, -9)} /></linearGradient>
      <linearGradient id={`${id}-right-wall`} x1="1" y1="0" x2="0" y2="1"><stop stopColor={shade(wall, 17)} /><stop offset="1" stopColor={wall} /></linearGradient>
      <linearGradient id={`${id}-floor`} x1="0" y1="0" x2="1" y2="1"><stop stopColor={shade(floor, 18)} /><stop offset="1" stopColor={shade(floor, -6)} /></linearGradient>
      <linearGradient id={`${id}-cabinet`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#b48a60" /><stop offset="1" stopColor="#91623e" /></linearGradient>
      <linearGradient id={`${id}-head`} x1=".2" y1=".1" x2=".8" y2=".9"><stop stopColor={head} /><stop offset="1" stopColor={shade(head, -16)} /></linearGradient>
      <radialGradient id={`${id}-light`}><stop stopColor="#fff4c9" stopOpacity=".65" /><stop offset="1" stopColor="#fff4c9" stopOpacity="0" /></radialGradient>
      <filter id={`${id}-shadow`} x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="15" stdDeviation="16" floodColor="#5c412b" floodOpacity=".13" /></filter>
      <filter id={`${id}-soft`} x="-40%" y="-50%" width="180%" height="200%"><feGaussianBlur stdDeviation="8" /></filter>
      <clipPath id={`${id}-floor-clip`}><path d="m125 430 325-160 325 160-325 170Z" /></clipPath>
      <clipPath id={`${id}-rug-clip`}><path d="m337 462 206-101 171 85-207 103Z" /></clipPath>
    </defs>

    <ellipse cx="455" cy="573" rx="301" ry="37" fill="#6c4e37" opacity=".09" filter={`url(#${id}-soft)`} />
    <g filter={compact ? undefined : `url(#${id}-shadow)`}>
      {/* Room shell and solid wood foundation. */}
      <path d="m125 430 325 170 325-170v17L450 617 125 447Z" fill={shade(floor, -36)} stroke="#806047" strokeWidth="1" />
      <path d="m450 600 325-170v17L450 617Z" fill={shade(floor, -25)} />
      <path d="m125 430 325-160 325 160-325 170Z" fill={`url(#${id}-floor)`} stroke="#89654a" strokeWidth="2" />
      <g clipPath={`url(#${id}-floor-clip)`}>
        {Array.from({ length: 14 }, (_, index) => <g key={`plank${index}`}>
          <path d={`M${100 + index * 27} 250l380 190`} stroke={shade(floor, -26)} strokeWidth="1" opacity=".45" />
          <path d={`M${120 + index * 27} 269l380 190`} stroke={shade(floor, 30)} strokeWidth="1" opacity=".35" />
          <path d={`m${184 + index * 37} ${370 + index * 2} 85 42`} stroke={shade(floor, -16)} strokeWidth=".7" opacity=".6" />
        </g>)}
        {Array.from({ length: 12 }, (_, index) => <path key={`grain${index}`} d={`M${175 + index * 41} ${379 + (index % 3) * 35}q15 2 29 14t25 10`} fill="none" stroke={shade(floor, -25)} strokeWidth=".75" opacity=".2" />)}
        <path d="m124 448 332-164m-288 190 332-164m-288 190 332-164m-288 190 332-164m-288 190 332-164m-288 190 332-164" stroke={shade(floor, -25)} opacity=".28" />
      </g>

      <path d="M125 430V195L450 35v235Z" fill={`url(#${id}-left-wall)`} stroke="#b9a385" strokeWidth="2" strokeLinejoin="round" />
      <path d="M450 35 775 195v235L450 270Z" fill={`url(#${id}-right-wall)`} stroke="#c5b398" strokeWidth="2" strokeLinejoin="round" />
      <path d="M125 195v235l8-4V193Z" fill="#cab79a" />
      <path d="M767 192v234l8 4V195Z" fill="#c7b398" />
      <path d="M450 35v235" stroke="#b8a17e" strokeWidth="3" opacity=".6" />
      <path d="m133 411 317-156 317 156v15L450 270 133 426Z" fill="#b78c63" />
      <path d="m133 411 317-156 317 156" fill="none" stroke="#d0ad86" strokeWidth="4" />
      <path d="m133 426 317-156 317 156" fill="none" stroke="#79573e" strokeWidth="2" opacity=".5" />

      {/* Six frames display only their assigned song’s album cover; unassigned frames stay empty. */}
      <g transform="matrix(1 -.492 0 1 125 195)">
        <g transform="translate(25 32)">{poster(0)}</g>
        <g transform="translate(125 33)">{poster(1)}</g>
        <g transform="translate(226 32)">{poster(2, true)}</g>
        <path d="M32 162h59m-59 6h39" stroke="#a19077" strokeWidth="1.5" opacity=".45" />
        <circle cx="124" cy="167" r="12" fill="#b9a280" opacity=".35" />
      </g>
      <g transform="matrix(1 .492 0 1 450 35)">
        <g transform="translate(23 34)">{poster(3, true)}</g>
        <g transform="translate(122 34)">{poster(4)}</g>
        <g transform="translate(224 34)">{poster(5, true)}</g>
      </g>

      {/* A little floating shelf and records on the right wall. */}
      <g transform="matrix(1 .492 0 1 482 208)">
        <path d="M0 0h253v8H0Z" fill="#8b6445" />
        <path d="m0 0 12-6h253l-12 6Z" fill="#c29b72" />
        <path d="M24 8v11m199-11v11" stroke="#8d7155" strokeWidth="3" />
        <g transform="translate(18 -39)">
          <rect width="8" height="38" fill="#ad7457" /><rect x="9" y="-5" width="10" height="43" fill="#c4b18b" /><rect x="21" y="2" width="7" height="36" fill="#697a6a" /><path d="m34-2 11 1 4 38-11 1Z" fill="#d0a27c" />
          <path d="M3 7h3m6 0h4m8 6h3" stroke="#e7d7b9" />
        </g>
        <g transform="translate(101 -18)"><rect width="42" height="17" rx="2" fill="#e4d4b5" stroke="#b6a17f" /><path d="M4 5h34M4 12h34" stroke="#c4af8e" /><circle cx="20" cy="8" r="2" fill="#ab8460" /></g>
        <g transform="translate(205 -31)"><path d="m-13 17 26 0-4 21h-18Z" fill="#b17a58" /><ellipse cy="17" rx="13" ry="4" fill="#c38d68" /><path d="M0 16V-8m0 14c-10 0-15-8-13-13 8-1 13 5 13 13Zm0-2C1-6 8-10 13-8 14 0 7 6 0 7Z" fill="#718167" /></g>
      </g>

      {/* Cabinet cast shadow. */}
      <path d="m205 390 204-100 90 46-206 111Z" fill="#65452d" opacity=".15" filter={`url(#${id}-soft)`} />
      <path d="M205 315 405 217l75 38-200 98Z" fill="#c59b70" stroke="#875f3e" strokeWidth="1.5" />
      <path d="M205 315v75l75 38v-75Z" fill="#9d704c" stroke="#7d5538" strokeWidth="1.5" />
      <path d="m280 353 200-98v75l-200 98Z" fill={`url(#${id}-cabinet)`} stroke="#7b5438" strokeWidth="1.5" />
      <path d="m290 359 180-88v50l-180 88Z" fill="#74523b" />
      <path d="m300 367 62-31v34l-62 31Z" fill="#4f4438" />
      <path d="m369 333 90-44v34l-90 44Z" fill="#6a4c35" />
      <path d="m366 323 0 60" stroke="#bf9369" strokeWidth="7" />
      <path d="m286 407 188-92" stroke="#c1996e" strokeWidth="5" />
      {Array.from({ length: 13 }, (_, index) => <path key={`vinyl${index}`} d={`m${374 + index * 6} ${337 - index * 2.94}v24l4-2v-24Z`} fill={["#d8c6a3", "#8f674e", "#637063", "#b88a68", "#dfcaa6", "#3d4a47"][index % 6]} />)}
      <path d="m213 386 0 15 12 6v-15m67 31v13l11 5v-14m163-88v13l9-5v-13" fill="#6e4c32" />
      <path d="m218 327 47 24v56l-47-24Z" fill="none" stroke="#b98e62" opacity=".6" />
      <path d="m226 340 30 15m-30-3 30 15m-30-3 30 15m-30-3 30 15" stroke="#875c3d" opacity=".35" />

      {/* Record player: original black vinyl, wood deck, silver tonearm. */}
      <path d="m291 286 77-38 66 33-77 39Z" fill="#765038" />
      <path d="m291 280 77-38 66 33-77 39Z" fill="#9d6c48" stroke="#71513a" strokeWidth="1.5" />
      <path d="m299 279 69-33 56 28-68 34Z" fill="#c59469" />
      <ellipse cx="359" cy="277" rx="40" ry="20" fill="#292b27" transform="rotate(-3 359 277)" />
      {[32, 26, 20].map((radius) => <ellipse key={radius} cx="359" cy="277" rx={radius} ry={radius / 2} fill="none" stroke="#676057" strokeWidth=".6" opacity=".65" />)}
      <ellipse cx="359" cy="277" rx="12" ry="6" fill="#b27b52" />
      <ellipse cx="359" cy="277" rx="3" ry="1.7" fill="#e6d4b3" />
      <path d="m403 263-1 14-23 10" fill="none" stroke="#ded3bd" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="403" cy="262" rx="4" ry="2.5" fill="#67645b" />
      <path d="m377 285 6 2-6 4-5-2Z" fill="#393e38" />
      <circle cx="411" cy="279" r="2" fill="#e7c477" />
      <path d="m298 286 59 29 70-35" fill="none" stroke="#d0a37b" strokeWidth="1" />

      {/* Speaker and a small glowing lamp. */}
      <g transform="translate(245 295)">
        <path d="M0 0 22-11 44 0 22 11Z" fill="#8d7861" /><path d="M0 0v40l22 11V11Z" fill="#645b4c" /><path d="m22 11 22-11v40L22 51Z" fill="#3b423b" />
        <ellipse cx="33" cy="32" rx="7" ry="11" fill="#202b29" transform="rotate(12 33 32)" /><ellipse cx="33" cy="32" rx="3" ry="5" fill="#6b7466" /><ellipse cx="33" cy="15" rx="2.5" ry="3.5" fill="#a79e85" />
      </g>
      <ellipse cx="449" cy="240" rx="45" ry="48" fill={`url(#${id}-light)`} />
      <path d="M445 224v24m-12 3 12-6 13 7-13 6Z" fill="#9a7a55" stroke="#8d714f" strokeWidth="2" />
      <path d="m430 222 8-25 18 9 8 31Z" fill="#f2deb1" stroke="#c5a575" strokeWidth="1" />
      <ellipse cx="447" cy="230" rx="18" ry="8" transform="rotate(23 447 230)" fill="#e1c38e" />

      {/* Woven rug with a thin warm border. */}
      <path d="m330 467 213-105 180 89-216 106Z" fill="#6b5036" opacity=".1" />
      <path d="m337 462 206-101 171 85-207 103Z" fill={rug} stroke={shade(rug, -24)} strokeWidth="2" />
      <path d="m354 462 189-93 153 77-189 94Z" fill="none" stroke={shade(rug, 19)} strokeWidth="6" />
      <path d="m365 462 178-87 142 71-178 88Z" fill="none" stroke={shade(rug, -17)} strokeWidth=".9" opacity=".6" />
      <g clipPath={`url(#${id}-rug-clip)`} opacity=".18">
        {Array.from({ length: 25 }, (_, index) => <path key={`weave${index}`} d={`M${300 + index * 16} 350l220 114`} stroke={shade(rug, -45)} strokeWidth="1" />)}
      </g>
      {Array.from({ length: 12 }, (_, index) => <path key={`fringe${index}`} d={`m${341 + index * 14} ${465 + index * 7} -5 4m${551 + index * 14} ${365 + index * 7} 5-2`} stroke={shade(rug, -12)} strokeWidth="1.5" />)}

      {/* A rounded lounge chair and a little listener drawn with four continuous limb strokes. */}
      <ellipse cx="570" cy="466" rx="76" ry="23" fill="#6e513b" opacity=".14" filter={`url(#${id}-soft)`} />
      <LoungeChair fill={chair} />

      <g transform="translate(12 6)">
        <g stroke="#6b604f" strokeLinecap="round" strokeLinejoin="round">
          {/* Each arm and leg is one unbroken curve, without outlined joints or separate hands. */}
          <g fill="none" strokeWidth="3.2">
            <path d="M545 405C531 413 527 434 522 449" />
            <path d="M558 409C550 423 547 443 549 457" />
          </g>
          <path d="M540 377q-5 9-5 24 13 13 31 5l-6-29q-10-7-20 0Z" fill="#faf3e3" strokeWidth="1.8" />
          <path d="M540 381C531 385 530 394 523 398" fill="none" strokeWidth="3" />
          <path d="M560 382C570 393 578 407 589 413" fill="none" strokeWidth="3" />
          <path d="M548 373v-9" fill="none" stroke="#faf3e3" strokeWidth="7" />
          <circle cx="550" cy="343" r="28" fill={`url(#${id}-head)`} strokeWidth="1.8" />
          <path d="m538 343 0 2m8-2v2" strokeWidth="2.5" />
          <path d="M537 352q4 3 8 0" fill="none" strokeWidth="1.4" />
          <ellipse cx="532" cy="350" rx="3" ry="1.5" fill="#d8ad92" stroke="none" opacity=".6" />
        </g>
        {(accessory === "headphones" || accessory === "earphones") && <g>
          <path d="M522 345v-8a28 28 0 0 1 56 0v8" fill="none" stroke="#5d6558" strokeWidth="6" />
          <path d="M525 342v-6a25 25 0 0 1 50 0v5" fill="none" stroke="#858b77" strokeWidth="2" />
          <rect x="517" y="337" width="10" height="17" rx="4" fill="#626b5e" transform="rotate(4 522 345)" /><rect x="573" y="337" width="10" height="17" rx="4" fill="#626b5e" transform="rotate(-4 578 345)" />
          <rect x="519" y="340" width="3" height="10" rx="1.5" fill="#a8ad96" /><path d="M580 352q8 24-8 34" fill="none" stroke="#5d6558" strokeWidth="1.5" />
        </g>}
        {(accessory === "hat" || accessory === "beret") && <g><path d="M523 326q8-23 33-17 21 3 21 21Z" fill="#8b6850" stroke="#6f513c" strokeWidth="1.5" /><ellipse cx="550" cy="328" rx="33" ry="6" fill="#9d785a" transform="rotate(4 550 328)" /><path d="m553 309 3-6" stroke="#6f513c" strokeWidth="3" strokeLinecap="round" /></g>}
      </g>

      {/* Front-left potted plant. */}
      <ellipse cx="208" cy="454" rx="35" ry="12" fill="#5c513b" opacity=".13" />
      <path d="m187 421 42 0-7 31q-14 9-28 0Z" fill="#b88361" stroke="#986b4c" strokeWidth="1.5" />
      <path d="m192 430 5 20m8-19 1 24m10-24-3 23" stroke="#d2a27f" opacity=".6" />
      <ellipse cx="208" cy="421" rx="22" ry="8" fill="#ca9873" /><ellipse cx="208" cy="420" rx="17" ry="5" fill="#6b543e" />
      <path d="M208 419v-56m-1 39-15-24m17 10 20-27m-21 45 22-14" stroke="#778264" strokeWidth="3" fill="none" />
      <path d="M207 387c-25-1-31-18-27-29 20 3 30 14 27 29Z" fill="#7d8b68" /><path d="M210 388c-2-25 12-39 27-36-1 20-10 32-27 36Z" fill="#98a17c" /><path d="M207 376c-14-12-11-30 0-37 12 12 12 25 0 37Z" fill="#687c5b" /><path d="M211 408c3-19 18-27 32-20-7 16-19 23-32 20Z" fill="#6e835f" /><path d="M204 409c-19 2-29-10-27-23 17 0 27 8 27 23Z" fill="#a1a987" />

      {/* A quiet coffee table and a mug. */}
      <ellipse cx="655" cy="488" rx="29" ry="12" fill="#765b3d" opacity=".13" />
      <path d="M637 461v25m35-25v25" stroke="#8b6a4a" strokeWidth="4" />
      <ellipse cx="654" cy="458" rx="32" ry="17" fill="#ac8259" stroke="#8a6547" strokeWidth="1.5" /><ellipse cx="654" cy="454" rx="32" ry="16" fill="#cfaa7d" />
      <path d="M647 447v10q7 6 14 0v-10m0 2q11-3 9 4-1 5-9 3" fill="#f1e6cd" stroke="#b3a181" strokeWidth="1" /><ellipse cx="654" cy="447" rx="7" ry="3" fill="#e6d7b8" /><ellipse cx="654" cy="447" rx="4.5" ry="1.7" fill="#805a3e" />
      <path d="M653 439q-4-5 0-9" stroke="#d6c5a9" strokeWidth="1.5" fill="none" opacity=".6" />
    </g>
  </svg>;
}
