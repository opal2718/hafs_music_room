"use client";

import Link, { useAppNavigation } from "./app-link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Check, Info, LoaderCircle, Plus, Search, X } from "lucide-react";
import { useApp } from "./app-provider";
import { EmptyState, ScreenHeader, TrackRow } from "./mobile-ui";
import { DEMO_TRACKS } from "@/lib/demo";
import type { Track } from "@/lib/types";

function SongPicker({recipientId}:{recipientId?:string}) {
  const {state,mutate,cacheTracks,busy,guest}=useApp();const router=useAppNavigation();
  const friend=state.friends.find(f=>f.id===recipientId);
  const [query,setQuery]=useState("");const [tracks,setTracks]=useState<Track[]>([]);const [loading,setLoading]=useState(false);const [error,setError]=useState("");
  const [tab,setTab]=useState(recipientId?"playlist":"suggested");const [choice,setChoice]=useState<Track|null>(null);const [recent,setRecent]=useState<Track[]>([]);
  const [retry,setRetry]=useState(0);const key=useRef<string|null>(null);
  const back=recipientId?`/friends/${encodeURIComponent(recipientId)}`:"/playlist";
  useEffect(()=>{key.current=null;},[choice?.id,recipientId]);
  useEffect(()=>{
    if(query.trim().length<2){setTracks([]);setLoading(false);setError("");return;}
    const controller=new AbortController();let live=true;setLoading(true);setError("");
    const timer=setTimeout(async()=>{try{const response=await fetch(`/api/search?q=${encodeURIComponent(query.trim())}`,{signal:controller.signal});const data=await response.json() as {tracks?:Track[];error?:string};if(!response.ok)throw new Error(data.error||"검색을 불러올 수 없어요.");if(live){setTracks(data.tracks||[]);cacheTracks(data.tracks||[]);}}catch(e){if(live&&!controller.signal.aborted){setTracks([]);setError(e instanceof Error?e.message:"검색을 불러올 수 없어요.");}}finally{if(live)setLoading(false);}},300);
    return()=>{live=false;clearTimeout(timer);controller.abort();};
  },[query,retry,cacheTracks]);
  async function choose(track:Track){
    setRecent(list=>[track,...list.filter(t=>t.id!==track.id)].slice(0,12));
    if(recipientId){setChoice(track);return;}
    await mutate("playlist/add",{track},s=>({...s,tracks:s.tracks.some(t=>t.id===track.id)?s.tracks:[...s.tracks,track]}),"플레이리스트에 추가했어요.");
  }
  async function send(){if(!choice||!friend)return;key.current??=crypto.randomUUID();if(await mutate("recommend",{recipientId:friend.id,track:choice,idempotencyKey:key.current},s=>s,guest?"음악 추천을 체험했어요.":`${friend.name}에게 음악을 추천했어요.`)){key.current=null;router.push(back);}}
  const list=query.trim()?tracks:tab==="playlist"?state.tracks:tab==="recent"?recent:DEMO_TRACKS.slice(0,8);
  if(recipientId&&!friend)return <><ScreenHeader title="음악 추천하기" backHref="/friends"/><EmptyState title="지금은 추천할 수 없는 친구예요" body="친구 목록에서 연결 상태를 확인해 주세요."><Link href="/friends" className="btn secondary">친구 목록</Link></EmptyState></>;
  return <><ScreenHeader title={recipientId?"음악 추천하기":"노래 검색"} backHref={back} action={<Link className="icon-btn" href={back} aria-label="닫기"><X size={20}/></Link>}/><div className="screen-body search-screen"><label className="search-box"><Search size={17}/><input autoComplete="off" value={query} onChange={e=>setQuery(e.target.value)} placeholder="곡명, 아티스트, 앨범명을 검색해보세요" aria-label="노래 검색"/>{query&&<button className="icon-btn" onClick={()=>setQuery("")} aria-label="검색어 지우기"><X size={15}/></button>}</label>{recipientId&&<p className="subtle">{friend?.name}에게 추천할 음악 한 곡을 골라주세요.</p>}{!query&&<><div className="pill-tabs">{[{key:"suggested",label:"추천"},{key:"recent",label:"최근 검색"},{key:"playlist",label:"내 플레이리스트"}].map(item=><button key={item.key} className={`pill ${tab===item.key?"active":""}`} onClick={()=>setTab(item.key)}>{item.label}</button>)}</div>{tab==="suggested"&&<><h2 className="section-label">추천 검색어</h2><div className="chip-list">{["radiohead","beach house","the xx","wave to earth","백예린","잔나비"].map(term=><button key={term} className="chip" onClick={()=>setQuery(term)}>{term}</button>)}</div></>}</>}{loading?<div className="loading-state"><LoaderCircle size={23}/><span>음악을 찾고 있어요.</span></div>:error?<EmptyState title="검색을 불러오지 못했어요" body={error}><button className="btn secondary" onClick={()=>setRetry(n=>n+1)}>다시 검색</button></EmptyState>:list.length?<div className="search-results track-list">{list.map(track=>{const added=state.tracks.some(t=>t.id===track.id);return <TrackRow key={track.id} track={track} from={recipientId?`/friends/${encodeURIComponent(recipientId)}/recommend`:"/search"} onSelect={recipientId?()=>choose(track):undefined} action={<button className="icon-btn add-track" disabled={!!busy||(!recipientId&&added)} aria-label={`${track.title} ${recipientId?choice?.id===track.id?"선택됨":"선택":added?"추가됨":"추가"}`} onClick={()=>choose(track)}>{recipientId?choice?.id===track.id?<Check size={17}/>:<Plus size={17}/>:added?<Check size={17}/>:<Plus size={17}/>}</button>}/>;})}</div>:<EmptyState title={query?query.length<2?"두 글자 이상 입력해 주세요":"검색 결과가 없어요":tab==="recent"?"최근 고른 곡이 없어요":"저장한 음악이 없어요"} body="다른 검색어로 음악을 찾아보세요."/>}<p className="guest-hint"><Info size={12}/>실시간 검색은 Apple 제공 · 국가·지역에 따라 이용이 제한될 수 있어요.</p></div><div className="screen-actions">{recipientId?<><Link className="btn secondary" href={back}>취소</Link><button className="btn primary" disabled={!choice||!!busy} onClick={send}>추천 보내기</button></>:<Link href="/playlist" className="btn secondary wide">닫기</Link>}</div></>;
}

export function SearchScreen(){return <SongPicker/>;}
export function RecommendScreen(){const {id}=useParams<{id:string}>();return <SongPicker recipientId={id}/>;}
