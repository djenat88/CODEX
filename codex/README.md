# CODEX (Expo + Web Voice)

이 앱의 웹 버전은 **브라우저에서 OpenAI를 직접 호출할 수 없어서**, 내 PC에서 프록시 서버(포트 `8787`)를 켜고 그걸 통해서 동작합니다.

내일 또 빡치지 않게 결론부터:

- 방법 1) **Live Share 데모(호스트 PC에서 실행, 동료는 링크로 접속)**
	- 장점: 동료가 설치/풀 안 해도 “일단 화면+플레이”는 가능
	- 단점: 네 PC가 계속 켜져 있어야 함, Live Share 포트 공유를 잘해야 함
- 방법 2) **정석 협업(커밋/푸시 → 동료 PC에서 pull → 동료가 로컬 실행)**
	- 장점: 동료가 자기 PC에서 진짜로 실행/검증 가능(가장 확실)
	- 단점: 동료 PC에 Node 설치/프로젝트 내려받기/`.env` 세팅 필요

중요(한 줄 요약):

- 웹 화면(8081/19006 같은 포트) = 게임 화면
- 8787 = OpenAI 부르는 프록시(챗/Whisper)

---

# Live Share 플레이 모드 (VS Code만 사용)

목표: **동료가 링크로 들어와서 바로 플레이**(마이크로 말하기까지).

---

## A. 호스트(너) — 세팅/실행

### A-0) VS Code에서 CODEX 폴더 열기

1) VS Code 실행
2) `파일(File)` → `폴더 열기(Open Folder...)`
3) `CODEX` 폴더 선택

### A-1) (처음 1번만) 설치하기

1) VS Code 상단 메뉴 `터미널(Terminal)` → `작업 실행...(Run Task...)`
2) `CODEX: install (npm)` 클릭

### A-2) (처음 1번만) OpenAI 키 넣기(.env)

1) VS Code 왼쪽 파일 목록에서 `codex` 폴더 열기
2) `codex` 폴더 안에 `.env` 파일 만들기
3) `.env`에 아래 1줄을 넣고 저장

```dotenv
OPENAI_API_KEY=YOUR_KEY_HERE
```

샘플: [.env.example](.env.example)

### A-3) 프록시 켜기(필수)

1) `터미널(Terminal)` → `작업 실행...(Run Task...)`
2) `CODEX: proxy (8787)` 클릭

### A-4) 웹 켜기

1) `터미널(Terminal)` → `작업 실행...(Run Task...)`
2) `CODEX: web` 클릭

### A-5) (호스트만) 살아있는지 10초 확인

브라우저 주소창에 아래를 입력:

`http://localhost:8787/health`

여기서 `{"ok":true}`가 보이면 OK.

---

## B. 호스트(너) — Live Share로 “접속 링크” 만들어주기

동료가 네 PC에서 돌아가는 웹/프록시에 접속하려면, **포트를 공유**해야 합니다.

1) VS Code 왼쪽에서 `Live Share` 아이콘 클릭(없으면 확장 설치 필요)
2) `Start Collaboration Session`(세션 시작) 클릭
3) 만들어진 링크를 동료에게 보내기

4) (중요) Live Share 화면에서 `Shared Servers`(공유 서버)에서 다음을 공유/열어주기
	- `8787` (OpenAI 프록시)
	- 웹 포트 1개 (터미널에 뜨는 `http://localhost:XXXX`의 XXXX)
	  - 보통 `19006` 근처로 뜨지만, **정확한 숫자는 터미널 출력**을 따라갑니다.

팁: 동료가 볼 링크는 보통 `Shared Servers` 목록에 “클릭 가능한 주소”로 뜹니다.

중요(아까 LAN 공유(IP로 접속) 안 됐던 거랑 뭐가 달라?):

- **IP로 직접 접속**은 같은 랜/방화벽/정책에 막히면 실패합니다(우리가 겪은 그거).
- **Live Share 공유 서버**는 VS Code가 중간에서 “터널(중계)”을 만들어주기 때문에, LAN에서 ping이 안 돼도 되는 경우가 많습니다.

---

## C. 동료(게스트) — 들어와서 플레이(클릭 순서)

### C-0) Live Share 링크로 들어오기

1) 네가 준 Live Share 링크 클릭
2) VS Code가 열리면, 왼쪽 `Live Share` 아이콘 클릭

### C-1) 브라우저 열기(공유된 웹 링크 클릭)

1) `Live Share` 화면에서 `Shared Servers` 찾기
2) 그 안에서 **웹 링크(포트 XXXX)** 를 클릭
3) 브라우저가 열리면, 마이크 권한이 뜨면 **허용(Allow)**

만약 화면에 `OpenAI proxy not reachable...`가 뜨면(중요):

