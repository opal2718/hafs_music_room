import type { AppState, Friend, Track } from "./types";
import { DEFAULT_ROOM } from "./types";

const sample = (id: string, title: string, artist: string, album: string, seed: number): Track => ({ id, title, artist, album, seed, url: `https://music.apple.com/kr/search?term=${encodeURIComponent(`${artist} ${title}`)}` });
export const DEMO_TRACKS: Track[] = [
  sample("demo-1", "Paranoid Android", "Radiohead", "OK Computer", 1),
  sample("demo-2", "Space Song", "Beach House", "Depression Cherry", 2),
  sample("demo-3", "Sunset", "The xx", "Coexist", 3),
  sample("demo-4", "New Person, Same Old Mistakes", "Tame Impala", "Currents", 4),
  sample("demo-5", "Just Like Heaven", "The Cure", "Kiss Me, Kiss Me, Kiss Me", 5),
  sample("demo-6", "Cigarette Daydreams", "Cage The Elephant", "Melophobia", 6),
  sample("demo-7", "Dreams", "Fleetwood Mac", "Rumours", 7),
  sample("demo-8", "American Dream", "LCD Soundsystem", "american dream", 8),
  sample("demo-9", "Fade Into You", "Mazzy Star", "So Tonight That I Might See", 9),
  sample("demo-10", "Karma Police", "Radiohead", "OK Computer", 10),
];
export const DEMO_FRIENDS: Friend[] = [
  {id:"demo-jimin", name:"지민",handle:"jimin.room",bio:"낮에는 커피, 밤에는 인디 음악 ☕",avatarColor:"#e9d6c8",room:{...DEFAULT_ROOM,wall:"sage",rug:"sage",poster:"nature"},tracks:[DEMO_TRACKS[1],DEMO_TRACKS[8],DEMO_TRACKS[6]],featuredId:"demo-2",online:true},
  {id:"demo-seoyeon",name:"서연",handle:"seoyeon.wav",bio:"좋아하는 노래를 천천히 모으는 중",avatarColor:"#dcd8c7",room:{...DEFAULT_ROOM,wall:"blush",rug:"blush",accessory:"hat"},tracks:[DEMO_TRACKS[4],DEMO_TRACKS[2],DEMO_TRACKS[0]],featuredId:"demo-5",online:true},
  {id:"demo-eunwoo",name:"은우",handle:"eunwoo.zip",bio:"조용한 방에 오래 남는 멜로디",avatarColor:"#ded7e5",room:{...DEFAULT_ROOM,floor:"walnut",poster:"jazz"},tracks:[DEMO_TRACKS[5],DEMO_TRACKS[7],DEMO_TRACKS[9]],featuredId:"demo-6",online:false},
];
export function createDemoState(): AppState {
  return {version:0,profile:{id:"demo-me",handle:"my.little.room",name:"서우",bio:"좋아하는 음악이 있는 곳, 나의 작은 방.",avatarColor:"#e8dbca",friendCode:"MYROOM-DEMO"},room:{...DEFAULT_ROOM},tracks:DEMO_TRACKS.slice(0,8),featuredId:"demo-2",settings:{privateRoom:false,showOnline:false},friends:DEMO_FRIENDS,requests:[{id:"demo-request",name:"수빈",handle:"soobin.music",avatarColor:"#e6d1c6",direction:"incoming"}],notifications:[{id:"demo-notice-1",type:"recommendation",actorName:"지민",actorId:"demo-jimin",track:DEMO_TRACKS[8],read:false,createdAt:"2026-10-29T20:50:00Z"},{id:"demo-notice-2",type:"request",actorName:"수빈",actorId:"demo-soobin",requestId:"demo-request",read:false,createdAt:"2026-10-29T20:30:00Z"},{id:"demo-notice-3",type:"featured",actorName:"서연",actorId:"demo-seoyeon",track:DEMO_TRACKS[4],read:true,createdAt:"2026-10-29T19:00:00Z"}]};
}
