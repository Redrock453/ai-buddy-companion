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
     visit(state, now)       — до питомця повернулися;
     mood(state, now)        — 'happy' | 'content' | 'sad' | 'sleepy' | 'missing';
     serialize(state)        — стан у рядку JSON;
     deserialize(text, now)  — відновити стан з урахуванням часу відсутності;
                               биті чи порожні дані дають початковий стан без винятку.

   Потреби: hunger — ситість, fun — веселість, energy — енергія.
   'missing' (сумує за хазяїном) — від приблизно 8 годин без візиту; через
   кілька хвилин відсутності його бути не може, а після visit воно зникає.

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

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function validSkin(id) {
    var i;
    if (typeof id !== 'string') return DEFAULT_SKIN;
    for (i = 0; i < SKINS.length; i++) { if (SKINS[i] === id) return id; }
    return DEFAULT_SKIN;
  }

  /* Приводить будь-що до валідного стану; сміття дає null.
     Завжди повертає нові обʼєкти, тож далі їх можна сміливо міняти. */
  function normalize(state) {
    if (!state || typeof state !== 'object') return null;
    if (!state.needs || typeof state.needs !== 'object') return null;
    if (!isNum(state.needs.hunger) || !isNum(state.needs.fun) || !isNum(state.needs.energy)) return null;
    if (!isNum(state.lastUpdate) || !isNum(state.lastVisit)) return null;
    return {
      version: isNum(state.version) ? state.version : VERSION,
      skin: validSkin(state.skin),
      color: typeof state.color === 'string' ? state.color : DEFAULT_COLOR,
      name: typeof state.name === 'string' ? state.name : DEFAULT_NAME,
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

  /* Спад потреб за час, що минув від lastUpdate до now. */
  function advance(state, now) {
    var s = normalize(state);
    if (!s) return create(now);
    if (!isNum(now)) return s;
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
        energy: clamp(s.needs.energy - DECAY_PER_HOUR.energy * hours, 0, 100)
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
    if (!s) s = create(0);
    return JSON.stringify(s);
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
    create: create,
    advance: advance,
    feed: feed,
    play: play,
    pet: pet,
    visit: visit,
    mood: mood,
    serialize: serialize,
    deserialize: deserialize
  };
}));
