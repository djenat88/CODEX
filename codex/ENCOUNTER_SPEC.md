## CODEX 프로젝트 — Encounter Screen 기능 명세 및 작업 지침

### 1. 프로젝트 개요

CODEX는 **Expo + React Native + React Native Web** 기반의 영어 학습 RPG 게임입니다. 플레이어가 2D 픽셀아트 맵을 돌아다니며 NPC를 만나 **AI 기반 영어 회화**를 연습합니다. 핵심 흐름은:

```
GameScreen(맵 이동) → NPC 포털 진입 → EncounterScreen(AI 대화) → 학습 기능(단어/노트/튜터)
```

기술 스택:
- TypeScript ~5.9, React 19, React Native 0.81, Expo ~54
- 웹에서는 OpenAI를 직접 호출 불가 → `server/openai-proxy.js` (포트 8787)를 경유
- 상태 관리: AsyncStorage (Redux 없음)
- 음성: Whisper(STT) → GPT(Chat) → TTS(expo-speech/mockTts)

### 2. EncounterScreen의 역할

**맵에서 NPC와 조우했을 때 열리는 AI 대화 화면.** 현재 파일: EncounterScreen.tsx (약 1038줄)

네비게이션 파라미터 (types.ts):
```ts
Encounter: {
  encounterId: string;           // 어떤 인카운터인지
  startMode?: 'npc' | 'player';  // NPC가 먼저 말하기 vs 플레이어가 먼저
  locationContext?: EncounterLocationContext;  // 맵/씬/위치 정보
  conversationId?: string;       // 대화 세션 ID
  conversationNpcId?: string;
  viewMode?: 'live' | 'history'; // 실시간 대화 vs 기록 보기
  resumeFromConversationId?: string; // 이전 대화 이어하기
}
```

### 3. 원하는 기능 목록 (우선순위 순)

#### 3-A. 핵심 대화 기능
- **PTT(Push-to-Talk) 마이크**: 버튼 누르면 녹음 시작, 다시 누르면 녹음 중지 → STT → AI 응답 → TTS 재생
- **턴 기반 대화**: `useTurnConversation` 훅 사용. 상태 머신: `IDLE → RECORDING → RECORDED → UPLOADING → THINKING → SPEAKING → DONE`
- **오프닝 라인**: `startMode='npc'`이면 NPC가 먼저 인사 (API 호출), `startMode='player'`이면 건너뜀
- **대화 자동 저장**: 턴이 변경될 때마다 `conversationStorage`에 자동 저장
- **대화 불러오기**: `viewMode='history'`로 진입하면 저장된 대화를 hydrate하고 마이크 비활성화
- **이전 대화에서 이어하기**: `resumeFromConversationId` 파라미터로 과거 대화를 메모리/컨텍스트로 사용

#### 3-B. 튜터 모드 (🧚 Tutor)
- 헤더에 **튜터 토글 버튼** (T키 단축키)
- ON이면 마이크 버튼이 녹색으로 변경, 녹음 내용이 NPC가 아닌 **AI 튜터**에게 전송
- 튜터는 NPC 대화 맥락을 보면서 한국어로 설명하고, 추천 영어 문장 (EN: ...) 제공
- 인라인 카드로 튜터 대화 내역 표시
- 사용하는 서비스: tutorChat.ts → `askTutor()`, `formatTutorMessage()`

#### 3-C. 단어 토큰 선택 & 검색
- NPC 말풍선 안의 모든 단어가 **탭 가능한 토큰**으로 표시
- 탭하면 wordLookup.ts → `lookupWord()` API로 단어 검색 모달 팝업
- 선택된 단어는 하이라이트 표시 + studySelectionStorage.ts에 영구 저장
- messageId 형식: `turn-${turnId}`

#### 3-D. Note (노트/스터디) 모달
- NPC 말풍선의 [Note] 버튼 → 전체 화면 모달 열림
- 내부 기능:
  - **단어 토큰 선택/해제** (위와 동일한 토글)
  - **전체 문장 재생** (▶ 버튼 → TTS)
  - **전체 문장 번역** (번역 버튼 → `translateToKorean()`)
  - **단어별 검색 결과 누적 표시** (검색한 단어들 목록)
  - **Study 화면 이동** 버튼
- 관련 스토리지: studySelectionStorage.ts

#### 3-E. 번역 토글 (가/A)
- NPC 말풍선에 [가/A] 버튼 → 영어↔한국어 전환
- translate.ts → `translateToKorean()` 호출
- 번역 결과 캐시 (같은 턴 재토글 시 재호출 안 함)

#### 3-F. 재생 (▶)
- NPC 말풍선에 [▶] 버튼 → TTS로 해당 턴의 NPC 텍스트 재생
- 재생 중이면 [■]로 변경, 누르면 정지

#### 3-G. 이전 대화 보기
- 하단 바에 [📜 이전 대화] 버튼 → `Conversations` 화면으로 이동
- conversationStorage.ts의 `listConversationMetas()` 로 목록 표시
- 선택하면 `viewMode='history'`로 돌아와 기록 확인

#### 3-H. NPC 초상화
- `encounter.portraitImageUri` 있으면 Image로 표시, 없으면 `ClerkPortrait` (픽셀아트 fallback)
- 크기 220x220

### 4. 사용 중인 핵심 훅/서비스 (수정하지 말 것)

