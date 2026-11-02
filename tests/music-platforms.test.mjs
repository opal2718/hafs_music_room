import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const code = ts.transpileModule(readFileSync(new URL("../lib/music-platforms.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { musicPlatformLink, isMobileMusicClient } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
const track = { id: "apple:123", title: "Love / 노래?", artist: "백예린 & Artist", album: "", seed: 1, url: "https://music.apple.com/kr/song/example/123" };
const query = `${track.artist} ${track.title}`;

test("mobile Melon keeps the query on the actual mobile search route", () => {
  const url = new URL(musicPlatformLink(track, "melon", { mobile: true }).href);
  assert.equal(url.origin, "https://search.melon.com");
  assert.equal(url.pathname, "/search/searchMcom.htm");
  assert.equal(url.searchParams.get("s"), query);
  assert.equal(new URL(musicPlatformLink(track, "melon").href).hostname, "www.melon.com");
});
test("mobile Genie avoids the PC search redirect and clearly identifies web search", () => {
  const link = musicPlatformLink(track, "genie", { mobile: true });
  const url = new URL(link.href);
  assert.equal(url.hostname, "www.google.com");
  assert.equal(url.searchParams.get("q"), `site:genie.co.kr/detail/songInfo ${query}`);
  assert.match(link.hint, /Google/);
  assert.equal(new URL(musicPlatformLink(track, "genie").href).hostname, "www.genie.co.kr");
});
test("YouTube Music retains its preference and offers an account-independent search fallback", () => {
  const link = musicPlatformLink(track, "youtube-music", { mobile: true });
  assert.equal(new URL(link.href).hostname, "music.youtube.com");
  assert.equal(new URL(link.fallback.href).searchParams.get("search_query"), query);
  assert.match(link.hint, /로그인/);
});
test("Spotify search preserves encoded artist and title, and Bugs search still works", () => {
  assert.equal(decodeURIComponent(new URL(musicPlatformLink(track, "spotify", { mobile: true }).href).pathname.slice(8)), query);
  assert.equal(new URL(musicPlatformLink(track, "bugs", { mobile: true }).href).searchParams.get("q"), query);
});
test("Apple track links remain direct and untrusted URLs fall back to safe search", () => {
  assert.equal(musicPlatformLink(track, "apple", { mobile: true }).href, track.url);
  for (const url of ["javascript:alert(1)", "https://evil.example/song", "https://user:pass@music.apple.com/track"]) {
    const link = musicPlatformLink({ ...track, url }, "apple");
    assert.equal(link.isSearch, true);
    assert.equal(new URL(link.href).hostname, "music.apple.com");
  }
});
test("iPhone, Android, and iPad desktop user agents use mobile routes; Macs keep desktop routes", () => {
  for (const userAgent of ["Mozilla/5.0 (iPhone)", "Mozilla/5.0 (Linux; Android 14)", "Mozilla/5.0 (iPad)"]) assert.equal(isMobileMusicClient({ userAgent, platform: "", maxTouchPoints: 1 }), true);
  assert.equal(isMobileMusicClient({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 5 }), true);
  assert.equal(isMobileMusicClient({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 0 }), false);
});
