# CODEX Codebase Instructions for AI Agents

## Architecture Overview

**CODEX** is an Expo + React Native + Web app with AI-driven conversational gameplay and voice capabilities. The critical architectural pattern is the **local proxy for OpenAI API** (due to CORS and API key exposure concerns on web).

### Core Structure
- **Navigation**: [RootNavigator.tsx](../codex/src/navigation/RootNavigator.tsx) routes between Game, Encounter (voice chat), Editor, MapEditor, Conversations, Art, and Study screens
- **Data model**: Encounters (`EncounterDialog`), NPCs (`UgcNpc`), Scenes (`UgcScene`), Maps (`UgcMap`), and Turns (`TurnCard`) – see [ugc.ts](../codex/src/types/ugc.ts) and [turn.ts](../codex/src/types/turn.ts)
- **State management**: Local AsyncStorage (no Redux) for conversations and profiles; per-session state with `useTurnConversation` hook
- **Voice pipeline**: Speech-to-text (Whisper) → Chat (GPT) → Text-to-speech (expo-speech/native TTS), with persistent conversation history

## Critical Development Workflows

### Local Proxy Server (ESSENTIAL for web development)
The web version **cannot call OpenAI directly**; it routes through `server/openai-proxy.js` (default port 8787):

```bash
npm run proxy              # Start proxy server (port 8787)
npm run start             # Start Expo dev server (separate terminal)
npm run web              # Open web version
```

**Proxy URL resolution**: The proxy URL is derived from:
1. `EXPO_PUBLIC_OPENAI_PROXY_URL` env var if set
2. On web: `http://<current-host>:8787` (dynamic, so it works on different IPs)
3. On native: `http://localhost:8787` (default)

**For multi-device testing** (phone/teammate): Either each device runs its own proxy, or set `EXPO_PUBLIC_OPENAI_PROXY_URL=http://<dev-machine-ip>:8787` and restart dev server.

### Environment Variables
- `EXPO_PUBLIC_OPENAI_API_KEY` – OpenAI key (used by native directly; web uses proxy)
- `OPENAI_API_KEY` – Proxy server reads this if set, falls back to `EXPO_PUBLIC_OPENAI_API_KEY`
- `.env` file in project root (see `.env.example`)

### Build & Run
```bash
npm run android     # Android Expo
npm run ios         # iOS Expo
npm run web         # Web (Expo + React Native Web)
```

### Asset Generation Scripts
```bash
npm run tiles:grass          # Build grass tile textures
npm run sprite:player        # Generate player sprite
npm run sprite:transparent   # Make PNG transparent
```

## Code Patterns & Conventions

### Turn-Based Conversation State Machine
`useTurnConversation` hook manages async voice interactions with states: `IDLE` → `RECORDING` → `RECORDED` → `UPLOADING` → `THINKING` → `SPEAKING` → `DONE` (or `ERROR`).

See [useTurnConversation.ts](../codex/src/hooks/useTurnConversation.ts) – it:
- Defers opening line until conversation is hydrated (async)
- Uses `sessionRef` to cancel in-flight work on unmount
- On web, avoids hard-locking input during TTS (autoplay policies)

### AI Prompt Engineering
NPC replies are generated in [chatgpt.ts](../codex/src/services/openai/chatgpt.ts):
- Includes scenario context (title, topic, NPC persona)
- Pulls visual props (MENU, DOCUMENT, IMAGE) as additional context
- First turn (`turnIndex === 0`) returns encounter's opening line (no API call)
- Uses conversation history for multi-turn coherence

### Storage Layer
All persistent data uses AsyncStorage with versioned keys (e.g., `codex.conversation.v1.${encounterId}`):
- [conversationStorage.ts](../codex/src/storage/conversationStorage.ts) – save/load turn history
- [ugcStorage.ts](../codex/src/storage/ugcStorage.ts) – user-generated content (maps, NPCs, encounters)
- [userProfileStorage.ts](../codex/src/storage/userProfileStorage.ts) – player profile

**Important**: Avoid version mismatches; if storage schema changes, increment the version suffix.

### Platform-Specific Code
Use `Platform.OS` checks (React Native) for web vs native divergence:
- `Platform.OS === 'web'` for web-only logic (e.g., cursor styling in App.tsx, proxy URL fallback)
- Separate `.web.ts` files for hooks/components with major differences (e.g., `usePttRecorder.web.ts`, `TurnCardView.web.ts`)

## Integration Points & Dependencies

### External Services
- **OpenAI API**: Chat, Whisper (STT), Text-to-speech (native only; web uses expo-speak)
- **Expo AV**: Audio recording/playback (with deprecation warnings suppressed)
- **React Navigation**: Stack-based routing with nested screens
- **React Native Web**: Cross-platform rendering on web (no Tauri, Electron; pure web)

### Build Dependencies
- **TypeScript** ~5.9.2
- **React** 19.1.0 / **React Native** 0.81.5
- **Expo** ~54.0.31
- **JIMP** (image processing for sprite generation)

## Collaboration Guidelines

From [WORKLOG.md](../codex/WORKLOG.md):
- Branch: `feature/xxx` → push → GitHub PR → review → merge to `main`
- Avoid direct pushes to `main`
- Record work in WORKLOG.md by date, with "done/next/issues" per team member

## Key Files for Common Tasks

- **Add a new screen**: Edit [RootNavigator.tsx](../codex/src/navigation/RootNavigator.tsx), create screen in [src/screens/](../codex/src/screens/)
- **Modify NPC behavior**: [chatgpt.ts](../codex/src/services/openai/chatgpt.ts) (system prompt) + [useTurnConversation.ts](../codex/src/hooks/useTurnConversation.ts) (state flow)
- **Add game mechanics**: Extend [ugc.ts](../codex/src/types/ugc.ts) types + [ugcStorage.ts](../codex/src/storage/ugcStorage.ts)
- **Debug proxy issues**: Check `.../health` endpoint in browser; see `server/openai-proxy.js`
- **Environment/config**: `.env`, `app.json` (Expo config), `tsconfig.json`