이 파일들은 **이미 작동 중**이므로 시그니처를 바꾸지 말고 그대로 사용:

| 파일 | 역할 |
|------|------|
| useTurnConversation.ts | 턴 기반 대화 상태 머신 (hydrate, setReady, processPlayerAudio, turns, tutorCards, isLocked, currentState, skipSpeaking) |
| `hooks/usePttRecorder.ts` / `.web.ts` | PTT 마이크 녹음 (start, stop, state, error) |
| chatgpt.ts | `generateNpcReply()` — NPC 응답 생성 |
| tutorChat.ts | `askTutor()`, `formatTutorMessage()` — 튜터 대화 |
| wordLookup.ts | `lookupWord()` — 단어 사전 검색 |
| translate.ts | `translateToKorean()` — 번역 |
| `services/mock/mockTts.ts` | `mockSpeak()`, `stopSpeaking()` — TTS |
| `services/mock/mockStt.ts` | `mockSpeechToText()` — STT |
| conversationStorage.ts | `saveConversation()`, `loadConversation()`, `listConversationMetas()` |
| studySelectionStorage.ts | `upsertStudySelection()`, `loadStudySelections()` |
| `storage/userProfileStorage.ts` | `getActiveUserId()` |
| useUgcLibrary.ts | UGC 번들 로드 (encounters, maps 등) |

### 5. UI/UX 디자인 규칙

- **다크 테마**: 배경 `#070b16`, 카드 `#0F1730`, 보더 `#2A3C68`
- **픽셀아트 RPG 느낌**: `borderRadius: 0` (각진 모서리), 16px 그리드 정렬
- **컬러 팔레트**:
  - 플레이어 버블: `#4C6FFF` (파란색)
  - NPC 버블: `#0F1730` (다크 네이비)
  - 튜터: `#102018` / `#2A8A52` (녹색 계열)
  - 에러: `#FF7A7A`
- **텍스트**: 흰색(`#fff`) 또는 연한 블루(`#DDE6FF`, `#9fb7ff`)
- `TILE = 16`, `SCALE = 2`, `PX = 32` 기본 단위

### 6. 참고할 기존 구현 (VoiceChatScreen)

VoiceChatScreen.tsx (2246줄)는 **같은 기능을 다른 형태**로 구현한 독립 화면입니다. EncounterScreen이 참고해야 할 패턴이 여기 있음:
- `MessageBubbles` 컴포넌트: 토큰 선택, 번역 토글, 리플레이, Note, Undo 버튼
- Study 모달: 단어 토큰 선택, 전체 문장 번역/재생, 단어 검색 누적, 발음 연습
- History 모달: 이전 세션 목록/불러오기
- 웹 키보드 단축키 (T=튜터, Q=마지막 유저 번역, E=마지막 NPC 번역)

**차이점**: VoiceChatScreen은 `generateVoiceChatReply` (별도 서비스)를 쓰고 자체 메시지 배열을 관리. EncounterScreen은 `useTurnConversation` 훅의 `turns` 배열 기반.

### 7. 현재 구현 상태

기능적으로 현재 구현 상태:
- ✅ 기본 PTT 대화 작동
- ✅ 튜터 모드 기본 작동
- ✅ 단어 토큰 선택 + 검색 모달
- ✅ Note 모달
- ✅ 번역 토글
- ✅ 재생 버튼
- ✅ 이전 대화 네비게이션
- ✅ 웹 Space키 PTT 단축키 (Space=녹음 시작/종료, NPC 말하는 중 스킵)
- ✅ 웹 Escape키 → 뒤로가기
- ✅ 웹 T키 → 튜터 모드 토글
- ✅ 턴 상태 표시 바 (내 턴/녹음 중/NPC 말하는 중/음성 인식 중/생각 중/튜터 모드)
- ⚠️ Note 모달의 발음 연습 기능 → VoiceChatScreen에는 있지만 EncounterScreen에는 미구현

### 8. 절대로 하지 말 것 ⚠️

1. **EncounterScreen을 빈 플레이스홀더로 교체하지 마세요** — 이전에 이 실수로 모든 기능이 사라짐
2. **기존 훅/서비스의 인터페이스를 변경하지 마세요** — 다른 화면에서도 사용 중
3. **`server/openai-proxy.js`를 수정하지 마세요** — 웹 API 호출의 핵심
4. **GameScreen의 인카운터 네비게이션 로직을 건드리지 마세요** — `navigation.navigate('Encounter', {...})` 부분

### 9. 작업 시 체크리스트

작업 전후로 확인:
- [ ] `npm run web`으로 웹에서 인카운터 진입 → NPC 오프닝 라인 나오는지
- [ ] 마이크 버튼 → 녹음 → 전송 → NPC 응답 → TTS 재생 되는지
- [ ] 튜터 토글 → 녹음 → 튜터 응답 나오는지
- [ ] NPC 말풍선 단어 탭 → 검색 모달 뜨는지
- [ ] Note 버튼 → 모달 → 토큰 선택 + 번역 + 검색 작동하는지
- [ ] 가/A 버튼 → 번역 토글 되는지
- [ ] ▶ 버튼 → TTS 재생/정지 되는지
- [ ] 이전 대화 버튼 → Conversations 화면 열리는지
- [ ] TypeScript 에러 없는지 (파일 저장 후 확인)
