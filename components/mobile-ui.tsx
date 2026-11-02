"use client";

import Link from "./app-link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Bell, ChevronRight, House, LoaderCircle, MoreHorizontal, Music2, Users } from "lucide-react";
import { useApp } from "./app-provider";
import { AlbumArt } from "./album-art";
import type { RoomConfig, Track } from "@/lib/types";

export function trackPath(id:string,from="/playlist") { return `/track/${encodeURIComponent(id)}?from=${encodeURIComponent(from)}`; }
export function safeReturn(value:string|null,fallback="/playlist") {return value&&/^\/(home|homedeco|avatar|playlist|search|notifications|friends|more|profile|wall)(\/|\?|$)/.test(value)&&!value.includes("\\")?value:fallback;}

export function MobileShell({children}:{children:ReactNode}) {
  const {ready,user,state,authError}=useApp();const pathname=usePathname();
  const loginPage=pathname==="/login";
  useEffect(()=>{
    if(!ready||authError)return;
    if(!user&&!loginPage)window.location.replace("/login");
    else if(user&&loginPage)window.location.replace("/home");
  },[ready,user,loginPage,authError]);
  const allowed=ready&&!authError&&(loginPage?!user:!!user);
  const hasNav=allowed&&!!user&&["/home","/friends","/notifications","/more"].includes(pathname);
  const unread=user?state.notifications.filter(n=>!n.read).length:0;
  return <div className="mobile-app"><main id="main-content" className={`mobile-screen ${hasNav?"has-nav":""}`} key={pathname}>
    {authError?<div className="empty-state" role="alert"><h2>연결을 확인해 주세요</h2><p>{authError}</p><button type="button" className="btn primary" onClick={()=>window.location.reload()}>다시 시도</button></div>:allowed?children:<div className="loading-state" role="status"><LoaderCircle size={24}/><span>{ready?"화면을 이동하고 있어요.":"로그인 상태를 확인하고 있어요."}</span></div>}
  </main>{hasNav&&<nav className="bottom-nav" aria-label="주요 메뉴">{[{href:"/home",label:"홈",icon:House},{href:"/friends",label:"친구",icon:Users},{href:"/notifications",label:"알림",icon:Bell},{href:"/more",label:"더보기",icon:MoreHorizontal}].map(item=><Link key={item.href} href={item.href} className={pathname===item.href?"active":""} aria-current={pathname===item.href?"page":undefined}><span className="nav-icon-wrap"><item.icon size={22} strokeWidth={1.7}/>{item.href==="/notifications"&&unread>0&&<i className="nav-dot" aria-label={`읽지 않은 알림 ${unread}개`}/>}</span><span>{item.label}</span></Link>)}</nav>}</div>;
}

export function ScreenHeader({title,backHref,action,onBack}:{title:string;backHref?:string;action?:ReactNode;onBack?:()=>void}) {
  return <header className="screen-header">{onBack||backHref?<div className="header-navigation">{onBack?<button className="icon-btn header-back" onClick={onBack} aria-label="뒤로"><ArrowLeft size={20}/></button>:<Link href={backHref!} className="icon-btn header-back" aria-label="뒤로"><ArrowLeft size={20}/></Link>}<Link href="/home" className="icon-btn header-home" aria-label="홈으로"><House size={20}/></Link></div>:<span className="header-back"/>}<h1 className="header-title">{title}</h1><div className="header-action">{action}</div></header>;
}

export function Avatar({color="#eee3d4",size=44,className="",room}:{color?:string;size?:number;className?:string;room?:Partial<RoomConfig>}) {
  return <span className={`avatar ${className}`} style={{width:size,height:size,background:color}}><svg viewBox="0 0 80 80" aria-hidden="true"><path d="M24 82V65q0-13 16-13t16 13v17" fill="#fbfaf5" stroke="#64564b" strokeWidth="1.7"/><circle cx="40" cy="33" r="22" fill={room?.head||"#fffdf7"} stroke="#64564b" strokeWidth="1.7"/><circle cx="46" cy="34" r="1.5" fill="#64564b"/><circle cx="53" cy="34" r="1.5" fill="#64564b"/>{room?.accessory==="hat"?<path d="M14 27q6-23 26-23t26 23l-5 5H19Z" fill="#b6a58a" stroke="#64564b" strokeWidth="1.7"/>:room?.accessory==="headphones"?<path d="M16 33c0-31 48-31 48 0M16 30v13m48-13v13" fill="none" stroke="#8b7b64" strokeWidth="4" strokeLinecap="round"/>:null}</svg></span>;
}

export function Cover({track,className=""}:{track:Track;className?:string}) {
  const [failed,setFailed]=useState(false);useEffect(()=>setFailed(false),[track.id]);
  return <span className={`cover ${className}`}>{track.artwork&&!failed?<img src={track.artwork} alt={`${track.album} 앨범 커버`} loading="lazy" onError={()=>setFailed(true)}/>:<AlbumArt seed={track.seed} title={track.album}/>}</span>;
}

export function TrackRow({track,index,action,from="/playlist",onSelect}:{track:Track;index?:number;action?:ReactNode;from?:string;onSelect?:()=>void}) {
  const {cacheTracks}=useApp();const href=trackPath(track.id,from);
  const copy=<><strong className="track-title">{track.title}</strong><span className="track-artist">{track.artist}</span></>;
  return <div className={`track-row ${index===undefined?"no-index":""}`}>{index!==undefined&&<span className="track-index">{index+1}</span>}{onSelect?<><button className="track-cover" onClick={onSelect} aria-label={`${track.title} 선택`}><Cover track={track}/></button><button className="track-info" onClick={onSelect}>{copy}</button></>:<><Link href={href} className="track-cover" onClick={()=>cacheTracks([track])} aria-label={`${track.title} 상세`}><Cover track={track}/></Link><Link href={href} className="track-info" onClick={()=>cacheTracks([track])}>{copy}</Link></>}<div className="track-action">{action||<Link href={href} className="icon-btn" onClick={()=>cacheTracks([track])} aria-label={`${track.title} 상세`}><ChevronRight size={17}/></Link>}</div></div>;
}

export function EmptyState({title,body,children}:{title:string;body?:string;children?:ReactNode}) {return <div className="empty-state"><span className="empty-icon"><Music2 size={25}/></span><h2>{title}</h2>{body&&<p>{body}</p>}{children}</div>;}

export function CoverStrip({tracks,from}:{tracks:Track[];from:string}) {const {cacheTracks}=useApp();return <div className="cover-strip">{tracks.map(track=><Link href={trackPath(track.id,from)} key={track.id} onClick={()=>cacheTracks([track])}><Cover track={track}/><span>{track.title}</span></Link>)}</div>;}

export function FeaturedBar({from="/playlist"}:{from?:string}) {const {state}=useApp();const track=state.tracks.find(t=>t.id===state.featuredId);return track?<Link className="mini-player" href={trackPath(track.id,from)}><Cover track={track}/><span className="mini-player-info"><strong>{track.title}</strong><span>{track.artist}</span></span><Music2 size={17}/><ChevronRight size={16}/></Link>:null;}
