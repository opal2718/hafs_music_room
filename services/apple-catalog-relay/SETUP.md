# Apple 음악 검색 중계 서버 — 선택 사항

Cloudflare 앱과 DB는 그대로 두고 음악 검색 요청만 별도 Vercel Node 함수에서 보냅니다. Apple 개발자 계정이나 음악 API 키는 쓰지 않습니다. **Vercel에서도 Apple의 429 제한이 발생할 수 있어, 새 호스팅만으로 해결을 보장하지 않습니다.**

설정을 마치기 전에는 브라우저가 Apple에 직접 연결하는 현재 방식이 유지됩니다. 현재 앱의 배포 기본값은 `CATALOG_TRANSPORT=browser`이며 Vercel을 사용하지 않습니다. 중계를 사용하려면 Cloudflare의 `CATALOG_TRANSPORT`를 `relay`로 설정하고 아래 두 환경 변수를 모두 등록해야 합니다. 이 준비물은 아직 실제 Vercel 배포로 검증되지 않았습니다.

## 1. Vercel 프로젝트 준비

1. Vercel에 로그인하고 **Add New → Project**에서 `opal2718/hafs_music_room` 저장소를 가져옵니다.
2. 기존 Cloudflare 프로젝트와 구분할 프로젝트 이름을 정합니다.
3. **Root Directory**를 정확히 `services/apple-catalog-relay`로 설정합니다. 저장소 루트를 선택하면 안 됩니다.
4. **Framework Preset: Other**, **Node.js Version: 22.x**로 둡니다. Build Command와 Output Directory는 비워 두고, Install Command도 기본값으로 둡니다. 이 폴더에는 외부 패키지가 없습니다.
5. 개인 비상업 용도라면 Vercel의 [Hobby 플랜 조건과 사용 한도](https://vercel.com/docs/plans/hobby)를 확인합니다. 유료 업그레이드나 유료 추가 기능은 필요하지 않습니다.

## 2. 두 서버만 공유하는 비밀값 등록

비밀번호 관리자의 난수 생성 기능으로 **공백 없는 32자 이상** 값을 직접 만드세요. 64자리 무작위 영문·숫자 값이면 충분합니다. 이 값은 채팅, GitHub, URL, 브라우저 코드에 붙여 넣지 마세요. 본인이 보관하고 두 서비스의 설정 화면에만 입력합니다.

1. Vercel 프로젝트 **Settings → Environment Variables**에 `CATALOG_RELAY_SECRET`을 추가합니다. **Production** 환경을 선택하고 **Type: Secret**으로 저장합니다. 이전 화면에서는 **Sensitive**를 켭니다.
2. 처음 배포하거나, 값을 나중에 추가했다면 **Redeploy**합니다. Vercel 환경 변수 변경은 새 배포부터 적용됩니다.
3. 배포 후 `https://선택한프로젝트.vercel.app/api/catalog` 주소를 복사합니다. `/api/catalog`까지 포함해야 합니다.
4. Cloudflare **Workers & Pages → hafs-music-room → Settings → Variables and Secrets → Add**에서 다음을 설정합니다.

| 이름 | 종류 | 값 |
| --- | --- | --- |
| `CATALOG_RELAY_URL` | Text | 위의 Vercel HTTPS 주소, `/api/catalog` 포함 |
| `CATALOG_RELAY_SECRET` | Secret | Vercel에 입력한 것과 동일한 비밀값 |

5. Cloudflare 변경을 **Deploy**합니다. 앱의 중계 연결 코드도 배포된 상태여야 합니다. 기존 Google 로그인 설정과 D1 DB 설정은 이 서버에 복사하지 않습니다.

`CATALOG_TRANSPORT=browser`가 아닌 상태에서 두 값이 모두 준비되면 앱의 세션 확인 응답(`/api/session`)은 `catalogTransport: "relay"`를 전달합니다. 이때 검색 경로는 **브라우저 → 앱의 API → Vercel → Apple**이며, 중계 오류가 나도 브라우저 JSONP로 다시 시도하지 않습니다. Cloudflare는 Vercel만 호출하고 Apple에 직접 검색 요청을 보내지 않습니다. URL이나 비밀값 중 하나라도 없으면 브라우저 직접 검색 방식이 유지됩니다.

Vercel의 Production 도메인이 별도 Vercel 로그인 보호를 요구한다면 Cloudflare 서버 호출도 차단됩니다. **Settings → Deployment Protection**에서 Production 도메인이 추가 로그인 없이 요청을 받을 수 있는지 확인하세요. 이 API 자체는 모든 요청에 위의 Bearer 비밀값을 요구합니다. Preview 배포의 보호 설정을 변경할 필요는 없습니다.

## 3. 확인과 되돌리기

- `/api/catalog`를 주소창에서 열었을 때는 인증되지 않아 **401**이 나오는 것이 정상입니다. 설정이 누락되면 **503 / RELAY_NOT_CONFIGURED**입니다. 이 확인은 Apple을 호출하지 않습니다.
- 실제 앱에서 로그인 후 화면을 새로고침하고 음악 한 곡을 검색합니다. 정상 결과, 앨범 표지, 저장을 확인하고 문제가 있던 iPhone Safari에서도 확인합니다. 연결 설정이 올바른지는 로그인 상태의 `/api/session` 응답에 `catalogTransport: "relay"`가 있는지로 확인할 수 있습니다. 이 응답에는 비밀값이 포함되지 않습니다.
- **429 / APPLE_RATE_LIMITED**는 이 서버에서도 Apple이 제한한 상태입니다. `Retry-After` 동안 기다리며, 새 중계 서버를 계속 추가하거나 반복 검색하지 않습니다.
- 새 코드에서는 Cloudflare의 `CATALOG_TRANSPORT=browser` 설정으로 중계를 명시적으로 끌 수 있습니다. URL·비밀값이 남아 있어도 중계 서버에 요청하지 않습니다.
- 기존 배포에서도 즉시 중계를 중단하려면 Cloudflare에서 `CATALOG_RELAY_URL`과 `CATALOG_RELAY_SECRET`을 삭제하고 Deploy한 뒤 앱을 새로고침합니다. 브라우저 직접 검색 방식으로 돌아갑니다.

## 서버 동작과 한계

인증된 `POST /api/catalog`만 처리합니다. 요청 본문은 `{ "action": "search", "term": "백예린", "country": "kr" }` 또는 `{ "action": "lookup", "id": "123", "country": "us" }`입니다. `country`는 `kr`/`us`만 허용하며, 임의 URL·JSONP callback·추가 필드는 거절합니다. 요청은 고정된 Apple HTTPS 음악 엔드포인트로 한 번만 보내고 10초 후 중단합니다. 비밀값은 Apple에 전달하지 않습니다.

성공한 원본 Apple JSON은 5분 동안 최대 100개까지 메모리에 보관하고 같은 요청의 동시 실행을 합칩니다. Apple 429의 `Retry-After`를 지키며, 헤더가 없으면 60초 동안 새 요청을 쉬고 기존 성공 캐시만 사용합니다. CORS를 열지 않으며 비밀값이나 검색어를 별도로 기록하지 않습니다.

메모리 캐시·대기 시간은 함수 인스턴스별이며 재시작하면 없어집니다. 여러 인스턴스 전체를 조정하는 제한기는 아닙니다. [Apple의 분당 약 20회 제한](https://performance-partners.apple.com/search-api)은 계속 적용되므로 소규모 사용을 위한 선택지입니다. 배포 전 테스트는 이 폴더에서 `npm test`로 실행할 수 있고 실제 Apple 요청이나 비밀값은 필요하지 않습니다.

설정 근거: [Vercel Node 함수](https://vercel.com/docs/functions/runtimes/node-js), [함수 실행 시간](https://vercel.com/docs/functions/configuring-functions/duration), [비밀 환경 변수](https://vercel.com/docs/environment-variables/sensitive-environment-variables), [Cloudflare Secret 등록](https://developers.cloudflare.com/workers/configuration/secrets/).
