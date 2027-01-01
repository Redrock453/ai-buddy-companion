/* PET-A2: перший вибір живого питомця і догляд за ним.

   Окремий ES5-модуль без зовнішніх залежностей, крім PetState з PET-A1:
   у браузері — window.PetUI (index.html підключає pet-state.js і pet-ui.js
   перед основним скриптом сторінки), у node — module.exports.

   Екран #petOnboarding: дитина сама обирає скін (monster/anime/cat/bunny),
   колір і імʼя (до 20 символів); підтвердження — #petCreate. Без валідного
   стану в localStorage (ключ aiBuddyPet, формат PetState) екран показується
   при запуску, з валідним — ні. #petEdit відкриває вибір знову, не скидаючи
   потреби. Догляд: #petFeed/#petPlay/#petStroke/#petSleep — дії PetState
   (спершу visit, потім сама дія: догляд означає повернення). Відображення:
   #petNameDisplay (імʼя через textContent), #petMood (data-mood + текст),
   смужки потреб. Після довгої відсутності (missing) — «сумував…», а за мить
   — радісна зустріч через PetState.visit.

   Правило з ревʼю A1: таймери лише ПЕРЕМАЛЬОВУЮТЬ стан, обчислений від
   збереженого базового стану — PetState.advance(base, now). у localStorage
   пишемо лише при створенні, зміні вибору, діях дитини, одноразово при
   радісній зустрічі після відсутності та при приході дитини (перший показ
   чи повернення у видиму вкладку) не частіше ніж раз на 5 хвилин —
   візит без догляду теж візит (ревʼю A2). Тіки таймера і закриття
   сторінки нічого не зберігають: енергія не залежить від розбиття часу
   (це гарантують тести A1), тож наступний запуск усе відновлює зі сховища.

   DOM не захардкоджено: init(opts) приймає підставки (getElementById,
   querySelectorAll, storage, now, setInterval/setTimeout) — тому модуль
   можна тестувати в node (app/test_pet_ui.js). Якщо localStorage
   недоступний або кидає винятки — застосунок не падає: сховище замінюється
   памʼяттю в межах сторінки.
*/
(function (root, factory) {
  'use strict';
  var P;
  if (typeof module === 'object' && module.exports) {
    P = require('./pet-state.js');
    module.exports = factory(P);
  } else {
    P = root.PetState;
    root.PetUI = factory(P);
  }
}(typeof window !== 'undefined' ? window : this, function (P) {
  'use strict';

  var W = typeof window !== 'undefined' ? window : {};

  var STORE_KEY = 'aiBuddyPet';
  var NAME_MAX = 20;
  var COLOR_RE = /^#[0-9a-f]{6}$/i;
  var DEFAULT_COLOR = '#7a4fe0';
  var TICK_MS = 5000;      /* як часто перемальовуємо потреби/настрій */
  var WELCOME_MS = 4500;   /* скільки показуємо «сумував…» перед радісною зустріччю */
  /* Прихід дитини (перший показ чи повернення у вкладку) зараховуємо як
     візит не частіше, ніж раз на цей час — часті перезавантаження не
     пишуть сховище задарма (ревʼю A2: візит без догляду теж візит). */
  var ARRIVAL_MIN_MS = 5 * 60 * 1000;

  var TEXT = {
    ru: {
      title: 'Кто будет твоим другом?',
      colorLabel: 'Выбери цвет',
      nameLabel: 'Как его зовут?',
      create: 'Создать друга!',
      nameMissing: 'Сначала введи имя!',
      skins: { monster: 'Монстрик', anime: 'Аниме', cat: 'Котик', bunny: 'Зайка' },
      feed: 'Покормить', play: 'Поиграть', stroke: 'Погладить', sleep: 'Спать', edit: 'Изменить',
      mood: {
        happy: 'Радуюсь!', content: 'Мне хорошо', sad: 'Мне грустно…',
        sleepy: 'Хочу спать…', missing: 'Я так по тебе скучал…'
      },
      /* назви кольорів для aria-label кнопок палітри (доступність) */
      colorNames: {
        '#7a4fe0': 'Фиолетовый', '#ff5f9b': 'Розовый', '#3d6fd6': 'Синий',
        '#2e8b6a': 'Зелёный', '#ff8a3d': 'Оранжевый', '#ffd166': 'Жёлтый'
      },
      welcome: 'Вот и ты! Я так рад тебя видеть!',
      born: 'Ура! Теперь мы друзья!'
    },
    uk: {
      title: 'Хто буде твоїм другом?',
      colorLabel: 'Обери колір',
      nameLabel: 'Як його звати?',
      create: 'Створити друга!',
      nameMissing: 'Спершу введи імʼя!',
      skins: { monster: 'Монстрик', anime: 'Аніме', cat: 'Котик', bunny: 'Зайчик' },
      feed: 'Погодувати', play: 'Погратися', stroke: 'Погладити', sleep: 'Спати', edit: 'Змінити',
      mood: {
        happy: 'Радію!', content: 'Мені добре', sad: 'Мені сумно…',
        sleepy: 'Хочу спати…', missing: 'Я так сумував і скучав за тобою…'
      },
      colorNames: {
        '#7a4fe0': 'Фіолетовий', '#ff5f9b': 'Рожевий', '#3d6fd6': 'Синій',
        '#2e8b6a': 'Зелений', '#ff8a3d': 'Помаранчевий', '#ffd166': 'Жовтий'
      },
      welcome: 'Ось і ти! Я так радий тебе бачити!',
      born: 'Ура! Тепер ми друзі!'
    }
  };

  /* ---- стан модуля ---- */
  var hooks = null;
  var getEl = null;   /* (id) -> елемент або null */
  var qs = null;      /* (root, sel) -> список елементів */
  var store = null;
  var nowFn = null;
  var setIntervalFn = null, setTimeoutFn = null;
  var clearIntervalFn = null, clearTimeoutFn = null;
  var base = null;            /* базовий (збережений) стан; тики його не рухають */
  var onbEl = null;
  var selSkin, selColor;      /* поточний вибір на екрані #petOnboarding */
  var timerOn = false, timerId = null;
  var welcomeTimer = null;

  function lang() {
    try { return (hooks && hooks.lang && hooks.lang()) === 'uk' ? 'uk' : 'ru'; }
    catch (e) { return 'ru'; }
  }
  function txt() { return TEXT[lang()] || TEXT.ru; }
  /* Скіна «за умовчанням» для першого вибору: застосунок підказує
     скін, обраний у налаштуваннях раніше (ревʼю A2: наявні користувачі). */
  function initialSkinId() {
    try {
      if (hooks && hooks.initialSkin) return validSkinId(hooks.initialSkin());
    } catch (e) {}
    return P.SKINS[0];
  }

  /* ---- валідація даних від UI ---- */
  function validSkinId(id) {
    var i, skins = P.SKINS;
    if (typeof id === 'string') {
      for (i = 0; i < skins.length; i++) { if (skins[i] === id) return id; }
    }
    return skins[0];
  }
  function validHex(v) {
    return (typeof v === 'string' && COLOR_RE.test(v)) ? v.toLowerCase() : DEFAULT_COLOR;
  }
  function normalizeName(raw) {
    if (typeof raw !== 'string') return '';
    var t = raw.replace(/^[\s\u00a0]+/, '').replace(/[\s\u00a0]+$/, '');
    if (t.length > NAME_MAX) t = t.slice(0, NAME_MAX);
    return t;
  }

  /* ---- сховище: без localStorage не падаємо ---- */
  function memoryStore() {
    var m = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); }
    };
  }
  function realStore() {
    var ls = null;
    try { if (W.localStorage) ls = W.localStorage; } catch (e) { ls = null; }
    if (!ls) return memoryStore();
    return {
      getItem: function (k) { try { return ls.getItem(k); } catch (e) { return null; } },
      setItem: function (k, v) { try { ls.setItem(k, v); } catch (e) {} }
    };
  }

  /* Читаємо базовий стан. Лише повноцінний стан PetState вважаємо
     питомцем: битий JSON, чужа версія чи відсутні поля — «нема питомця». */
  function readPet() {
    var t = null;
    try { t = store.getItem(STORE_KEY); } catch (e) { t = null; }
    if (typeof t !== 'string' || !t) return null;
    var raw = null;
    try { raw = JSON.parse(t); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') return null;
    if (raw.version !== P.VERSION) return null;
    if (P.serialize(raw) === null) return null;
    return P.deserialize(t, nowFn());
  }

  /* Запис лише за дій користувача (створення, зміна вибору, догляд,
     повернення). Результат дії стає новим базовим станом. */
  function saveState(st) {
    var t = P.serialize(st);
    if (t === null) return false;
    base = st;
    try { store.setItem(STORE_KEY, t); } catch (e) {}
    return true;
  }

  /* ---- дрібні DOM-помічники (усі безпечні без елемента) ---- */
  function el(id) { return getEl(id); }
  function setText(id, t) { var e = getEl(id); if (e) { e.textContent = t; } }
  function setAttr(id, k, v) { var e = getEl(id); if (e && e.setAttribute) e.setAttribute(k, v); }
  function setBar(id, v) {
    var e = getEl(id);
    if (!e || !e.setAttribute) return;
    var pct = Math.round(v);
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    e.setAttribute('style', 'width:' + pct + '%');
  }

  /* Чисте злиття вибору зі станом: без базового — новенький, з базовим —
     збережені потреби й мітки, лише зовнішній вигляд змінюється. */
  function buildState(cur, choice, now) {
    var st = cur ? P.advance(cur, now) : P.create(now);
    if (choice) {
      if (choice.skin) st.skin = validSkinId(choice.skin);
      if (choice.color) st.color = validHex(choice.color);
      if (typeof choice.name === 'string' && choice.name) st.name = normalizeName(choice.name);
    }
    return st;
  }

  /* ---- відображення: обчислюється від базового стану, не пише нічого ---- */
  function render(nowArg) {
    if (!base) return;
    var now = (typeof nowArg === 'number' && isFinite(nowArg)) ? nowArg : nowFn();
    var st = P.advance(base, now);
    var m = P.mood(st, now);
    setText('petNameDisplay', st.name);
    var moodEl = el('petMood');
    if (moodEl) {
      if (moodEl.setAttribute) moodEl.setAttribute('data-mood', m);
      moodEl.textContent = txt().mood[m] || m;
    }
    setBar('petBarHunger', st.needs.hunger);
    setBar('petBarFun', st.needs.fun);
    setBar('petBarEnergy', st.needs.energy);
  }

  function syncBlock() { setAttr('petBlock', 'data-on', base ? '1' : '0'); }
  function onboardingOpen() {
    var e = onbEl;
    return !!(e && e.getAttribute && e.getAttribute('data-open') === '1');
  }
  function showOnboarding(open) {
    if (onbEl && onbEl.setAttribute) onbEl.setAttribute('data-open', open ? '1' : '0');
  }

  function cancelWelcome() {
    if (welcomeTimer) {
      try { clearTimeoutFn(welcomeTimer); } catch (e) {}
      welcomeTimer = null;
    }
  }

  /* ---- локалізація і підсвітка вибору ---- */
  function skinLabelId(id) {
    return 'pickLbl' + id.charAt(0).toUpperCase() + id.slice(1);
  }
  function localizeStatic() {
    var L = txt(), i, skins = P.SKINS;
    setText('petTitle', L.title);
    setText('petColorLabel', L.colorLabel);
    setText('petNameLabel', L.nameLabel);
    setText('petCreate', L.create);
    setText('petFeedLbl', L.feed);
    setText('petPlayLbl', L.play);
    setText('petStrokeLbl', L.stroke);
    setText('petSleepLbl', L.sleep);
    setText('petEditLbl', L.edit);
    for (i = 0; i < skins.length; i++) setText(skinLabelId(skins[i]), L.skins[skins[i]]);
    /* назви кольорів у aria-label кнопок палітри (ревʼю A2: доступність) */
    if (onbEl && L.colorNames) {
      var swatches = qs(onbEl, '[data-pet-color]');
      for (i = 0; i < swatches.length; i++) {
        var hex = String(swatches[i].getAttribute('data-pet-color') || '').toLowerCase();
        if (L.colorNames[hex] && swatches[i].setAttribute) {
          swatches[i].setAttribute('aria-label', L.colorNames[hex]);
        }
      }
    }
  }
  function markSelection() {
    var list, i, v;
    if (!onbEl) return;
    list = qs(onbEl, '[data-pet-skin]');
    for (i = 0; i < list.length; i++) {
      v = list[i].getAttribute('data-pet-skin');
      if (list[i].setAttribute) list[i].setAttribute('aria-pressed', v === selSkin ? 'true' : 'false');
    }
    list = qs(onbEl, '[data-pet-color]');
    for (i = 0; i < list.length; i++) {
      v = String(list[i].getAttribute('data-pet-color') || '').toLowerCase();
      if (list[i].setAttribute) list[i].setAttribute('aria-pressed', v === selColor.toLowerCase() ? 'true' : 'false');
    }
  }

  /* ---- екран вибору ---- */
  function openOnboarding() {
    cancelWelcome(); /* дитина вже тут: автопривітання не потрібне */
    var now = nowFn();
    var st = base ? P.advance(base, now) : P.create(now);
    /* без питомця підставляємо скін з налаштувань (наявні користувачі) */
    selSkin = base ? validSkinId(st.skin) : initialSkinId();
    selColor = validHex(st.color);
    var inp = el('petNameInput');
    if (inp) inp.value = base ? st.name : '';
    setText('petNameMsg', '');
    localizeStatic();
    markSelection();
    showOnboarding(true);
  }

  function onCreate() {
    var wasNew = !base; /* «ми друзі» звучить лише при першому народженні:
                           повторний вибір не вітає новенького (ревʼю A2) */
    var inp = el('petNameInput');
    var raw = (inp && typeof inp.value === 'string') ? inp.value : '';
    var name = normalizeName(raw);
    if (!name) {
      setText('petNameMsg', txt().nameMissing);
      return;
    }
    var now = nowFn();
    var st = buildState(base, { skin: selSkin, color: selColor, name: name }, now);
    if (!saveState(st)) { setText('petNameMsg', txt().nameMissing); return; }
    showOnboarding(false);
    setText('petNameMsg', '');
    syncBlock();
    render(now);
    if (hooks.onPetSaved) { try { hooks.onPetSaved(st); } catch (e) {} }
    if (hooks.say && wasNew) { try { hooks.say(txt().born); } catch (e) {} }
  }

  /* ---- догляд: кожна дія — це і повернення до питомця ---- */
  function act(kind, quiet) {
    if (!base) return null;
    var fn = null;
    if (kind === 'feed') fn = P.feed;
    else if (kind === 'play') fn = P.play;
    else if (kind === 'pet') fn = P.pet;
    else if (kind === 'sleep') fn = P.sleep;
    if (!fn) return null;
    cancelWelcome(); /* дитина з нами: сумування знімає сам догляд */
    var now = nowFn();
    var st = fn(P.visit(base, now), now);
    saveState(st);
    syncBlock();
    render(now);
    if (!quiet && hooks.onCare) { try { hooks.onCare(kind, st); } catch (e) {} }
    return st;
  }

  /* ---- повернення після довгої відсутності ---- */
  function maybeWelcome() {
    if (!base || welcomeTimer) return;
    var now = nowFn();
    if (P.mood(base, now) !== 'missing') return;
    /* Спершу показуємо, що питомець сумував (render уже показав missing),
       а за мить — радісно зустрічаємо і одноразово зберігаємо візит. */
    welcomeTimer = setTimeoutFn(function () {
      welcomeTimer = null;
      var t = nowFn();
      var st = P.visit(base, t);
      saveState(st);
      render(t);
      if (hooks.say) { try { hooks.say(txt().welcome); } catch (e) {} }
    }, WELCOME_MS);
  }

  /* ---- прихід дитини: перший показ або повернення у видиму вкладку ---- */
  /* PET-A2 (ревʼю): сам прихід — теж візит. Розмова без догляду не рухала
     lastVisit, тож дитина, що заходила вчора й лише балакала, за 8 годин
     дожидалася б «сумую» просто під час гри. Якщо питомець уже сумує —
     лишаємо радісну зустріч (maybeWelcome); інакше оновлюємо мітку візиту,
     і не частіше ніж раз на ARRIVAL_MIN_MS — перезавантаження не пишуть
     сховище задарма. */
  function onArrival() {
    if (!base) return;
    var now = nowFn();
    if (P.mood(base, now) === 'missing') { maybeWelcome(); return; }
    if (now - base.lastVisit < ARRIVAL_MIN_MS) return;
    var st = P.visit(base, now);
    saveState(st);
    render(now);
  }
  function onResume() {
    if (!base) return;
    render();
    onArrival();
  }

  /* ---- таймер: лише перемальовує стан від базового ---- */
  function startTimer() {
    if (timerOn) return;
    timerOn = true;
    timerId = setIntervalFn(function () { render(); }, TICK_MS);
  }

  /* ---- кліки: один делегований слухач на контейнер ---- */
  function handleNode(t) {
    var v;
    if (!t || !t.getAttribute) return false;
    v = t.getAttribute('data-pet-skin');
    if (v) { selSkin = validSkinId(v); markSelection(); return true; }
    v = t.getAttribute('data-pet-color');
    if (v) { selColor = validHex(v); markSelection(); return true; }
    if (t.id === 'petCreate') { onCreate(); return true; }
    if (t.id === 'petEdit') { openOnboarding(); return true; }
    if (t.id === 'petFeed') { act('feed'); return true; }
    if (t.id === 'petPlay') { act('play'); return true; }
    if (t.id === 'petStroke') { act('pet'); return true; }
    if (t.id === 'petSleep') { act('sleep'); return true; }
    return false;
  }
  function delegate(container, e) {
    var t = e && e.target;
    while (t && t !== container) {
      if (handleNode(t)) return;
      t = t.parentNode;
    }
  }
  function attach(e, fn) {
    if (e && e.addEventListener) { try { e.addEventListener('click', fn); } catch (err) {} }
  }

  /* ---- синхронізація зі старим перемикачем скінів і батьківським меню ---- */
  function setPetSkin(id) {
    if (!base) return;
    var skin = validSkinId(id);
    if (skin === base.skin) return;
    var now = nowFn();
    var st = P.advance(base, now);
    st.skin = skin;
    saveState(st);
    render(now);
  }
  function setPetName(raw) {
    if (!base) return;
    var name = normalizeName(raw);
    if (!name || name === base.name) return;
    var now = nowFn();
    var st = P.advance(base, now);
    st.name = name;
    saveState(st);
    render(now);
  }

  /* ---- init ---- */
  function init(opts) {
    opts = opts || {};
    hooks = {
      lang: opts.lang || null,
      initialSkin: opts.initialSkin || null,
      onPetSaved: opts.onPetSaved || null,
      onCare: opts.onCare || null,
      say: opts.say || null
    };
    var d = opts.doc || (typeof document !== 'undefined' ? document : null);
    getEl = opts.getElementById || function (id) { return d ? d.getElementById(id) : null; };
    qs = opts.querySelectorAll || function (rootEl, sel) {
      if (rootEl && rootEl.querySelectorAll) {
        try { return rootEl.querySelectorAll(sel); } catch (e) { return []; }
      }
      return [];
    };
    store = opts.storage || realStore();
    nowFn = opts.now || function () { return (W.Date && W.Date.now) ? W.Date.now() : 0; };
    setIntervalFn = opts.setInterval || function (fn, ms) { return W.setInterval ? W.setInterval(fn, ms) : 0; };
    clearIntervalFn = opts.clearInterval || function (id) { if (W.clearInterval) { try { W.clearInterval(id); } catch (e) {} } };
    setTimeoutFn = opts.setTimeout || function (fn, ms) { return W.setTimeout ? W.setTimeout(fn, ms) : 0; };
    clearTimeoutFn = opts.clearTimeout || function (id) { if (W.clearTimeout) { try { W.clearTimeout(id); } catch (e) {} } };

    if (timerOn) { clearIntervalFn(timerId); timerOn = false; timerId = null; }
    cancelWelcome();

    onbEl = el('petOnboarding');
    base = readPet();
    selSkin = initialSkinId();
    selColor = DEFAULT_COLOR;
    if (base) {
      selSkin = validSkinId(base.skin);
      selColor = validHex(base.color);
    }
    syncBlock();
    localizeStatic();
    markSelection(); /* підставлений скін одразу підсвічений */
    showOnboarding(!!base ? false : true);
    attach(onbEl, function (e) { delegate(onbEl, e); });
    var row = el('petRow');
    attach(row, function (e) { delegate(row, e); });
    render();
    startTimer();
    if (base) onArrival();
    return api;
  }

  var api = {
    init: init,
    getState: function () { return base ? P.advance(base, nowFn()) : null; },
    hasPet: function () { return !!base; },
    isOnboarding: function () { return onboardingOpen(); },
    act: act,
    setPetSkin: setPetSkin,
    setPetName: setPetName,
    onResume: onResume,
    isWelcoming: function () { return !!welcomeTimer; },
    refresh: function () { localizeStatic(); syncBlock(); render(); },
    normalizeName: normalizeName,
    validColor: validHex,
    moodText: function (m, l) {
      var L = TEXT[l === 'uk' ? 'uk' : 'ru'];
      return (L.mood && L.mood[m]) || String(m || '');
    },
    buildState: buildState,
    TEXT: TEXT
  };
  return api;
}));
