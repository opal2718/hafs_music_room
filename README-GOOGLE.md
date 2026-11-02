# Google 로그인 연결

앱은 Google Identity Services의 ID 토큰을 서버에서 검증하고, MY ROOM의 로그인 세션을 발급합니다. 필요한 값은 **웹 OAuth 클라이언트 ID**이며, Google 클라이언트 비밀키는 사용하지 않습니다.

## 1. 운영 주소와 Google 클라이언트 준비

먼저 Cloudflare 배포를 완료하고 Worker의 실제 HTTPS 주소를 확인합니다. 대시보드에 표시되는 `https://hafs-music-room.<계정 하위 도메인>.workers.dev` 주소입니다. 예시의 꺾쇠괄호 부분을 그대로 입력하지 않습니다.

1. [Google Cloud Console](https://console.cloud.google.com/)에서 프로젝트를 선택합니다.
2. **Google Auth Platform**에서 앱 이름·지원 이메일 등 브랜딩과 대상 사용자를 설정합니다. 테스트 사용자 등록을 요구하면 사용할 Google 계정을 추가합니다.
3. **Clients**에서 OAuth 클라이언트를 **웹 애플리케이션 / Web application** 유형으로 생성합니다.
4. **승인된 JavaScript 원본 / Authorized JavaScript origins**에 운영 사이트의 실제 HTTPS 원본과 아래 로컬 주소를 각각 등록합니다.

```text
http://localhost:5173
```

원본에는 `/home`, `/login` 같은 경로나 마지막 `/`를 넣지 않습니다. 개인 도메인을 나중에 연결하면 새 HTTPS 원본도 추가합니다. 이 앱은 JavaScript 콜백으로 ID 토큰을 받으므로 이 로그인 흐름을 위해 별도의 OAuth 리다이렉트 URI를 등록할 필요는 없습니다. [Google 공식 설정 안내](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

5. 발급된 `…apps.googleusercontent.com` 형식의 **클라이언트 ID**를 복사합니다.

## 2. Cloudflare에 런타임 변수 등록

1. [Cloudflare 대시보드](https://dash.cloudflare.com/)에서 **Workers & Pages → hafs-music-room**을 엽니다.
2. **Settings → Variables and Secrets**에서 런타임 변수를 추가합니다.
3. 이름은 `GOOGLE_CLIENT_ID`, 값은 복사한 클라이언트 ID로 입력합니다.
4. 저장하고 화면에서 배포 적용을 요구하면 적용합니다. 사이트를 새로고침해 Google 로그인 버튼을 확인합니다.

Workers Builds의 빌드 환경 변수만 등록하는 것으로는 부족합니다. 앱이 실행될 때 읽는 Worker의 런타임 변수로 설정해야 합니다. `wrangler.jsonc`의 `keep_vars: true`가 대시보드에 등록한 일반 변수를 다음 코드 배포에서도 유지합니다.

클라이언트 ID는 공개 식별자입니다. Google 클라이언트 비밀키나 Cloudflare API 토큰을 이 값으로 입력하거나 저장소에 올리지 않습니다.

## 3. 로컬 로그인 연결

저장소 루트에 `.env.example`을 복사해 `.dev.vars` 파일을 만들고 발급받은 클라이언트 ID를 입력합니다.

```dotenv
GOOGLE_CLIENT_ID=발급받은-웹-클라이언트-ID.apps.googleusercontent.com
```

Google에 `http://localhost:5173`이 등록되어 있는지 확인하고 `npm run dev`를 다시 실행합니다. `.dev.vars`는 Git에 포함하지 않습니다. 운영과 개발에 서로 다른 클라이언트 ID를 써도 되지만 각 환경에서 사용하는 ID와 등록한 원본이 일치해야 합니다.

## 4. 실제 계정으로 확인

1. 로그아웃 상태에서 운영 주소의 `/home`에 접근하면 예시 방 없이 `/login`으로 이동하는지 확인한 뒤 Google 로그인합니다.
2. 방을 수정해 저장하고 새로고침해 유지되는지 확인합니다.
3. 다른 기기에서 같은 계정으로 로그인해 같은 데이터가 보이는지 확인합니다.
4. 로그아웃하거나 세션이 만료되면 계정 데이터가 사라지고 로그인 화면으로 이동하는지 확인합니다. 다른 Google 계정과 친구 요청·수락·추천·알림도 확인합니다. Google 앱의 테스트 대상이 제한되어 있다면 두 계정 모두 사용할 수 있도록 설정합니다.

Google 로그인이 필요한 서비스입니다. 로그인 설정 전에는 로그인 화면에 연결 준비 상태만 표시하며, 체험 모드나 예시 방을 제공하지 않습니다. 로그아웃 상태에서 앱 화면에 접근하면 `/login`으로 이동합니다. 실제 계정으로 저장한 내용은 새 Cloudflare D1에 기록되며, 이전 Sites DB나 브라우저 체험 데이터는 가져오지 않습니다. 브라우저의 검색곡 캐시는 로그인한 계정별로 분리합니다.

자체 Cloudflare 배포에는 기존 Sites의 ‘본인만 보기’ 인증이 없습니다. 로그인 화면에는 누구나 접근할 수 있지만 앱 화면과 계정 데이터에는 유효한 로그인 세션이 필요합니다. 가입 대상까지 제한하려면 별도 접근 설정을 사용합니다.

## 연결이 안 될 때

- 로그인 준비 화면이 계속 보이면 Worker의 런타임 변수 이름·값과 변경 적용 상태를 확인합니다.
- 원본 관련 오류가 나오면 현재 접속한 HTTPS 주소·하위 도메인·포트가 Google에 등록한 원본과 같은지 확인합니다.
- 특정 테스트 계정만 로그인되지 않으면 Google 앱의 대상 사용자·테스트 사용자 설정을 확인합니다.

서버 검증은 Google 공개키를 이용한 서명, 발급자, 클라이언트 ID, 만료, 발급 시각, 사용자 고유 ID, 이메일 확인, 로그인 nonce를 확인합니다. 세션은 HttpOnly 쿠키로 전달하며 데이터베이스에는 토큰의 SHA-256 해시만 보관합니다.

- [Google 서버 ID 토큰 검증 안내](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
- [Google 웹 설정 안내](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
- [Apple 검색 API와 사용 조건](https://performance-partners.apple.com/search-api)

음악 검색 결과는 Apple iTunes Search API의 한국 스토어를 우선 조회하고, 결과가 없거나 연결에 실패하면 미국 카탈로그로 검색합니다. 일부 곡의 제공 여부는 서비스의 국가·지역에 따라 달라집니다. 앱은 미리 듣기 오디오를 재생하지 않으며, 곡과 커버 옆의 원본 서비스 링크에서 감상하도록 연결합니다. 벽 액자에는 사용자가 연결한 곡의 앨범 커버를 표시하며, 음악을 선택하지 않은 액자는 비워둡니다.
