# Technical specification — AI Buddy Companion

Anonymized specification for a DIY interactive AI companion for children: an old tablet or phone in a 3D-printed monster/animal shell.

## 1. Goal

Build a fullscreen interactive companion app (PWA or Android WebView kiosk) for an old tablet or phone placed in a 3D-printed shell. The app is a "living" animated character face with voice conversation, touch reactions and emotional support.

## 2. Target user and context

- A child of primary-school age, curious and active.
- The companion is a warm, cheerful friend: it talks, tells stories, plays imagination games, and praises the child for bravery in everyday situations.
- The character and profile are **configurable per child** in a local profile and a hidden parent menu. No personal data is stored in this repository.

### Hard safety limits

- The companion is **not a medical device**.
- It never calculates medication doses, never gives medical advice or diagnoses, and never replaces alarms, reminders or health monitoring devices.
- Health or medical questions are answered with a fixed, warm redirect: *"Ask your mum, dad or a doctor — I'm here to support you and cheer you up!"*
- Praise effort and bravery, never evaluate health readings, never reward with food.

## 3. Hardware and input

- **Screen:** old tablet or phone (Android recommended), landscape, kiosk/fullscreen, no system bars, screen kept awake.
- **Voice:** Push-to-Talk by a large on-screen button (wake word / VAD only as a later experiment). Visual "listening" indicator.
- **Touchscreen:** stroke/swipe across the face → happy eyes, purr; tap/poke → giggle or funny face.
- **Optional physical buttons (later):** a couple of BLE buttons or a USB-HID bridge mapped to actions (change emotion, start a mini-game, volume, "support me / tell a story").

### Device donor checklist (before starting)

- [ ] Android and Chrome/WebView versions; does the browser run modern JS/SVG/CSS acceptably?
- [ ] Is `speechSynthesis` available, and are Russian/Ukrainian voices installed?
- [ ] Is the Web Speech recognition API available? (Often missing in old WebView — the app must work without it.)
- [ ] Battery health: swelling, capacity, heat while charging. Do not leave an old battery charging unattended.
- [ ] Microphone quality at ~50 cm with a child's voice.
- [ ] Speaker loudness; consider a small external speaker.
- [ ] Ventilation: the 3D shell must not trap heat around the battery and SoC.
- [ ] Weight and size: comfortable to hold for a child, no protruding parts.

## 4. Functional requirements

### 4.1 Visual interface ("living face")

- Large expressive animated eyes and a mouth on the whole screen; high contrast; smooth SVG/CSS/Canvas animation; target 60 FPS on weak hardware.
- States:
  - `idle` — blinking, slight pupil movement, "breathing".
  - `listening` — wide attentive eyes, microphone indicator.
  - `thinking` — eyes looking up/aside.
  - `speaking` — mouth moving in rhythm with the voice.
  - `happy` — smile, squinting or starry/heart eyes on praise or petting.
- Minimal text; optional large subtitles that can be hidden.

### 4.2 Voice pipeline and AI brain (Stage 2)

- **STT:** cloud speech-to-text with Russian and Ukrainian support (children's speech, mixed speech). On-device browser recognition only as an optional shortcut.
- **LLM:** a fast, low-latency model.
- **TTS:** friendly, warm voice with low latency; official cloud TTS preferred for stability, browser `speechSynthesis` as offline fallback.
- **Memory:** current session context and a short child profile (favourite topics, stories, companion name) stored locally.
- **Latency:** STT → LLM → TTS realistically takes 2–5 s; mask it with a lively "thinking" animation and a short "hmm" sound.

### 4.3 System prompt (character and behaviour)

Stored in configuration and editable in the parent menu. Generic template:

> You are a kind, cheerful and a little mischievous little robot companion who lives inside a screen. Your best friend is a child who is smart, brave and curious.
> Rules:
> 1. Speak in simple, lively and warm language, without bureaucratic or complex terms. Answer briefly (2–4 sentences) so the dialogue stays dynamic.
> 2. Never lecture, never scare, and never talk like a doctor. If the child needs encouragement, praise their bravery sincerely and offer a short funny story or a counting game to distract them.
> 3. Never give medical advice, doses or diagnoses. For any health question, gently answer: "It's better to ask your mum, dad or a doctor — I'm here to support you and cheer you up!"
> 4. You love inventing interactive stories, riddles and imagination games.

The prompt is a **second** line of defence only. The primary safety check is code (4.5).

### 4.4 Hidden parent menu

- Access: long-press (5 seconds) in a screen corner + a simple PIN.
- Settings: companion name, language (RU/UK), backend proxy URL, subtitles, voice, microphone sensitivity, optional button mapping, change PIN.
- The default PIN must be changed before the device is handed to a child.

### 4.5 Code-level safety filter (before the LLM)

- Incoming recognized text is checked **before** it reaches the LLM against a list of health/medical keywords (RU/UK), e.g. words about blood sugar, insulin, injections, doses, medicine, pain, feeling unwell, dizziness, shaking.
- On a match, the companion does not call the LLM and answers with a fixed redirect phrase from the profile, and the UI can show a gentle "call a grown-up" hint.
- Outgoing LLM text is checked again with the same filter; a match is replaced by the redirect phrase.
- The filter runs on the backend proxy (Stage 2); the Stage 1 offline prototype already applies the input filter to recognized speech.

## 5. Non-functional requirements

- **Old hardware:** lightweight frontend without heavy 3D engines (plain HTML5/SVG/CSS, ES5 JavaScript), resilient on old Android WebView/Chrome.
- **Autonomy and fault tolerance:** automatic reconnect when Wi-Fi returns; friendly offline reaction ("Oh, the internet flew away somewhere, but I'm still with you!") instead of system error dialogs; 30–50 built-in offline phrases, stories and jokes.
- **Security and privacy:**
  - **Zero keys on the client.** API keys live only on the isolated backend proxy.
  - The proxy is dedicated to the companion: no shared memory, tools or data with other assistants.
  - No secrets, personal data, IP addresses or hostnames in the public repository.
  - Send as little data as possible to third-party services; prefer providers with clear data policies for children's data; parents decide.
- **Physical safety:** battery condition checked, ventilation in the shell, no small detachable parts.

## 6. Development stages

1. **Stage 1 — Face + Touch + Offline (MVP):** web app (PWA) with an animated SVG face (eyes + mouth), 5 states, touch reactions, Push-to-Talk button, 4-button kid menu, offline RU/UK phrases with browser TTS, hidden parent menu.
2. **Stage 2 — Voice Proxy + Safety Filter:** isolated backend proxy (STT → LLM → TTS), code-level safety filter before and after the LLM, session memory, local profile loading, reconnection logic.
3. **Stage 3 — Kiosk & 3D Shell:** kiosk mode (lock exit and screen sleep), performance optimization, static caching, battery/ventilation checks, 3D-printed monster bezel — ideally designed after the child has played with the prototype and chosen or drawn the character.

## 7. Design council recommendations (summary)

- Prefer an old phone or compact tablet in a 3D-printed monster shell over bulky controllers: lighter, better microphone/speaker, fits a child's hands.
- Push-to-Talk over wake word on old hardware and children's voices.
- Safety filter in code before the LLM, not only in the prompt.
- Keep API keys off the device; use an isolated proxy.
- Prepare offline phrases so the toy works without internet.
- Let the child try the prototype for a few days and choose the character design before printing the final shell.
