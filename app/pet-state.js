/* PET-A1: модель даних і машина станів живого питомця.

   Стан — звичайний обʼєкт, який серіалізується в JSON:
     {
       version: 1,                                   // формат даних
       skin: 'monster',                              // один із SKINS
       color: '#7a4fe0',                             // колір акцентів (для UI)
       name: 'Buddy',                               // загальне імʼя компаньйона
       needs: { hunger: 100, fun: 100, energy: 100 },// 0..100, 100 = задоволено
       lastUpdate: <мс>,                             // коли останній раз рухалися потреби
       lastVisit: <мс>                               // коли останній раз бачилися
     }

   Чисті функції: вхідний стан не мутується, результат — новий стан:
     create(now)             — початковий стан;
     advance(state, now)     — спад потреб за час, що минув (й поки сторінка закрита);
     feed(state, now)        — погодувати: ситість угору;
     play(state, now)        — погратися: веселість угору;
     pet(state, now)         — погладити: трохи веселості;
     sleep(state, now)       — вкласти спати: енергія угору;
     visit(state, now)       — до питомця повернулися (знімає 'missing');
     mood(state, now)        — 'happy' | 'content' | 'sad' | 'sleepy' | 'missing';
     serialize(state)        — стан у рядку JSON; невалідний вхід дає null;
     deserialize(text, now)  — відновити стан з урахуванням часу відсутності;
                               биті чи порожні дані дають початковий стан без винятку.

   Потреби: hunger — ситість, fun — веселість, energy — енергія.
   Енергія — єдина потреба, що вміє відновлюватися: дія sleep наповнює її,
   а виснажений за довгої відсутності питомець засинає сам і висплюється
   лише частково (до SLEEP_MAX, не до 100), тож повернення не заставає
   його назавжди сонним.
   'missing' (сумує за хазяїном) — від приблизно 8 годин без візиту; через
   кілька хвилин відсутності його бути не може, а після visit воно зникає.
   Дії догляду (feed/play/pet/sleep) самі 'missing' не знімають: спершу
   visit (UI кличе його при поверненні до питомця), потім догляд.
   Мітки часу з майбутнього (годинник пристрою був попереду, а потім його
   виправили) обрізаються до now — інакше вони б «заморозили» і спад, і
   сумування до тієї пори, поки реальний час не наздожене мітку.

   ES5, без залежностей. У браузері: window.PetState. У node: module.exports.
*/
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PetState = factory();
  }
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var VERSION = 1;
  var SKINS = ['monster', 'anime', 'cat', 'bunny'];
  var DEFAULT_SKIN = 'monster';
  var DEFAULT_NAME = 'Buddy';
  var DEFAULT_COLOR = '#7a4fe0';

  var HOUR = 60 * 60 * 1000;

  /* Спад потреб: пунктів за годину. */
  var DECAY_PER_HOUR = { hunger: 4, fun: 6, energy: 3 };

  /* Від стількох часу без візиту питомець сумує за хазяїном. */
  var MISSING_AFTER_MS = 8 * HOUR;

  /* Пороги настрою. */
  var SAD_BELOW = 25;
  var SLEEPY_BELOW = 25;
  var HAPPY_ABOVE = 70;

  /* Наскільки дії піднімають потреби. */
  var FEED_RAISE = 30;
  var PLAY_RAISE = 25;
  var PET_RAISE = 8;
  var SLEEP_RAISE = 40;

  /* Самостійний сон виснаженого питомця за відсутності: швидкість
     відновлення і межа, до якої він висплюється сам (повністю енергію
     наповнює лише дія sleep). */
  var SLEEP_RECOVER_PER_HOUR = 4;
  var SLEEP_MAX = 60;

  /* Обмеження для даних від UI. */
  var NAME_MAX = 20;
  var COLOR_RE = /^#[0-9a-f]{6}$/i;

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function validSkin(id) {
    var i;
    if (typeof id !== 'string') return DEFAULT_SKIN;
    for (i = 0; i < SKINS.length; i++) { if (SKINS[i] === id) return id; }
    return DEFAULT_SKIN;
  }

  /* Колір — лише '#rrggbb', інакше типовий: усе інше може нести сміття в CSS. */
  function validColor(v) {
    if (typeof v !== 'string' || !COLOR_RE.test(v)) return DEFAULT_COLOR;
    return v.toLowerCase();
  }

  /* Імʼя — короткий непорожній рядок, інакше типове. */
  function validName(v) {
    if (typeof v !== 'string') return DEFAULT_NAME;
    var t = v.trim();
    if (!t || t.length > NAME_MAX) return DEFAULT_NAME;
    return t;
  }

  /* Приводить будь-що до валідного стану; сміття дає null.
     Завжди повертає нові обʼєкти, тож далі їх можна сміливо міняти. */
  function normalize(state) {
    if (!state || typeof state !== 'object') return null;
    if (!state.needs || typeof state.needs !== 'object') return null;
    if (!isNum(state.needs.hunger) || !isNum(state.needs.fun) || !isNum(state.needs.energy)) return null;
    if (!isNum(state.lastUpdate) || !isNum(state.lastVisit)) return null;
    if (!isNum(state.version)) return null; /* без версії формат вважаємо битим */
    return {
      version: state.version,
      skin: validSkin(state.skin),
      color: validColor(state.color),
      name: validName(state.name),
      needs: {
        hunger: clamp(state.needs.hunger, 0, 100),
        fun: clamp(state.needs.fun, 0, 100),
        energy: clamp(state.needs.energy, 0, 100)
      },
      lastUpdate: state.lastUpdate,
      lastVisit: state.lastVisit
    };
  }

  function create(now) {
    var t = isNum(now) ? now : 0;
    return {
      version: VERSION,
      skin: DEFAULT_SKIN,
      color: DEFAULT_COLOR,
      name: DEFAULT_NAME,
      needs: { hunger: 100, fun: 100, energy: 100 },
      lastUpdate: t,
      lastVisit: t
    };
  }

  /* Енергія за hours годин: поки є сили — спадає, як звичайно; на нулі
     питомець засинає сам і висплюється лише частково, до SLEEP_MAX. */
  function moveEnergy(energy, hours) {
    var awake = energy / DECAY_PER_HOUR.energy; /* годин до виснаження */
    if (hours <= awake) return energy - DECAY_PER_HOUR.energy * hours;
    return Math.min(SLEEP_MAX, (hours - awake) * SLEEP_RECOVER_PER_HOUR);
  }

  /* Спад потреб за час, що минув від lastUpdate до now. */
  function advance(state, now) {
    var s = normalize(state);
    if (!s) return create(now);
    if (!isNum(now)) return s;
    /* Годинник міг бути попереду: мітки з майбутнього підтягуємо до зараз,
       інакше спад і сумування застрягнуть до наздогнання мітки. */
    if (s.lastUpdate > now) s.lastUpdate = now;
    if (s.lastVisit > now) s.lastVisit = now;
    var elapsed = now - s.lastUpdate;
    if (!(elapsed > 0)) return s;
    var hours = elapsed / HOUR;
    return {
      version: s.version,
      skin: s.skin,
      color: s.color,
      name: s.name,
      needs: {
        hunger: clamp(s.needs.hunger - DECAY_PER_HOUR.hunger * hours, 0, 100),
        fun: clamp(s.needs.fun - DECAY_PER_HOUR.fun * hours, 0, 100),
        energy: clamp(moveEnergy(s.needs.energy, hours), 0, 100)
      },
      lastUpdate: now,
      lastVisit: s.lastVisit
    };
  }

  /* Спільне для дій: спочатку спад до моменту дії, потім ефект дії. */
  function act(state, now, need, raise) {
    var s = advance(state, now);
    s.needs[need] = clamp(s.needs[need] + raise, 0, 100);
    return s;
  }

  function feed(state, now) { return act(state, now, 'hunger', FEED_RAISE); }
  function play(state, now) { return act(state, now, 'fun', PLAY_RAISE); }
  function pet(state, now) { return act(state, now, 'fun', PET_RAISE); }
  function sleep(state, now) { return act(state, now, 'energy', SLEEP_RAISE); }

  function visit(state, now) {
    var s = advance(state, now);
    if (isNum(now) && now > s.lastVisit) s.lastVisit = now;
    return s;
  }

  function mood(state, now) {
    var s = advance(state, now);
    if (isNum(now) && now - s.lastVisit >= MISSING_AFTER_MS) return 'missing';
    if (s.needs.hunger < SAD_BELOW || s.needs.fun < SAD_BELOW) return 'sad';
    if (s.needs.energy < SLEEPY_BELOW) return 'sleepy';
    if (s.needs.hunger >= HAPPY_ABOVE && s.needs.fun >= HAPPY_ABOVE &&
        s.needs.energy >= HAPPY_ABOVE) return 'happy';
    return 'content';
  }

  function serialize(state) {
    var s = normalize(state);
    /* Сміття не перетворюємо на «стан із нульовим часом»: невалідного
       стану нема що зберігати, тож UI отримує null і лишає сховище
       порожнім (deserialize(null) дасть початковий стан). */
    return s ? JSON.stringify(s) : null;
  }

  function deserialize(text, now) {
    var s = null;
    if (typeof text === 'string' && text) {
      var raw = null;
      try { raw = JSON.parse(text); } catch (e) { raw = null; }
      s = normalize(raw);
      if (s && s.version !== VERSION) s = null;
    }
    if (!s) return create(now);
    return advance(s, now);
  }

  return {
    VERSION: VERSION,
    SKINS: SKINS,
    DECAY_PER_HOUR: DECAY_PER_HOUR,
    MISSING_AFTER_MS: MISSING_AFTER_MS,
    SLEEP_RAISE: SLEEP_RAISE,
    SLEEP_RECOVER_PER_HOUR: SLEEP_RECOVER_PER_HOUR,
    SLEEP_MAX: SLEEP_MAX,
    create: create,
    advance: advance,
    feed: feed,
    play: play,
    pet: pet,
    sleep: sleep,
    visit: visit,
    mood: mood,
    serialize: serialize,
    deserialize: deserialize
  };
}));
