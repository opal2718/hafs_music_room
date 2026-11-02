"use client";

import Link, { useAppNavigation } from "./app-link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, ChevronRight, Copy, LoaderCircle, LockKeyhole, Music2, Plus, Search, Send, UserRoundPlus } from "lucide-react";
import { useApp, type BasicProfile } from "./app-provider";
import { Avatar, Cover, CoverStrip, EmptyState, ScreenHeader, TrackRow, trackPath } from "./mobile-ui";
import { RoomScene } from "./room-scene";
import { DEMO_FRIENDS, DEMO_TRACKS } from "@/lib/demo";
import { DEFAULT_ROOM, type AppState, type Friend, type FriendRequest } from "@/lib/types";

function friendPath(id: string) {
  return `/friends/${encodeURIComponent(id)}`;
}

function acceptedDemoFriend(state: AppState, request: FriendRequest): Friend {
  const known = DEMO_FRIENDS.find((friend) => friend.handle === request.handle);
  if (known) return structuredClone(known);
  const actorId = state.notifications.find((notice) => notice.requestId === request.id)?.actorId;
  return {
    id: actorId ?? `demo-${request.handle.replace(/[^a-z0-9]/gi, "-")}`,
    name: request.name,
    handle: request.handle,
    avatarColor: request.avatarColor,
    bio: "새로운 음악을 천천히 모으고 있어요.",
    room: { ...DEFAULT_ROOM, slotTracks: [...(DEFAULT_ROOM.slotTracks ?? [])] },
    tracks: [DEMO_TRACKS[6]],
    featuredId: DEMO_TRACKS[6].id,
  };
}

export function FriendsScreen() {
  const { state, busy, mutate } = useApp();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "online" | "offline">("all");
  const normalized = query.trim().toLocaleLowerCase();
  const friends = state.friends.filter((friend) => (filter === "all" || (filter === "online" && friend.online === true) || (filter === "offline" && friend.online === false)) && `${friend.name} ${friend.handle}`.toLocaleLowerCase().includes(normalized));

  async function respond(request: FriendRequest, accept: boolean) {
    await mutate("friends/respond", { requestId: request.id, accept }, (current) => {
      const nextFriend = accept ? acceptedDemoFriend(current, request) : null;
      return {
        ...current,
        requests: current.requests.filter((item) => item.id !== request.id),
        friends: nextFriend && !current.friends.some((friend) => friend.id === nextFriend.id) ? [...current.friends, nextFriend] : current.friends,
        notifications: current.notifications.map((notice) => notice.requestId === request.id ? { ...notice, read: true } : notice),
      };
    }, accept ? "친구가 되었어요. 방에 놀러가 보세요." : request.direction === "outgoing" ? "친구 요청을 취소했어요." : "친구 요청을 거절했어요.");
  }

  return <section>
    <ScreenHeader title="친구들" action={<Link href="/friends/add" className="icon-btn" aria-label="친구 추가"><UserRoundPlus size={20} /></Link>} />
    <div className="screen-body">
      <label className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="친구 이름으로 검색하기" aria-label="친구 이름 또는 아이디 검색" /></label>
      <div className="pill-tabs" role="group" aria-label="친구 접속 상태 필터">{[{ key: "all", label: "전체" }, { key: "online", label: "온라인" }, { key: "offline", label: "오프라인" }].map((item) => <button key={item.key} type="button" aria-pressed={filter === item.key} className={`pill ${filter === item.key ? "active" : ""}`} onClick={() => setFilter(item.key as typeof filter)}>{item.label}</button>)}</div>
      {state.requests.length > 0 && <section aria-label="친구 요청"><h2 className="section-heading">친구 요청 <span>{state.requests.length}</span></h2>{state.requests.map((request) => <div className="friend-request-card" key={request.id}><Avatar color={request.avatarColor} size={38} /><div className="friend-row-copy"><strong>{request.name}</strong><span>{request.direction === "incoming" ? "친구가 되고 싶대요" : "수락을 기다리고 있어요"}</span></div><div className="request-actions">{request.direction === "incoming" ? <><button type="button" className="btn secondary" disabled={!!busy} onClick={() => respond(request, false)}>거절</button><button type="button" className="btn primary" disabled={!!busy} onClick={() => respond(request, true)}>수락</button></> : <button type="button" className="btn secondary" disabled={!!busy} onClick={() => respond(request, false)}>취소</button>}</div></div>)}</section>}
      {friends.length ? <div className="friend-list">{friends.map((friend) => {
        const featured = friend.privateRoom ? undefined : friend.tracks.find((track) => track.id === friend.featuredId);
        return <Link className="friend-row" href={friendPath(friend.id)} key={friend.id}><Avatar color={friend.avatarColor} size={43} room={friend.privateRoom ? undefined : friend.room} /><span className="friend-row-copy"><strong>{friend.name}</strong><span>{friend.privateRoom ? "나만의 시간을 보내는 중" : featured ? `${featured.title} · ${featured.artist}` : `@${friend.handle}`}</span></span>{friend.online !== undefined && <span className={`friend-status ${friend.online ? "online" : "offline"}`} aria-label={friend.online ? "온라인" : "오프라인"} />}<ChevronRight size={15} aria-hidden="true" /></Link>;
      })}</div> : <EmptyState title={state.friends.length ? "이 조건에 맞는 친구가 없어요" : "첫 친구의 방을 두드려보세요"} body={state.friends.length ? "다른 이름이나 접속 상태로 찾아보세요." : "아이디나 친구 코드로 서로의 방을 연결해 보세요."} />}
      <Link href="/friends/add" className="btn primary friend-add-button"><Plus size={17} />친구 추가</Link>
    </div>
  </section>;
}