1) `Shared Servers`에서 **8787 링크(프록시)** 를 클릭해서 주소를 복사
2) 웹 주소 끝에 아래처럼 붙이고 새로고침

`?proxy=<복사한_프록시_URL>`

예시(형태만):

`https://WEB_LINK...?proxy=https%3A%2F%2FPROXY_LINK...`

### C-2) 프록시도 확인(안 되면 여기서 막힘)

`Shared Servers`에서 **8787 링크**를 클릭한 다음, 뒤에 `/health`를 붙여 열어보세요.

예: `...:8787/health` → `{"ok":true}`가 보이면 OK.

### C-3) 게임에서 대화 시작하기(진짜 플레이)

1) 첫 화면(Game)에서 캐릭터를 움직입니다
	- 화면에 있는 방향키(▲◀▼▶) 버튼 클릭해서 이동 가능
2) NPC 옆에 서서 오른쪽에 있는 `Talk` 버튼 클릭
3) `Encounter` 화면이 열리면, 아래 큰 버튼을 클릭해서 말합니다
	- 웹에서는 버튼 글자가 `CLICK TO TALK`로 보입니다
	- 한 번 클릭 → 녹음 시작
	- 다시 클릭 → 녹음 종료(전송)
4) 잠깐 기다리면 NPC가 답합니다
	- 필요하면 위쪽 `번역` 버튼 눌러서 번역 보기
	- 필요하면 위쪽 `힌트` 버튼 눌러서 AI Tutor 힌트 보기

나가기:

- 왼쪽 위 `⟵` 버튼을 누르면 Game 화면으로 돌아갑니다.

---

## 자주 뜨는 문제(짧게)

### `OpenAI proxy not reachable...`

- `CODEX: proxy (8787)`가 켜져 있는지 확인
- `http://localhost:8787/health`가 열리는지 확인

### `.NET SDK를 찾을 수 없습니다` 같은 메시지

- VS Code 확장 경고인 경우가 많고, 이 프로젝트랑 무관합니다(무시해도 OK).

---

# 맨 아래 1분 요약(진짜 쉬운 버전)

이 프로젝트에서 하는 일은 딱 3개입니다.

1) 웹 화면 켜기(게임 화면)
2) 프록시 켜기(웹이 OpenAI를 대신 부르도록)
3) 동료가 링크로 들어와서 버튼 눌러서 말하기

## 역할 한 줄 정리

- 호스트(너): “서버 켜는 사람”
	- `CODEX: proxy (8787)` 켬
	- `CODEX: web` 켬
	- Live Share에서 포트 공유해줌

- 동료(게스트): “들어와서 플레이하는 사람”
	- Live Share의 `Shared Servers`에서 웹 링크 클릭
	- 마이크 허용(Allow)
	- 게임에서 `Talk` → `CLICK TO TALK` 클릭해서 말함

## 왜 프록시가 필요해?

웹 브라우저는 OpenAI를 직접 부르면 문제가 생겨서,
내 PC에서 “대신 전화해주는 작은 서버(프록시, 8787)”를 켜고 거기로 돌아가게 합니다.

## 성공했는지 확인하는 제일 쉬운 방법

- 호스트 PC에서 `http://localhost:8787/health` 열기
	- `{"ok":true}`가 나오면 프록시가 정상

## 동료가 말하기까지(클릭만)

1) Live Share 링크 들어오기
2) `Shared Servers`에서 웹 링크 클릭
3) 게임에서 NPC 옆 → `Talk` 클릭
4) 아래 `CLICK TO TALK` 클릭(녹음 시작) → 다시 클릭(전송)

---

# 방법 2) 정석 협업(커밋/푸시 → 동료 pull → 동료 PC에서 로컬 실행)

Live Share가 헷갈리거나, 네트워크/포트 공유가 잘 안 되면 **이게 제일 확실합니다.**

## 동료 PC가 준비해야 하는 것(처음 1번)

1) Git으로 프로젝트 받기(또는 ZIP)
2) Node.js 설치(설치 안 돼 있으면 `npm`이 안 됨)
3) `codex/.env`에 키 1줄

```dotenv
OPENAI_API_KEY=YOUR_KEY_HERE
```

## 동료 PC에서 실행(매번)

1) 최신 코드 받기

```bash
git pull
```

2) 의존성 설치(처음 1번, 또는 변경된 날)

```bash
npm --prefix ./codex install
```

3) 프록시 켜기(터미널 1)

```bash
npm --prefix ./codex run proxy
```

4) 웹 켜기(터미널 2)

```bash
npm --prefix ./codex run web
```

5) 체크

- 브라우저에서 `http://localhost:8787/health` → `{"ok":true}`
- 게임에서 `Talk` → `CLICK TO TALK`
cc