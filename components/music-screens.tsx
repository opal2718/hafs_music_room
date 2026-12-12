"use client";

import Link, { useAppNavigation } from "./app-link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Check, Info, LoaderCircle, Plus, Search, X } from "lucide-react";
import { useApp } from "./app-provider";
import { EmptyState, ScreenHeader, TrackRow } from "./mobile-ui";
import { searchMusic } from "@/lib/music-client";
import type { Track } from "@/lib/types";

function SongPicker({recipientId}:{recipientId?:string}) {
  const {state,mutate,cacheTracks,busy}=useApp();const router=useAppNavigation();
  const friend=state.friends.find(f=>f.id===recipientId);
  const [query,setQuery]=useState("");const [tracks,setTracks]=useState<Track[]>([]);const [loading,setLoading]=useState(false);const [error,setError]=useState("");
  const [tab,setTab]=useState(recipientId?"playlist":"suggested");const [choice,setChoice]=useState<Track|null>(null);const [recent,setRecent]=useState<Track[]>([]);
  const [anonymous,setAnonymous]=useState(false);
  const [submittedQuery,setSubmittedQuery]=useState("");
  const [retry,setRetry]=useState(0);const key=useRef<string|null>(null);
  const activeSearch=useRef<AbortController|null>(null);
  const composing=useRef(false);
  const cooldownDeadline=useRef(0);
  const [cooldownUntil,setCooldownUntil]=useState(0);
  const [cooldownSeconds,setCooldownSeconds]=useState(0);
  const back=recipientId?`/friends/${encodeURIComponent(recipientId)}`:"/playlist";
  useEffect(()=>{key.current=null;},[choice?.id,recipientId,anonymous]);
  useEffect(()=>{
    if(!cooldownUntil)return;
    const update=()=>{
      const remaining=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000));
      setCooldownSeconds(remaining);
      if(!remaining){cooldownDeadline.current=0;setCooldownUntil(0);}
    };
    update();
    const timer=setInterval(update,1000);
    return()=>clearInterval(timer);
  },[cooldownUntil]);
  function changeQuery(value:string) {
    activeSearch.current?.abort();
    setQuery(value);
    setSubmittedQuery("");
    setTracks([]);
    setLoading(false);
    setError("");
  }
  function submitSearch(value:string) {
    if(composing.current||Date.now()<cooldownDeadline.current)return;
    const term=value.trim();
    if(term.length<2)return;
    activeSearch.current?.abort();
    setQuery(term);
    setSubmittedQuery(term);
    setRetry(n=>n+1);
  }
  useEffect(()=>{
    if(submittedQuery.length<2)return;
    const controller=new AbortController();activeSearch.current=controller;
    let live=true;setLoading(true);setError("");
    void(async()=>{
      try {
        const results=await searchMusic(submittedQuery,controller.signal);
        if(live&&!controller.signal.aborted){setTracks(results);cacheTracks(results);}
      } catch(e) {
        if(live&&!controller.signal.aborted){
          const retryAfter=(e as {retryAfterSeconds?:unknown}|null)?.retryAfterSeconds;
          if(typeof retryAfter==="number"&&Number.isFinite(retryAfter)&&retryAfter>0){
            const deadline=Math.max(cooldownDeadline.current,Date.now()+Math.ceil(retryAfter)*1000);
            cooldownDeadline.current=deadline;
            setCooldownUntil(deadline);
            setCooldownSeconds(Math.max(1,Math.ceil((deadline-Date.now())/1000)));
          }
          setTracks([]);setError(e instanceof Error?e.message:"검색을 불러올 수 없어요.");
        }
      } finally {
        if(live&&!controller.signal.aborted)setLoading(false);
      }
    })();
    return()=>{live=false;controller.abort();if(activeSearch.current===controller)activeSearch.current=null;};
  },[submittedQuery,retry,cacheTracks]);
  async function choose(track:Track){
    setRecent(list=>[track,...list.filter(t=>t.id!==track.id)].slice(0,12));
    if(recipientId){setChoice(track);return;}
    await mutate("playlist/add", {track}, "플레이리스트에 추가했어요.");
  }
  async function send(){if(!choice||!friend)return;key.current??=crypto.randomUUID();if(await mutate("recommend", {recipientId:friend.id,track:choice,anonymous,idempotencyKey:key.current}, `${friend.name}에게 ${anonymous?"익명으로 ":""}음악을 추천했어요.`)){key.current=null;router.push(back);}}
  const list=query.trim()?tracks:tab==="playlist"?state.tracks:tab==="recent"?recent:[];
  if(recipientId&&!friend)return <><ScreenHeader title="음악 추천하기" backHref="/friends"/><EmptyState title="지금은 추천할 수 없는 친구예요" body="친구 목록에서 연결 상태를 확인해 주세요."><Link href="/friends" className="btn secondary">친구 목록</Link></EmptyState></>;
  return <><ScreenHeader title={recipientId?"음악 추천하기":"노래 검색"} backHref={back} action={<Link className="icon-btn" href={back} aria-label="닫기"><X size={20}/></Link>}/><div className={`screen-body search-screen ${recipientId?"recommend-search-screen":""}`}><form className="search-box" role="search" onSubmit={event=>{event.preventDefault();if(!composing.current)submitSearch(query);}}><Search size={17}/><input autoComplete="off" enterKeyHint="search" value={query} onChange={event=>changeQuery(event.target.value)} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}} onKeyDown={event=>{if(event.key==="Enter"&&(composing.current||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229))event.preventDefault();}} placeholder="곡명, 아티스트, 앨범명을 검색해보세요" aria-label="노래 검색"/>{query&&<button type="button" className="icon-btn" onClick={()=>changeQuery("")} aria-label="검색어 지우기"><X size={15}/></button>}<button type="submit" disabled={query.trim().length<2||loading||cooldownSeconds>0} style={{flexShrink:0,fontWeight:600,color:"#76513b",padding:"4px 8px"}}>검색</button></form>{cooldownSeconds>0&&<p className="subtle" role="status" style={{marginTop:8}}>검색 요청이 많아요. {cooldownSeconds}초 후 다시 검색해 주세요.</p>}{recipientId&&<p className="subtle">{friend?.name}에게 추천할 음악 한 곡을 골라주세요.</p>}{!query&&<><div className="pill-tabs">{[{key:"suggested",label:"추천"},{key:"recent",label:"최근 검색"},{key:"playlist",label:"내 플레이리스트"}].map(item=><button key={item.key} className={`pill ${tab===item.key?"active":""}`} onClick={()=>setTab(item.key)}>{item.label}</button>)}</div>{tab==="suggested"&&<><h2 className="section-label">추천 검색어</h2><div className="chip-list">{["radiohead","beach house","the xx","wave to earth","백예린","잔나비"].map(term=><button key={term} type="button" className="chip" disabled={cooldownSeconds>0} onClick={()=>submitSearch(term)}>{term}</button>)}</div></>}</>}{loading?<div className="loading-state"><LoaderCircle size={23}/><span>음악을 찾고 있어요.</span></div>:error?<EmptyState title="검색을 불러오지 못했어요" body={error}><button type="button" className="btn secondary" disabled={cooldownSeconds>0} onClick={()=>submitSearch(query)}>다시 검색</button></EmptyState>:list.length?<div className="search-results track-list">{list.map(track=>{const added=state.tracks.some(t=>t.id===track.id);return <TrackRow key={track.id} track={track} from={recipientId?`/friends/${encodeURIComponent(recipientId)}/recommend`:"/search"} onSelect={recipientId?()=>choose(track):undefined} action={<button className="icon-btn add-track" disabled={!!busy||(!recipientId&&added)} aria-label={`${track.title} ${recipientId?choice?.id===track.id?"선택됨":"선택":added?"추가됨":"추가"}`} onClick={()=>choose(track)}>{recipientId?choice?.id===track.id?<Check size={17}/>:<Plus size={17}/>:added?<Check size={17}/>:<Plus size={17}/>}</button>}/>;})}</div>:<EmptyState title={query.trim()?query.trim().length<2?"두 글자 이상 입력해 주세요":!submittedQuery?"검색 버튼을 눌러 음악을 찾아보세요":"검색 결과가 없어요":tab==="recent"?"최근 고른 곡이 없어요":tab==="suggested"?"좋아하는 음악을 검색해 보세요":"저장한 음악이 없어요"} body={query.trim()&&!submittedQuery?"검색어를 입력한 뒤 검색 버튼이나 키보드의 검색을 눌러주세요.":"다른 검색어로 음악을 찾아보세요."}/>}<p className="guest-hint"><Info size={12}/>실시간 검색은 Apple 제공 · 국가·지역에 따라 이용이 제한될 수 있어요.</p></div><div className={`screen-actions ${recipientId?"recommend-actions":""}`}>{recipientId?<><label className="recommend-anonymous"><input type="checkbox" checked={anonymous} disabled={!!busy} onChange={event=>setAnonymous(event.target.checked)} aria-describedby="recommend-anonymous-help"/><span><strong>익명으로 보내기</strong><small id="recommend-anonymous-help">받는 친구에게 내 이름과 프로필을 숨겨요.</small></span></label><Link className="btn secondary" href={back}>취소</Link><button className="btn primary" disabled={!choice||!!busy} onClick={send}>추천 보내기</button></>:<Link href="/playlist" className="btn secondary wide">닫기</Link>}</div></>;
}

export function SearchScreen(){return <SongPicker/>;}
export function RecommendScreen(){const {id}=useParams<{id:string}>();return <SongPicker recipientId={id}/>;}
