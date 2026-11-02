"use client";

import { useEffect, useRef, useState } from "react";
import { useAppNavigation } from "./app-link";
import { Check, Headphones, Info, LoaderCircle, Music2, RotateCcw, X } from "lucide-react";
import { useApp } from "./app-provider";
import { ScreenHeader } from "./mobile-ui";
import { RoomScene } from "./room-scene";
import { DEFAULT_ROOM, type AppState, type RoomConfig, type Track } from "@/lib/types";

type DecoCategory = "wall" | "floor" | "poster" | "chair" | "shelf" | "rug" | "music";
type DecoOption = { value: string; label: string; color: string };

const ROOM_CATEGORIES: { key: DecoCategory; label: string }[] = [
  { key: "wall", label: "벽지" },
  { key: "floor", label: "바닥" },
  { key: "poster", label: "액자" },
  { key: "chair", label: "의자" },
  { key: "shelf", label: "선반" },
  { key: "rug", label: "러그" },
  { key: "music", label: "벽 음악" },
];

const ROOM_OPTIONS: Record<Exclude<DecoCategory, "music" | "shelf">, DecoOption[]> = {
  wall: [
    { value: "cream", label: "밀크 크림", color: "#eee5d6" },
    { value: "sage", label: "세이지 그린", color: "#c7d1be" },
    { value: "blush", label: "로지 베이지", color: "#e6c7be" },
    { value: "clay", label: "따뜻한 클레이", color: "#d5ae91" },
  ],
  floor: [
    { value: "oak", label: "내추럴 오크", color: "#ba8d64" },
    { value: "walnut", label: "딥 월넛", color: "#806044" },
    { value: "ash", label: "라이트 애쉬", color: "#d3c2a5" },
  ],
  poster: [
    { value: "indie", label: "오크 액자", color: "#a47d55" },
    { value: "jazz", label: "월넛 액자", color: "#574536" },
    { value: "nature", label: "세이지 액자", color: "#74816d" },
  ],
  chair: [
    { value: "walnut", label: "월넛 브라운", color: "#806044" },
    { value: "oak", label: "허니 오크", color: "#ba8d64" },
    { value: "terracotta", label: "테라코타", color: "#bb795c" },
  ],
  rug: [
    { value: "cream", label: "포근한 크림", color: "#eee5d6" },
    { value: "sage", label: "세이지 그린", color: "#c7d1be" },
    { value: "blush", label: "더스티 로즈", color: "#e6c7be" },
    { value: "charcoal", label: "차분한 차콜", color: "#696356" },
  ],
};

const HEAD_COLORS = [
  { value: "#fffaf0", label: "화이트" },
  { value: "#f4ebdc", label: "밀크 크림" },
  { value: "#d8b79a", label: "샌드 베이지" },
  { value: "#efc9a5", label: "피치" },
  { value: "#f1dda2", label: "레몬" },
  { value: "#c5cfae", label: "올리브" },
  { value: "#b8cebf", label: "민트" },
  { value: "#b9cfda", label: "스카이" },
  { value: "#b0bdd7", label: "블루" },
  { value: "#c9bdd9", label: "라벤더" },
  { value: "#e5bdbe", label: "블러시" },
  { value: "#c8c8bf", label: "웜 그레이" },
];

function copyRoom(room: RoomConfig): RoomConfig {
  return { ...room, slotTracks: Array.from({ length: 6 }, (_, index) => room.slotTracks?.[index] ?? null) };
}

