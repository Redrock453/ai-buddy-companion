# AI Buddy Companion

**DIY interactive AI robot companion for kids** — an old tablet or phone inside a 3D-printed monster/animal shell, with a big animated face, touch reactions and a friendly voice.

**DIY інтерактивний ІІ-компаньйон для дітей** — старий планшет або телефон у 3D-друкованому корпусі-монстрику з великою анімованою мордочкою, реакціями на дотики та дружнім голосом.

**Самодельный интерактивный ИИ-компаньон для детей** — старый планшет или телефон в 3D-печатном корпусе-монстрике с большой анимированной мордочкой, реакциями на касания и дружелюбным голосом.

> Status: **Stage 1 prototype** — animated face, touch reactions and offline phrases. No network calls, no keys.
>
> The companion is a toy and a friendly conversation partner. It is **not a medical device**: it gives no medical advice and redirects health questions to parents or a doctor.

---

## Why

Ready-made talking toy robots are scripted, rarely speak Ukrainian or Russian well, and give parents no control over what the toy says to a child. This project builds a companion tuned to one specific child: a character the child helps design, a warm personality, configurable safety rules, and full control over the software.

## What it looks like

- An old tablet or phone in landscape orientation.
- A 3D-printed bezel shaped like a monster or animal (ears, horns, paws) around the screen, so the screen becomes the creature's face: eyes and mouth.
- A lightweight fullscreen web app (PWA) drawing the face with plain SVG/CSS — no heavy 3D engines, smooth even on old hardware.

## Architecture

```
┌──────────────────────────────┐        ┌───────────────────────────────┐
│  Old tablet / phone          │        │  Isolated backend proxy       │
│  (3D-printed monster shell)  │ HTTPS  │  (Stage 2, self-hosted)       │
│                              │ ─────► │  - holds all API keys         │
│  PWA face (SVG, ES5 JS)      │        │  - safety filter BEFORE LLM   │
│  Push-to-Talk button         │ ◄───── │  - STT → LLM → TTS pipeline   │
│  Offline phrases & stories   │        │  - no shared memory/tools     │
│  Parent menu (PIN)           │        └───────────────────────────────┘
└──────────────────────────────┘
```

Key principles:

- **Lightweight face** — inline SVG with CSS/JS animation, ES5 syntax, no dependencies, works in old Android Chrome/WebView.
- **Push-to-Talk** instead of a wake word — reliable on old hardware and with children's voices.
- **Safety in code, before the LLM** — health/medical phrases are caught by a keyword filter and answered with a fixed warm redirect to parents/doctor.
- **Zero keys on the client** — the device only knows the URL of your own backend proxy; keys live on the server.
- **Offline-first** — built-in stories, games, support phrases and jokes, spoken with the browser `speechSynthesis` voice when available, so the toy stays alive without internet.

## Repository layout

```
.
├── README.md
├── LICENSE
├── app/
│   ├── index.html        # Stage 1 prototype: face, touch, menu, offline voice, parent menu
│   └── manifest.json     # PWA manifest
├── config/
│   └── profile.example.json   # generic companion profile template (copy to profile.local.json)
└── docs/
    └── SPEC.md           # anonymized technical specification
```

## Character skins

Four switchable faces, drawn as inline SVG and animated by the same state machine:

| Skin | RU | UK | Look |
| --- | --- | --- | --- |
| `monster` | Монстрик | Монстрик | Fluffy purple monster with big blue eyes |
| `cat` | Котик | Котик | Orange/cream cat, green eyes, whiskers, `:3` mouth |
| `bunny` | Зайка | Зайчик | Pink bunny shell with tall ears and starry purple eyes |
| `anime` | Аниме | Аніме | Kawaii face with sparkly purple galaxy eyes, lashes and a joyful smile |

Tap the pill in the top-left corner to choose a skin. The choice is saved in `localStorage`; the parent menu also has a default-skin selector.

## Live demo

The prototype is published with GitHub Pages: <https://redrock453.github.io/ai-buddy-companion/> (opens `app/`).

## Try the Stage 1 prototype

No build step is required.

```bash
git clone https://github.com/Redrock453/ai-buddy-companion.git
cd ai-buddy-companion
python3 -m http.server 8000
# open http://localhost:8000/app/ in a browser
```

You can also open `app/index.html` directly from disk.

### Controls

| Action | Reaction |
| --- | --- |
| Swipe / stroke across the face | Happy squinting eyes, purr, warm phrase |
| Tap / poke the face | Playful giggle and a funny face |
| **Говорить / Говорити** (Push-to-Talk) | Listening animation; speech is recognized if the browser supports it, otherwise the companion answers with an offline phrase |
| **Сказка / Казка** | Tells a short offline story |
| **Игра / Гра** | Offline riddle or imagination game |
| **Поддержка / Підтримка** | Warm encouraging phrase |
| **Смешинка / Смішинка** | Offline joke |
| Long-press top-right corner for 5 s + PIN | Parent menu |

### Parent menu

Hold the top-right corner of the screen for 5 seconds and enter the PIN.
The default PIN is `1234` — **change it before giving the device to a child.**

Settings: companion name, language (RU/UK), backend proxy URL (for Stage 2), subtitles on/off, voice on/off, change PIN. Settings are stored only in the browser's `localStorage` on the device.

### Custom profile

Copy `config/profile.example.json` to `config/profile.local.json` (git-ignored) and adapt the companion name, language, voice settings, safety redirect phrases and offline content to your child. The Stage 1 prototype ships with the same generic defaults built in; loading a profile file is planned for Stage 2.

## Roadmap

- [x] **Stage 1 — Face + Touch + Offline.** Animated face (eyes + mouth) with 4 switchable skins (monster, cat, bunny, anime), 5 states (`idle`, `listening`, `thinking`, `speaking`, `happy`), touch reactions, Push-to-Talk button, 4-button kid menu, offline RU/UK phrases, browser TTS fallback, hidden parent menu.
- [ ] **Stage 2 — Voice Proxy + Safety Filter.** Isolated backend proxy (STT → LLM → TTS), server-side safety filter before the LLM, session memory, loading the local profile, no keys on the device.
- [ ] **Stage 3 — Kiosk & 3D Shell.** Kiosk/fullscreen mode on the tablet (no system bars, screen kept awake), performance tuning and static caching, battery and ventilation checks, 3D-printed monster bezel designed together with the child.

## Privacy

This repository is intentionally generic: it contains no personal data about any child, no server addresses and no secrets. Personal profiles stay on the device in `config/profile.local.json` or `localStorage`.

## License

[MIT](LICENSE)