function useCurrentFriend() {
  const app = useApp();
  const params = useParams<{ id: string }>();
  const id = params.id;
  return { ...app, id, friend: app.state.friends.find((item) => item.id === id) };
}

function MissingFriend() {
  return <><ScreenHeader title="친구의 방" backHref="/friends" /><div className="screen-body"><EmptyState title="지금은 볼 수 없는 방이에요" body="친구 관계가 변경되었거나 찾을 수 없는 방이에요."><Link href="/friends" className="btn secondary">친구 목록으로</Link></EmptyState></div></>;
}

export function FriendProfileScreen() {
  const { friend, busy, mutate, setBlockedUsers } = useCurrentFriend();
  const router = useAppNavigation();
  if (!friend) return <MissingFriend />;
  const profilePath = friendPath(friend.id);

  async function removeFriend(block = false) {
    if (!friend || busy) return;
    if (!window.confirm(block ? `${friend.name}님을 차단할까요? 서로의 방을 볼 수 없게 돼요.` : `${friend.name}님과 친구를 해제할까요?`)) return;
    const saved = await mutate(block ? "friends/block" : "friends/remove", { id: friend.id }, (current) => ({ ...current, friends: current.friends.filter((item) => item.id !== friend.id) }), block ? "사용자를 차단했어요." : "친구를 해제했어요.");
    if (saved) {
      if (block) setBlockedUsers((users) => users.some((item) => item.id === friend.id) ? users : [...users, { id: friend.id, name: friend.name, handle: friend.handle, avatarColor: friend.avatarColor }]);
      router.push("/friends");
    }
  }

  async function reportFriend() {
    if (!friend || busy) return;
    const reason = window.prompt("신고 이유를 알려주세요.");
    if (!reason?.trim()) return;
    await mutate("reports", { id: friend.id, reason: reason.trim() }, (current) => current, "신고를 접수했어요.");
  }

  return <section className="friend-profile">
    <ScreenHeader title={friend.name} backHref="/friends" />
    <div className="screen-body">
      <div className="friend-profile-head"><Avatar color={friend.avatarColor} size={56} room={friend.privateRoom ? undefined : friend.room} /><div><h2>{friend.name}</h2><p>@{friend.handle}</p></div></div>
      {!friend.privateRoom && <p className="friend-bio">{friend.bio || "좋아하는 음악을 천천히 모으는 중이에요."}</p>}
      {friend.privateRoom ? <EmptyState title="이 방은 지금 비공개예요" body="친구가 방을 공개하면 다시 놀러오세요."><LockKeyhole size={23} /></EmptyState> : <>
        <div className="friend-room-preview"><RoomScene room={friend.room} tracks={friend.tracks} compact /><Link className="friend-room-link" href={`${profilePath}/room`}>방 구경하기<ArrowUpRight size={15} /></Link></div>
        <section className="friend-profile-playlist"><h2 className="section-heading">플레이리스트 <span>{friend.tracks.length}</span></h2>{friend.tracks.length ? <CoverStrip tracks={friend.tracks.slice(0, 6)} from={profilePath} /> : <p className="friend-bio">아직 플레이리스트를 채우는 중이에요.</p>}</section>
      </>}
      <Link href={`${profilePath}/recommend`} className="btn primary friend-recommend-btn"><Music2 size={17} />음악 추천하기</Link>
      <details className="friend-management"><summary>친구 관리<ChevronDown size={14} /></summary><div className="request-actions"><button type="button" className="btn secondary" disabled={!!busy} onClick={() => removeFriend(false)}>친구 해제</button><button type="button" className="btn secondary" disabled={!!busy} onClick={() => removeFriend(true)}>차단</button><button type="button" className="btn ghost" disabled={!!busy} onClick={reportFriend}>신고</button></div></details>
    </div>
  </section>;
}

