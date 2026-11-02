import type { MusicPlatform, Track } from "./types";

export const MUSIC_PLATFORMS: { id: MusicPlatform; name: string }[] = [
  { id: "apple", name: "Apple Music" },
  { id: "spotify", name: "Spotify" },
  { id: "youtube-music", name: "YouTube Music" },
  { id: "melon", name: "멜론" },
  { id: "genie", name: "지니뮤직" },
  { id: "bugs", name: "벅스" },
];

type MusicLink = {
  name: string;
  href: string;
  label: string;
  isSearch: boolean;
  hint?: string;
  fallback?: { label: string; href: string };
};

export function isMobileMusicClient(client: Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints">): boolean {
  return /Android|iPhone|iPad|iPod/i.test(client.userAgent) || (client.platform === "MacIntel" && client.maxTouchPoints > 1);
}

export function musicSearchText(track: Pick<Track, "artist" | "title">): string {
  return `${track.artist} ${track.title}`.trim();
}

export function musicPlatformLink(track: Track, preference?: MusicPlatform, options: { mobile?: boolean } = {}): MusicLink {
  const platform = MUSIC_PLATFORMS.find(item => item.id === preference) ?? MUSIC_PLATFORMS[0];
  const text = musicSearchText(track);
  const query = encodeURIComponent(text);
  const searches: Record<MusicPlatform, string> = {
    apple: `https://music.apple.com/kr/search?term=${query}`,
    spotify: `https://open.spotify.com/search/${query}`,
    "youtube-music": `https://music.youtube.com/search?q=${query}`,
    // Melon's PC search redirects to an error page on phones. Use its own mobile search form's route.
    melon: options.mobile ? `https://search.melon.com/search/searchMcom.htm?s=${query}&kkoSpl=Y` : `https://www.melon.com/search/total/index.htm?q=${query}`,
    genie: `https://www.genie.co.kr/search/searchMain?query=${query}`,
    bugs: `https://music.bugs.co.kr/search/integrated?q=${query}`,
  };
  if (platform.id === "apple" && track.url) {
    try {
      const url = new URL(track.url);
      if (url.protocol === "https:" && !url.username && !url.password && ["music.apple.com", "itunes.apple.com"].includes(url.hostname)) {
        return { name: platform.name, href: url.href, label: `${platform.name}에서 듣기`, isSearch: false };
      }
    } catch { /* Use the platform search if the saved URL is invalid. */ }
  }
  // Genie's PC search loses the search route on phones; its mobile web has no searchable catalog UI.
  if (platform.id === "genie" && options.mobile) {
    return {
      name: platform.name,
      href: `https://www.google.com/search?q=${encodeURIComponent(`site:genie.co.kr/detail/songInfo ${text}`)}`,
      label: "지니뮤직 곡 찾기",
      isSearch: true,
      hint: "모바일에서는 지니 곡 페이지를 Google에서 검색해요.",
    };
  }
  return {
    name: platform.name,
    href: searches[platform.id],
    label: `${platform.name}에서 찾기`,
    isSearch: true,
    hint: platform.id === "youtube-music"
      ? "YouTube Music에서 검색해요. 로그인·구독 안내가 나오면 아래 YouTube 검색을 이용해 주세요."
      : `${platform.name}에서 이 곡의 검색 결과를 열어요.`,
    fallback: platform.id === "youtube-music" ? { label: "YouTube에서 검색", href: `https://www.youtube.com/results?search_query=${query}` } : undefined,
  };
}
