# MY ROOM

음악 취향으로 방과 캐릭터를 꾸미고, 친구의 방을 방문해 음악을 추천하는 모바일 중심 웹 서비스입니다. GitHub의 코드를 Cloudflare Workers에 배포하고, 실제 계정 데이터는 Cloudflare D1에 저장합니다.

- 코드 저장소: [opal2718/hafs_music_room](https://github.com/opal2718/hafs_music_room)
- Worker 이름: `hafs-music-room`
- D1 이름: `hafs-music-room-db`
- 앱의 DB 연결 이름: `DB`

## 구현한 기능

- 고정 시점 SVG 방, 벽지·바닥·러그·의자·액자 편집과 저장·취소
- 캐릭터 헤드 색상·헤드폰·모자 편집
- 곡 검색, 음악 저장·삭제·순서 변경, 대표곡과 벽 슬롯 연결
- 친구 코드와 아이디 검색, 요청·수락·거절·취소, 방문·해제·차단·해제
- 곡 추천과 알림, 받은 곡 저장, 대표곡 변경 알림 선택
- 프로필·공개 범위·온라인 공유, 신고와 계정 삭제
- Google 로그인 서버 검증, 계정별 D1 저장, 접속 상태 만료와 저장 버전 확인

## 모바일 화면 경로

모든 화면은 모바일 너비를 기준으로 구성하며 데스크톱에서도 가운데에 같은 화면을 표시합니다. 로그인한 사용자의 `/`는 `/home`으로 이동합니다. 로그아웃 상태에서 보호된 화면 주소에 접근하면 `/login`으로 이동합니다. 각 페이지는 공통 인증·데이터 Provider를 사용하지만 별도의 경로와 화면 컴포넌트를 가집니다.

| 원본 화면 | 웹 경로 |
| --- | --- |
| 1 홈 | `/home` |
| 2 방 꾸미기 | `/homedeco` |
| 3 나 꾸미기 | `/avatar` |
| 4 플레이리스트 | `/playlist` |
| 5 노래 검색 | `/search` |
| 6 알림 | `/notifications` |
| 7 친구들 | `/friends` |
| 8 친구 프로필 | `/friends/[id]` |
| 9 친구 방 | `/friends/[id]/room` |
| 10 음악 추천 | `/friends/[id]/recommend` |
| 11 친구 찾기와 추가 | `/friends/add` |
| 음악 상세 | `/track/[id]` |
| 벽 음악 연결 | `/wall/[slot]` |
| 더보기와 설정 | `/more` |
| 프로필 수정과 로그인 | `/profile`, `/login` |

화면은 표준 링크와 문서 이동으로 열리며 브라우저 기록에 남습니다. 각 경로를 직접 열거나 새로고침할 수 있습니다. 배포용 빌드에서는 RSC 사전 가져오기에 의존하지 않습니다. 방·캐릭터 편집 초안은 저장 전까지 해당 화면에만 적용됩니다. 음악 상세는 저장곡·검색 캐시·Apple 조회를 통해 복구합니다.

## 로그인과 계정 데이터

Google 로그인이 필요한 서비스입니다. 로그아웃 상태에서는 로그인 화면만 표시하며, 예시 방·음악·친구를 불러오거나 체험 데이터를 저장하지 않습니다. 처음 로그인한 사용자는 빈 방과 음악 목록으로 시작하고 실제 계정 데이터는 D1에 저장합니다. 브라우저에는 계정별 검색곡 캐시만 보관하며, 로그인 상태가 바뀌면 다른 계정의 캐시가 섞이지 않도록 정리합니다.

이 저장소는 기존 Sites 배포와 별도로 운영하는 버전입니다. **기존 Sites의 ‘본인만 보기’ 제한은 새 Worker에 적용되지 않습니다.** 공개 주소의 로그인 화면에는 누구나 접속할 수 있지만, 앱 화면과 계정 데이터에는 유효한 Google 로그인 세션이 필요합니다. 서비스 가입 대상을 별도로 제한하려면 Cloudflare Access 등으로 접근 범위를 설정합니다.

새 D1은 기존 Sites DB와 별개입니다. 이전에 브라우저에 저장했던 체험 데이터는 사용하거나 실제 계정에 가져오지 않습니다.

## Google 로그인 연결

[Google 연결 안내](./README-GOOGLE.md)를 따릅니다. Google 웹 OAuth 클라이언트 ID를 `GOOGLE_CLIENT_ID`에 등록하면 됩니다. 클라이언트 비밀키는 사용하지 않습니다. ID가 없으면 로그인 화면에 연결 준비 상태를 표시하며 앱 기능을 사용할 수 없습니다.

## 로컬 실행

Node.js 22.13 이상이 필요합니다. Node.js 22를 권장합니다. 저장소 폴더에서 다음을 실행합니다.

```sh
npm ci
npm run db:migrate:local
npm run dev
```

[http://localhost:5173](http://localhost:5173)을 엽니다. 로컬 DB는 `.wrangler/state`에 저장되며 운영 D1과 별개입니다. `db:migrate:local`은 아직 적용되지 않은 DB 변경 파일만 적용합니다.

로컬에서 실행하려면 `.env.example`을 `.dev.vars`로 복사하고 클라이언트 ID를 입력한 뒤 개발 서버를 다시 시작합니다. Google에도 `http://localhost:5173` 원본을 등록해야 합니다. `.dev.vars`와 로컬 DB 상태는 Git에 포함하지 않습니다.

## GitHub에서 Cloudflare 자동 배포

GitHub와 Cloudflare 계정이 필요합니다. `wrangler.jsonc`에는 위 Worker와 D1의 연결이 설정되어 있습니다. 다른 계정이나 DB를 사용하면 해당 파일의 이름과 `database_id`를 바꿔야 합니다.

1. 저장소 루트에 앱 파일을 올립니다. GitHub 첫 화면에 `package.json`, `vite.config.ts`, `wrangler.jsonc`가 보여야 합니다.
2. [Cloudflare 대시보드](https://dash.cloudflare.com/)에서 사용할 계정을 선택합니다.
3. **Workers & Pages**에서 앱 생성을 시작하고 GitHub 저장소 `opal2718/hafs_music_room`을 연결합니다. 이 앱은 **Workers**로 배포합니다.
4. 아래 설정을 입력합니다.

| 항목 | 설정 |
| --- | --- |
| Worker 이름 | `hafs-music-room` |
| 운영 브랜치 | `main` |
| Root directory | `/` — 저장소 루트 |
| Build command | `npm run build` |
| Deploy command | `npm run deploy` |
| Node.js | 22.13 이상, Node.js 22 권장 |

5. 자동 배포 대상은 우선 `main`으로만 설정하고, 다른 브랜치의 자동 배포는 끕니다. 현재 배포 명령은 같은 운영 D1에 DB 변경을 적용하기 때문입니다.
6. 아래 안내대로 배포용 API 토큰에 D1 수정 권한이 있는지 확인합니다. 설정 화면에서 **Save and Deploy**를 누르기 전에 이 권한을 준비합니다.
7. 배포를 시작하고 빌드·DB 변경·Worker 배포가 모두 성공했는지 확인합니다.
8. 대시보드가 표시하는 실제 `https://hafs-music-room.<계정 하위 도메인>.workers.dev` 주소를 엽니다. 예시의 꺾쇠괄호 부분은 대시보드에서 확인한 값으로 대체합니다.

### 배포용 API 토큰에 D1 권한 추가

Workers Builds는 **사용자 API 토큰**으로 배포합니다. Cloudflare가 자동 생성하는 기본 토큰에는 D1 권한이 포함되어 있지 않습니다. 이 앱의 `npm run deploy`는 운영 DB 변경도 적용하므로 **Account → D1 → Edit** 권한이 추가로 필요합니다.

- 기본 생성 토큰을 사용한다면 Cloudflare의 **My Profile → API Tokens**에서 해당 토큰을 편집합니다. 기존 배포 권한은 유지하고 `Account → D1 → Edit`를 추가하며, 대상 계정에 `hafs-music-room-db`가 있는 계정을 포함합니다. 생성된 토큰을 찾기 전에는 배포를 진행하지 않습니다.
- 아직 기본 토큰이 생성되지 않았다면 **My Profile → API Tokens**에서 Workers 배포 권한이 있는 사용자 토큰을 준비하고 같은 D1 수정 권한을 추가합니다. 빌드 설정의 **API token**에서 그 토큰을 선택합니다.

토큰 값은 채팅이나 GitHub에 올리지 않고 Cloudflare 설정 안에서만 관리합니다. 이 권한은 빌드·배포가 DB 구조를 변경하기 위한 것으로, 앱 실행 때 사용하는 `DB` 바인딩과는 별개입니다. [Workers Builds API 토큰 공식 안내](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/#api-token)

빌드 설정의 환경 변수로 Node.js 버전을 지정한다면 `NODE_VERSION=22`를 사용합니다. 앱 실행에 필요한 런타임 변수와는 별개의 설정입니다.

`npm run deploy`는 아직 적용되지 않은 DB 변경 파일을 운영 D1에 적용한 뒤 빌드 결과를 배포합니다. `npm run build`가 먼저 성공해야 합니다. Workers Builds에서는 두 명령을 위 표처럼 나누어 등록하면 됩니다. [Workers Builds 설정 안내](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [D1 마이그레이션 안내](https://developers.cloudflare.com/d1/reference/migrations/)

## Google 로그인 런타임 변수

첫 배포에서 `GOOGLE_CLIENT_ID`가 없으면 로그인 화면에 연결 준비 상태가 표시되고 앱 기능은 열리지 않습니다. [Google 로그인 설정 안내](./README-GOOGLE.md)에 따라 실제 서비스 주소를 Google에 등록합니다.

Cloudflare에서 **Workers & Pages → hafs-music-room → Settings → Variables and Secrets**를 열고 런타임 변수 `GOOGLE_CLIENT_ID`에 발급받은 웹 클라이언트 ID를 저장합니다. 변경을 적용하고 사이트를 새로고침합니다.

`wrangler.jsonc`의 `keep_vars: true`는 대시보드에서 설정한 일반 런타임 변수가 다음 코드 배포에서도 유지되도록 합니다. 클라이언트 ID는 Google 로그인에 사용하는 공개 식별자입니다. Cloudflare API 토큰이나 Google 클라이언트 비밀키를 소스에 넣지 않습니다.

## 검증과 수동 배포

다음은 실제 공개 배포나 운영 DB 변경 없이 로컬에서 실행하는 검사입니다.

```sh
npm run typecheck
npm run build
npm run deploy:check
```

GitHub 자동 배포 대신 본인 컴퓨터에서 배포할 때만 다음을 실행합니다. Cloudflare 로그인 계정에 해당 Worker와 D1을 관리할 권한이 있어야 합니다. `deploy`는 운영 DB와 운영 사이트에 적용됩니다.

```sh
npx wrangler login
npm run build
npm run deploy
```

DB 구조를 바꿀 때는 `db/schema.ts`를 수정하고 `npm run db:generate`로 새 SQL을 생성합니다. 로컬에 먼저 적용해 확인한 뒤 소스와 SQL을 함께 커밋합니다. 이미 운영에 적용한 SQL 파일은 수정하지 않습니다.

배포 후에는 로그아웃 상태에서 `/home`, `/homedeco`, `/friends` 같은 주소를 직접 열면 `/login`으로 이동하는지, 예시 방이나 계정 데이터가 잠깐 표시되지 않는지 확인합니다. Google 로그인·로그아웃, 세션 만료 후 로그인 이동, 방·캐릭터·플레이리스트 저장, 새로고침과 다른 기기에서 같은 데이터가 보이는지도 확인합니다. 두 계정으로 친구 요청·수락·추천·알림을 확인하고, 비공개 설정·차단·계정 삭제와 모바일 주소 직접 접속도 확인합니다.

음악 검색은 Apple의 검색 API를 사용하고 실제 음악은 공급자 링크로 엽니다. 미리 듣기나 전체 곡 재생을 제공하지 않습니다. 방은 SVG로 그리며, 벽의 여섯 액자에는 선택한 음악의 실제 앨범 커버만 표시합니다. 선택하지 않았거나 커버를 불러오지 못한 자리는 빈 액자로 유지합니다.

로그인한 사용자의 음악 검색은 앱 서버를 먼저 조회하고 연결 오류가 나면 브라우저에서 Apple의 공식 공개 API를 조회합니다. 로그인 만료 응답은 Apple 직접 조회로 우회하지 않습니다. 한국 카탈로그에서 결과가 없거나 오류가 나면 미국 카탈로그를 시도하며, 실제 검색 결과를 5분간 캐시합니다. 검색·조회 회귀 검사는 `npm run test:music`으로 실행합니다.