export function FriendRoomScreen() {
  const { friend, id, cacheTracks, toast } = useCurrentFriend();
  const router = useAppNavigation();
  const [tab, setTab] = useState<"playlist" | "about">("playlist");
  useEffect(() => setTab("playlist"), [id]);
  if (!friend) return <MissingFriend />;
  const profilePath = friendPath(friend.id);
  const roomPath = `${profilePath}/room`;
  const featured = friend.privateRoom ? undefined : friend.tracks.find((track) => track.id === friend.featuredId);

  function openSlot(index: number) {
    if (!friend || friend.privateRoom) return;
    const trackId = friend.room.slotTracks?.[index];
    const track = friend.tracks.find((item) => item.id === trackId);
    if (!track) { toast("이 자리에는 아직 연결된 음악이 없어요."); return; }
    cacheTracks([track]);
    router.push(trackPath(track.id, roomPath));
  }

  return <section>
    <ScreenHeader title={`${friend.name}의 방`} backHref={profilePath} />
    {friend.privateRoom ? <div className="screen-body"><EmptyState title="지금은 친구만의 시간이에요" body="비공개인 방과 음악은 볼 수 없어요." /></div> : <>
      <div className="friend-full-room"><RoomScene room={friend.room} tracks={friend.tracks} onSlotClick={openSlot} /></div>
      <div className="screen-body">
        {featured && <Link className="mini-player" href={trackPath(featured.id, roomPath)} onClick={() => cacheTracks([featured])}><Cover track={featured} /><span className="mini-player-info"><span>친구의 대표곡</span><strong>{featured.title}</strong><span>{featured.artist}</span></span><Music2 size={17} /><ChevronRight size={15} /></Link>}
        <div className="friend-room-tabs" role="tablist" aria-label="친구 방 정보"><button id="friend-playlist-tab" type="button" role="tab" aria-selected={tab === "playlist"} aria-controls="friend-playlist-panel" className={tab === "playlist" ? "active" : ""} onClick={() => setTab("playlist")}>플레이리스트</button><button id="friend-about-tab" type="button" role="tab" aria-selected={tab === "about"} aria-controls="friend-about-panel" className={tab === "about" ? "active" : ""} onClick={() => setTab("about")}>소개</button></div>
        {tab === "playlist" ? <div id="friend-playlist-panel" role="tabpanel" aria-labelledby="friend-playlist-tab">{friend.tracks.length ? <div className="track-list">{friend.tracks.map((track, index) => <TrackRow track={track} index={index} from={roomPath} key={track.id} />)}</div> : <EmptyState title="음악을 모으는 중이에요" body="친구에게 어울리는 첫 곡을 추천해 보세요."><Link href={`${profilePath}/recommend`} className="btn secondary"><Send size={15} />음악 추천하기</Link></EmptyState>}</div> : <div id="friend-about-panel" role="tabpanel" aria-labelledby="friend-about-tab"><p className="friend-bio">{friend.bio || "나만의 음악 취향을 찾아가는 중이에요."}</p><p className="friend-bio">@{friend.handle}</p></div>}
      </div>
    </>}
  </section>;
}