function useRoomDraft() {
  const app = useApp();
  const router = useAppNavigation();
  const ownerRef = useRef<string | null>(null);
  const allowLeaving = useRef(false);
  const [owner, setOwner] = useState<string | null>(null);
  const [draft, setDraft] = useState<RoomConfig>(copyRoom(DEFAULT_ROOM));
  const [original, setOriginal] = useState<RoomConfig>(copyRoom(DEFAULT_ROOM));
  const [startVersion, setStartVersion] = useState(0);

  useEffect(() => {
    if (!app.ready || ownerRef.current === app.state.profile.id) return;
    allowLeaving.current = false;
    ownerRef.current = app.state.profile.id;
    setOwner(app.state.profile.id);
    setDraft(copyRoom(app.state.room));
    setOriginal(copyRoom(app.state.room));
    setStartVersion(app.state.version);
  }, [app.ready, app.state.profile.id, app.state.room, app.state.version]);

  const loaded = app.ready && owner === app.state.profile.id;
  const dirty = loaded && JSON.stringify(draft) !== JSON.stringify(original);

  useEffect(() => { allowLeaving.current = false; }, [draft]);

  useEffect(() => {
    if (!dirty) return;
    const preventLeaving = (event: BeforeUnloadEvent) => {
      if (allowLeaving.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventLeaving);
    return () => window.removeEventListener("beforeunload", preventLeaving);
  }, [dirty]);

  function goHome() {
    if (app.busy) return;
    if (dirty && !window.confirm("저장하지 않은 변경 내용이 있어요. 변경을 취소하고 돌아갈까요?")) return;
    allowLeaving.current = true;
    router.push("/home");
  }

  function loadSaved() {
    if (app.busy) return;
    if (dirty && !window.confirm("편집 중인 내용을 지우고 현재 저장된 모습으로 바꿀까요?")) return;
    allowLeaving.current = false;
    setDraft(copyRoom(app.state.room));
    setOriginal(copyRoom(app.state.room));
    setStartVersion(app.state.version);
    app.toast("저장된 모습을 불러왔어요.");
  }

  async function save() {
    if (!loaded || app.busy) return;
    allowLeaving.current = false;
    const nextRoom = copyRoom(draft);
    const saved = await app.mutate(
      "room",
      { room: nextRoom, expectedVersion: startVersion },
      (state: AppState) => ({ ...state, room: nextRoom }),
      "새로운 모습으로 저장했어요.",
    );
    if (saved) {
      allowLeaving.current = true;
      setOriginal(nextRoom);
      router.push("/home");
    }
  }

  return { ...app, loaded, dirty, draft, setDraft, goHome, loadSaved, save };
}

function ItemPreview({ category, option }: { category: Exclude<DecoCategory, "music" | "shelf">; option: DecoOption }) {
  if (category === "poster") return <span className="deco-swatch mini-art" style={{ background: "#eae1d2" }}><svg viewBox="0 0 100 100" width="68" height="68" aria-hidden="true"><rect x="9" y="6" width="82" height="88" rx="1" fill={option.color} stroke="#76563e" strokeWidth="1.5" /><rect x="15" y="12" width="70" height="76" fill="#f4ebd9" /><rect x="20" y="17" width="60" height="60" fill="#fffaf0" /></svg></span>;
  return <span className="deco-swatch" style={{ background: category === "chair" || category === "rug" ? "#eee7da" : option.color }}>
    <svg viewBox="0 0 100 80" aria-hidden="true" style={{ width: "100%", height: "100%" }}>
      {category === "wall" && <><path d="M12 22 50 5l38 17v39L50 78 12 61Z" fill={option.color} /><path d="M50 5v40L12 61m38-16 38 16" fill="none" stroke="#776653" strokeOpacity=".2" /><path d="m12 61 38-16 38 16-38 17Z" fill="#b59874" /><rect x="27" y="29" width="12" height="17" fill="#f7f0df" transform="skewY(-25)" /></>}
      {category === "floor" && <><path d="M8 36 50 14l42 22v13L50 72 8 49Z" fill={option.color} /><path d="m8 36 42 23 42-23m-74-5 42 23m-30-29 42 23m-30-29 42 23" stroke="#493727" strokeOpacity=".25" fill="none" /><path d="M50 59v13" stroke="#493727" strokeOpacity=".25" /></>}
      {category === "rug" && <><path d="m8 43 42-24 42 24-42 24Z" fill={option.color} stroke="#9b8b70" strokeWidth="1" /><path d="m19 43 31-17 31 17-31 17Z" fill="none" stroke="#fff9ed" strokeWidth="2" opacity=".6" /><path d="m8 43-4 2m9 1-4 2m9 1-4 2m9 1-4 2m9 1-4 2m9 1-4 2m9 1-4 2m9 1-4 2" stroke="#a59479" strokeWidth="1" /></>}
      {category === "chair" && <><ellipse cx="51" cy="68" rx="29" ry="6" fill="#5c4733" opacity=".1" /><path d="M28 49v15m40-15v15" stroke="#6e513b" strokeWidth="3" /><path d="m26 39 24-12 27 14-27 15Z" fill={option.color} /><path d="m50 56 27-15v17L50 72 26 58V41Z" fill={option.color} stroke="#5d4937" strokeWidth="1" /><path d="M50 19 62 14l20 11v34l-11 6-21-12Z" fill={option.color} stroke="#5d4937" strokeWidth="1.2" /><path d="m51 20 20 11v32L51 53Z" fill="#ffffff" opacity=".16" /><path d="m20 37 9-5 12 6v23l-9 5-12-7Z" fill={option.color} stroke="#5d4937" strokeWidth="1.2" /><path d="m53 54 23-12 10 6-24 12Z" fill={option.color} stroke="#5d4937" strokeWidth="1.2" /></>}
    </svg>
  </span>;
}

function WallArtwork({ track }: { track?: Track }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const source = track?.artwork;
  return <span style={{ display: "block", width: "100%", height: "100%", padding: 4, background: "#a47d55", border: "1px solid #a88a66" }}>
    {source && source !== failedSource ? <img src={source} alt={`${track.album || track.title} 앨범 커버`} loading="lazy" onError={() => setFailedSource(source)} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain", background: "#fffaf0" }} /> : <span aria-hidden="true" style={{ display: "block", width: "100%", height: "100%", background: "#fffaf0" }} />}
  </span>;
}

function EditorActions({ busy, onCancel, onSave }: { busy: string; onCancel: () => void; onSave: () => void }) {
  return <div className="deco-actions">
    <button type="button" className="btn secondary" disabled={!!busy} onClick={onCancel}>취소</button>
    <button type="button" className="btn primary" disabled={!!busy} onClick={onSave}>{busy ? <LoaderCircle size={17} className="loading-spinner" /> : <Check size={17} />}저장하기</button>
  </div>;
}

export function HomeDecoScreen() {
  const editor = useRoomDraft();
  const [category, setCategory] = useState<DecoCategory>("wall");
  const [selectedSlot, setSelectedSlot] = useState(0);
  const slotTrackId = editor.draft.slotTracks?.[selectedSlot] ?? null;
  const selectedTrack = editor.state.tracks.find((track) => track.id === slotTrackId);

  function connectTrack(trackId: string | null) {
    if (editor.busy) return;
    editor.setDraft((current) => {
      const slotTracks = Array.from({ length: 6 }, (_, index) => current.slotTracks?.[index] ?? null);
      slotTracks[selectedSlot] = trackId;
      return { ...current, slotTracks };
    });
  }

  return <section className="deco-screen">
    <ScreenHeader title="방 꾸미기" backHref="/home" onBack={editor.goHome} />
    {!editor.loaded ? <div className="loading-state" role="status"><LoaderCircle size={25} className="loading-spinner" /><span>나의 방을 불러오는 중이에요.</span></div> : <>
      <div className="screen-body">
        <div className="deco-preview"><RoomScene room={editor.draft} tracks={editor.state.tracks} onSlotClick={(slot) => { setCategory("music"); setSelectedSlot(slot); }} /></div>
        <div className="deco-categories" role="tablist" aria-label="방 꾸미기 항목">{ROOM_CATEGORIES.map((item) => <button type="button" key={item.key} role="tab" aria-selected={category === item.key} className={`deco-category ${category === item.key ? "active" : ""}`} onClick={() => setCategory(item.key)}>{item.label}</button>)}</div>
        {category === "shelf" ? <>
          <div className="deco-grid"><div className="deco-item selected"><span className="deco-swatch" style={{ background: "#eee7da" }}><svg viewBox="0 0 100 80" style={{ width: "100%", height: "100%" }} aria-hidden="true"><path d="M12 47h76v8H12Z" fill="#a47b53" /><path d="m12 47 8-5h76l-8 5Z" fill="#c9a67e" /><path d="M24 55v12m52-12v12" stroke="#9b7955" strokeWidth="3" /><path d="M27 25h7v22h-7zm8-6h9v28h-9zm11 11h6v17h-6z" fill="#9fa48a" /><path d="m57 23 8-2 6 24-8 2Z" fill="#bb8e6d" /></svg></span><span className="deco-item-label">기본 우드 선반</span><span className="deco-check"><Check size={13} /></span></div></div>
          <p className="deco-note"><Info size={15} />현재는 기본 선반을 사용해요. 다른 선반은 차차 준비할게요.</p>
        </> : category === "music" ? <>
          <p className="deco-note"><Music2 size={15} />벽의 자리를 고르고 내 음악을 연결해 보세요.</p>
          <div className="deco-slot-grid" role="group" aria-label="벽 음악 자리">{Array.from({ length: 6 }, (_, index) => {
            const track = editor.state.tracks.find((item) => item.id === editor.draft.slotTracks?.[index]);
            return <button type="button" key={index} className={`deco-slot ${selectedSlot === index ? "selected" : ""}`} aria-pressed={selectedSlot === index} aria-label={`${index + 1}번째 자리${track ? `: ${track.title}` : ": 연결된 음악 없음"}`} onClick={() => setSelectedSlot(index)}><span className="mini-art"><WallArtwork track={track} /></span><span>{index + 1}번</span></button>;
          })}</div>
          <div className="deco-note" style={{ justifyContent: "space-between", alignItems: "center" }}><span>{selectedSlot + 1}번 자리 · {selectedTrack?.title ?? (slotTrackId ? "다시 연결할 곡을 골라주세요" : "아직 비어 있어요")}</span><button type="button" className="btn ghost" disabled={!slotTrackId || !!editor.busy} onClick={() => connectTrack(null)}><X size={13} />연결 해제</button></div>
          {editor.state.tracks.length ? <div className="deco-grid">{editor.state.tracks.map((track) => <button type="button" key={track.id} disabled={!!editor.busy} aria-pressed={slotTrackId === track.id} className={`deco-item ${slotTrackId === track.id ? "selected" : ""}`} onClick={() => connectTrack(track.id)}><span className="deco-swatch mini-art"><WallArtwork track={track} /></span><span className="deco-item-label">{track.title}</span><span className="deco-item-label" style={{ opacity: .65, fontSize: 10 }}>{track.artist}</span>{slotTrackId === track.id && <span className="deco-check"><Check size={13} /></span>}</button>)}</div> : <p className="deco-note">내 음악에 곡을 저장하면 벽에 연결할 수 있어요.</p>}
        </> : <div className="deco-grid">{ROOM_OPTIONS[category].map((option) => <button type="button" key={option.value} disabled={!!editor.busy} aria-pressed={editor.draft[category] === option.value} className={`deco-item ${editor.draft[category] === option.value ? "selected" : ""}`} onClick={() => editor.setDraft((current) => ({ ...current, [category]: option.value }))}><ItemPreview category={category} option={option} /><span className="deco-item-label">{option.label}</span>{editor.draft[category] === option.value && <span className="deco-check"><Check size={13} /></span>}</button>)}</div>}
        <p className="deco-note"><Info size={14} />마음에 드는 것만 바꿔도 좋아요. 저장하면 내 방에 반영돼요.</p>
        <button type="button" className="btn ghost" disabled={!!editor.busy} onClick={editor.loadSaved}><RotateCcw size={13} />저장된 모습 불러오기</button>
      </div>
      <EditorActions busy={editor.busy} onCancel={editor.goHome} onSave={editor.save} />
    </>}
  </section>;
}

export function AvatarPreview({ headColor = "#f4ebdc", accessory = "none", className }: { headColor?: string; accessory?: string; className?: string }) {
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(headColor) ? headColor : "#f4ebdc";
  return <svg viewBox="0 0 260 300" role="img" aria-label={`나의 캐릭터${accessory === "headphones" ? ", 헤드폰 착용" : accessory === "hat" ? ", 모자 착용" : ""}`} className={className} style={{ width: "100%", height: "100%", maxHeight: 300, display: "block" }}>
    <ellipse cx="129" cy="277" rx="48" ry="7" fill="#9e8c70" opacity=".1" />
    <g fill="none" stroke="#4c493f" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M109 221v45l-11 2m49-47v45l11 2" />
      <path d="m104 161-22 41m72-41 22 41" />
      <circle cx="81" cy="204" r="4" fill="#fffaf0" />
      <circle cx="177" cy="204" r="4" fill="#fffaf0" />
      <path d="M104 158q25-13 50 0l11 62q-35 14-70 0Z" fill="#fffaf0" />
      <circle cx="130" cy="91" r="53" fill={safeColor} />
      <path d="M148 99v2m12-2v2" strokeWidth="3.2" />
      <path d="M150 112q4 3 8 0" strokeWidth="1.8" />
    </g>
    {accessory === "headphones" && <g><path d="M77 96V84a53 53 0 0 1 106 0v12" fill="none" stroke="#716c59" strokeWidth="9" /><path d="M80 91v-8a50 50 0 0 1 100 0v8" fill="none" stroke="#a6a38d" strokeWidth="3" /><rect x="69" y="83" width="15" height="30" rx="6" fill="#77735e" /><rect x="176" y="83" width="15" height="30" rx="6" fill="#77735e" /><rect x="72" y="87" width="4" height="19" rx="2" fill="#b2b19c" /><path d="M185 111q16 38-7 56" fill="none" stroke="#77735e" strokeWidth="2" /></g>}
    {accessory === "hat" && <g><path d="M79 61q5-43 58-39 39 3 44 44Z" fill="#aa8868" stroke="#755a43" strokeWidth="2" /><ellipse cx="130" cy="64" rx="61" ry="9" fill="#bc9b79" stroke="#755a43" strokeWidth="2" transform="rotate(3 130 64)" /><path d="m136 23 4-9" stroke="#755a43" strokeWidth="4" strokeLinecap="round" /></g>}
  </svg>;
}

export function AvatarScreen() {
  const editor = useRoomDraft();
  const [tab, setTab] = useState<"head" | "accessory">("head");
  const accessories = [{ value: "headphones", label: "헤드폰" }, { value: "hat", label: "브라운 모자" }, { value: "none", label: "착용 안 함" }];

  return <section className="deco-screen">
    <ScreenHeader title="나 꾸미기" backHref="/home" onBack={editor.goHome} />
    {!editor.loaded ? <div className="loading-state" role="status"><LoaderCircle size={25} className="loading-spinner" /><span>나의 캐릭터를 불러오는 중이에요.</span></div> : <>
      <div className="screen-body">
        <div className="avatar-editor-stage"><div className="avatar-preview"><AvatarPreview headColor={editor.draft.head} accessory={editor.draft.accessory} /></div></div>
        <div className="avatar-tabs" role="tablist" aria-label="캐릭터 꾸미기 항목"><button type="button" className={`deco-category ${tab === "head" ? "active" : ""}`} role="tab" aria-selected={tab === "head"} onClick={() => setTab("head")}>헤드 색상</button><button type="button" className={`deco-category ${tab === "accessory" ? "active" : ""}`} role="tab" aria-selected={tab === "accessory"} onClick={() => setTab("accessory")}>액세서리</button></div>
        {tab === "head" ? <div className="color-palette" role="group" aria-label="헤드 색상">{HEAD_COLORS.map((option) => <button type="button" key={option.value} disabled={!!editor.busy} className={`color-option ${editor.draft.head.toLowerCase() === option.value.toLowerCase() ? "selected" : ""}`} style={{ background: option.value }} aria-label={option.label} aria-pressed={editor.draft.head.toLowerCase() === option.value.toLowerCase()} title={option.label} onClick={() => editor.setDraft((current) => ({ ...current, head: option.value }))}>{editor.draft.head.toLowerCase() === option.value.toLowerCase() && <Check size={16} strokeWidth={2} color="#5d5649" />}</button>)}</div> : <div className="accessory-grid" role="group" aria-label="액세서리">{accessories.map((option) => <button type="button" key={option.value} disabled={!!editor.busy} className={`accessory-option ${editor.draft.accessory === option.value ? "selected" : ""}`} aria-pressed={editor.draft.accessory === option.value} onClick={() => editor.setDraft((current) => ({ ...current, accessory: option.value }))}><span className="deco-swatch">{option.value === "headphones" ? <Headphones size={39} strokeWidth={1.6} /> : option.value === "hat" ? <svg viewBox="0 0 80 60" width="62" height="50" aria-hidden="true"><path d="M18 37q2-25 24-24 20 1 23 25Z" fill="#b89775" stroke="#735b43" strokeWidth="2" /><ellipse cx="41" cy="39" rx="31" ry="6" fill="#c5a585" stroke="#735b43" strokeWidth="2" /><path d="m44 14 3-6" stroke="#735b43" strokeWidth="3" strokeLinecap="round" /></svg> : <X size={29} strokeWidth={1.3} />}</span><span className="deco-item-label">{option.label}</span>{editor.draft.accessory === option.value && <span className="deco-check"><Check size={13} /></span>}</button>)}</div>}
        <p className="deco-note"><Info size={14} />헤드 색상과 작은 액세서리로 나를 표현해 보세요.</p>
        <button type="button" className="btn ghost" disabled={!!editor.busy} onClick={editor.loadSaved}><RotateCcw size={13} />저장된 모습 불러오기</button>
      </div>
      <EditorActions busy={editor.busy} onCancel={editor.goHome} onSave={editor.save} />
    </>}
  </section>;
}
