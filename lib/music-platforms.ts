import type { MusicPlatform, Track } from "./types";

export const MUSIC_PLATFORMS: { id: MusicPlatform; name: string }[] = [
  { id: "apple", name: "Apple Music" },
  { id: "spotify", name: "Spotify" },
  { id: "youtube-music", name: "YouTube Music" },
  { id: "melon", name: "멜론" },
  { id: "genie", name: "지니뮤직" },
  { id: "bugs", name: "벅스" },
];

export function musicPlatformLink(track: Track, preference?: MusicPlatform) {
  const platform = MUSIC_PLATFORMS.find(item => item.id === preference) ?? MUSIC_PLATFORMS[0];
  const query = encodeURIComponent(`${track.artist} ${track.title}`.trim());
  const searches: Record<MusicPlatform, string> = {
    apple: `https://music.apple.com/kr/search?term=${query}`,
    spotify: `https://open.spotify.com/search/${query}`,
    "youtube-music": `https://music.youtube.com/search?q=${query}`,
    melon: `https://www.melon.com/search/total/index.htm?q=${query}`,
    genie: `https://www.genie.co.kr/search/searchMain?query=${query}`,
    bugs: `https://music.bugs.co.kr/search/integrated?q=${query}`,
  };
  // The catalog only supplies a direct Apple track link. Other services need a search.
  if (platform.id === "apple" && track.url) {
    try {
      const url = new URL(track.url);
      if (url.protocol === "https:" && !url.username && !url.password && ["music.apple.com", "itunes.apple.com"].includes(url.hostname)) {
        return { name: platform.name, href: url.href, isSearch: false };
      }
    } catch { /* Use the platform search if the saved URL is invalid. */ }
  }
  return { name: platform.name, href: searches[platform.id], isSearch: true };
}