const GUEST_SUGGESTIONS: BasicProfile[] = [...DEMO_FRIENDS.map(({ id, name, handle, avatarColor }) => ({ id, name, handle, avatarColor })), { id: "demo-soobin", name: "수빈", handle: "soobin.music", avatarColor: "#e6d1c6" }];

function isBasicProfile(value: unknown): value is BasicProfile {
  if (!value || typeof value !== "object") return false;
  const user = value as Partial<BasicProfile>;
  return typeof user.id === "string" && typeof user.name === "string" && typeof user.handle === "string" && typeof user.avatarColor === "string";
}

export function AddFriendScreen() {
  const { state, guest, busy, mutate, toast, blockedUsers, refresh } = useApp();
  const [query, setQuery] = useState("");
  const [code, setCode] = useState("");
  const [results, setResults] = useState<BasicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const term = query.trim();
    setResults([]);
    setError("");
    if (!term) { setSearching(false); return () => { live = false; controller.abort(); }; }
    if (guest) {
      setResults(GUEST_SUGGESTIONS.filter((user) => `${user.name} ${user.handle}`.toLocaleLowerCase().includes(term.toLocaleLowerCase())));
      setSearching(false);
      return () => { live = false; controller.abort(); };
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/users?q=${encodeURIComponent(term)}`, { signal: controller.signal, credentials: "same-origin", cache: "no-store" });
        const data = await response.json() as { users?: unknown[]; error?: string };
        if (!response.ok) {
          if (response.status === 401) void refresh().catch(() => {});
          throw new Error(data.error || "친구를 찾지 못했어요. 다시 시도해 주세요.");
        }
        if (live && !controller.signal.aborted) setResults(Array.isArray(data.users) ? data.users.filter(isBasicProfile) : []);
      } catch (failure) {
        if (live && !controller.signal.aborted) setError(failure instanceof Error ? failure.message : "친구를 찾지 못했어요.");
      } finally {
        if (live && !controller.signal.aborted) setSearching(false);
      }
    }, 300);
    return () => { live = false; clearTimeout(timer); controller.abort(); };
  }, [query, guest, state.profile.id, refresh]);

  async function requestFriend(value: string, user?: BasicProfile) {
    const handleOrCode = value.trim().replace(/^@/, "");
    if (!handleOrCode || busy) return false;
    if (handleOrCode.toLocaleLowerCase() === state.profile.handle.toLocaleLowerCase() || handleOrCode.toLocaleLowerCase() === state.profile.friendCode.toLocaleLowerCase() || user?.id === state.profile.id) { toast("내 계정에는 친구 요청을 보낼 수 없어요.", true); return false; }
    if (state.friends.some((friend) => friend.id === user?.id || friend.handle.toLocaleLowerCase() === handleOrCode.toLocaleLowerCase())) { toast("이미 친구로 연결되어 있어요."); return false; }
    if (state.requests.some((request) => request.handle.toLocaleLowerCase() === handleOrCode.toLocaleLowerCase())) { toast("이미 진행 중인 친구 요청이 있어요."); return false; }
    return mutate("friends/request", { handleOrCode }, (current) => ({ ...current, requests: [...current.requests, { id: crypto.randomUUID(), name: user?.name ?? handleOrCode, handle: user?.handle ?? handleOrCode, avatarColor: user?.avatarColor ?? "#e7dccd", direction: "outgoing" }] }), guest ? "체험용 친구 요청을 보냈어요." : "친구 요청을 보냈어요.");
  }

  async function copyCode() {
    try { await navigator.clipboard.writeText(state.profile.friendCode); toast("친구 코드를 복사했어요."); }
    catch { toast("코드를 길게 눌러 복사해 주세요."); }
  }

  const users = (query.trim() ? results : guest ? GUEST_SUGGESTIONS : []).filter((user) => user.id !== state.profile.id && !blockedUsers.some((blocked) => blocked.id === user.id));

  return <section className="add-friend-screen">
    <ScreenHeader title="친구 찾기" backHref="/friends" />
    <div className="screen-body">
      <label className="search-box"><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={100} placeholder="아이디 또는 닉네임으로 검색" aria-label="아이디 또는 닉네임으로 친구 검색" /></label>
      <h2 className="section-heading">{query.trim() ? "검색 결과" : guest ? "추천 친구" : "새로운 친구 찾기"}</h2>
      {searching ? <div className="loading-state" role="status"><LoaderCircle size={22} className="loading-spinner" /><span>친구를 찾고 있어요.</span></div> : error ? <p className="friend-bio" role="alert">{error}</p> : users.length ? <div className="friend-list">{users.map((user) => {
        const connected = state.friends.some((friend) => friend.id === user.id || friend.handle === user.handle);
        const pending = state.requests.find((request) => request.handle === user.handle);
        return <div className="friend-row" key={user.id}><Avatar color={user.avatarColor} size={42} /><div className="friend-row-copy"><strong>{user.name}</strong><span>@{user.handle}</span></div><button type="button" className="btn secondary" disabled={connected || !!pending || !!busy} onClick={() => requestFriend(user.handle, user)}>{connected ? <><Check size={13} />친구</> : pending ? pending.direction === "incoming" ? "받은 요청" : "요청 중" : <><Plus size={13} />추가</>}</button></div>;
      })}</div> : <EmptyState title={query.trim() ? "검색된 친구가 없어요" : "친구의 아이디를 알고 있나요?"} body={query.trim() ? "아이디나 닉네임을 다시 확인해 주세요." : "검색하거나 아래에 친구 코드를 입력해 보세요."} />}
      <section className="code-card"><h2 className="section-heading">친구 추가 코드로 연결</h2><form className="invite-code-form" onSubmit={async (event) => { event.preventDefault(); if (await requestFriend(code)) setCode(""); }}><input value={code} onChange={(event) => setCode(event.target.value)} maxLength={100} placeholder="친구 코드를 입력해 주세요" aria-label="친구 추가 코드" /><button type="submit" className="btn primary" disabled={!code.trim() || !!busy}>추가</button></form></section>
      <section className="code-card"><h2 className="section-heading">내 친구 코드</h2><div className="code-value"><code>{state.profile.friendCode}</code><button type="button" className="icon-btn" onClick={copyCode} aria-label="내 친구 코드 복사"><Copy size={17} /></button></div><p className="friend-bio">{guest ? "체험용 코드예요. 로그인하면 나만의 코드가 생겨요." : "친구에게 코드를 알려주고 서로의 방에 놀러가 보세요."}</p></section>
      <p className="friend-bio">친구 요청을 수락하면 서로의 방과 음악을 볼 수 있어요.</p>
    </div>
  </section>;
}
