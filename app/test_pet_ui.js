/* PET-A2: тести інтерфейсу живого питомця (app/pet-ui.js).

   Запуск: node app/test_pet_ui.js
   Лише вбудований assert, без мережі й зовнішніх залежностей.
   Браузера не треба: DOM, сховище і таймери підставляються заглушками
   через PetUI.init(opts), годинник керований (T), тож усе детерміновано.
*/
var assert = require('assert');
var P = require('./pet-state.js');
var PetUI = require('./pet-ui.js');

var HOUR = 60 * 60 * 1000;
var MIN = 60 * 1000;
var T0 = Date.UTC(2027, 0, 2, 12, 0, 0);

var checks = 0;
var fails = 0;

function ok(cond, msg) {
  checks = checks + 1;
  if (cond) return;
  fails = fails + 1;
  console.log('FAIL: ' + msg);
}

/* ---------- заглушки ---------- */
function mkEl(id) {
  return {
    id: id || '',
    attrs: {},
    handlers: {},
    value: '',
    textContent: '',
    parentNode: null,
    addEventListener: function (t, f) {
      this.handlers[t] = this.handlers[t] || [];
      this.handlers[t].push(f);
    },
    setAttribute: function (k, v) { this.attrs[k] = String(v); },
    getAttribute: function (k) { return (k in this.attrs) ? this.attrs[k] : null; },
    fire: function (t, target) {
      var hs = this.handlers[t] || [];
      for (var i = 0; i < hs.length; i++) hs[i]({ target: target || this });
    }
  };
}

var ELEMENT_IDS = [
  'petOnboarding', 'petRow', 'petTitle', 'petColorLabel', 'petNameLabel', 'petCreate',
  'petNameInput', 'petNameMsg', 'petNameDisplay', 'petMood', 'petBlock',
  'petBarHunger', 'petBarFun', 'petBarEnergy',
  'petFeedLbl', 'petPlayLbl', 'petStrokeLbl', 'petSleepLbl', 'petEditLbl',
  'pickLblMonster', 'pickLblAnime', 'pickLblCat', 'pickLblBunny'
];

function mkEnv(T) {
  var els = {};
  var env = {
    T: T, els: els, langV: 'ru', sayCalls: [], saved: [], cared: [],
    intervals: [], timeouts: []
  };
  function el(id) { if (!els[id]) els[id] = mkEl(id); return els[id]; }
  var i;
  for (i = 0; i < ELEMENT_IDS.length; i++) el(ELEMENT_IDS[i]);
  env.el = el;
  env.storage = {
    m: {},
    writes: 0,
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(this.m, k) ? this.m[k] : null; },
    setItem: function (k, v) { this.writes = this.writes + 1; this.m[k] = String(v); }
  };
  env.getElementById = function (id) { return els[id] || null; };
  env.querySelectorAll = function (root, sel) {
    var attr = sel === '[data-pet-skin]' ? 'data-pet-skin'
      : sel === '[data-pet-color]' ? 'data-pet-color' : null;
    var out = [], k;
    if (!attr) return out;
    for (k in els) { if (els[k].attrs[attr]) out.push(els[k]); }
    return out;
  };
  env.now = function () { return env.T; };
  env.setInterval = function (fn, ms) { env.intervals.push(fn); return env.intervals.length; };
  env.clearInterval = function (id) { if (id && env.intervals[id - 1]) env.intervals[id - 1] = null; };
  env.setTimeout = function (fn, ms) {
    env.timeouts.push({ fn: fn, ms: ms, dead: false });
    return env.timeouts.length;
  };
  env.clearTimeout = function (id) { if (id && env.timeouts[id - 1]) env.timeouts[id - 1].dead = true; };
  env.tick = function () {
    for (var j = 0; j < env.intervals.length; j++) { if (env.intervals[j]) env.intervals[j](); }
  };
  env.liveTimeouts = function () {
    var out = [], j;
    for (j = 0; j < env.timeouts.length; j++) { if (env.timeouts[j] && !env.timeouts[j].dead) out.push(env.timeouts[j]); }
    return out;
  };
  return env;
}

function boot(env) {
  return PetUI.init({
    getElementById: env.getElementById,
    querySelectorAll: env.querySelectorAll,
    storage: env.storage,
    now: env.now,
    setInterval: env.setInterval,
    clearInterval: env.clearInterval,
    setTimeout: env.setTimeout,
    clearTimeout: env.clearTimeout,
    lang: function () { return env.langV; },
    onPetSaved: function (st) { env.saved.push(st); },
    onCare: function (kind) { env.cared.push(kind); },
    say: function (t) { env.sayCalls.push(t); }
  });
}

function addSkinBtn(env, id, skin) {
  var b = env.el(id);
  b.attrs['data-pet-skin'] = skin;
  b.parentNode = env.els['petOnboarding'];
  return b;
}
function addColorBtn(env, id, hex) {
  var b = env.el(id);
  b.attrs['data-pet-color'] = hex;
  b.parentNode = env.els['petOnboarding'];
  return b;
}
function clickOnb(env, target) { env.els['petOnboarding'].fire('click', target); }
function clickRow(env, target) { env.els['petRow'].fire('click', target); }
function setName(env, v) { env.els['petNameInput'].value = v; }
function createPet(env) { clickOnb(env, env.els['petCreate']); }
function petRaw(env) { return JSON.parse(env.storage.m['aiBuddyPet']); }

/* стан «руками»: потреби задані, від візиту минуло sinceVisit мс */
function craftPet(hunger, fun, energy, sinceVisit, T) {
  var st = P.create(T - (sinceVisit || 0));
  st.skin = 'cat';
  st.color = '#3d6fd6';
  st.name = 'Мурчик';
  st.needs = { hunger: hunger, fun: fun, energy: energy };
  st.lastUpdate = T - (sinceVisit || 0);
  return st;
}

/* ---------- 0. експорт і тексти ---------- */
['init', 'getState', 'hasPet', 'isOnboarding', 'act', 'setPetSkin', 'setPetName',
 'onResume', 'isWelcoming', 'refresh', 'normalizeName', 'validColor', 'moodText', 'buildState'].forEach(function (k) {
  ok(typeof PetUI[k] === 'function', 'експортовано функцію ' + k);
});
ok(PetUI.TEXT && PetUI.TEXT.ru && PetUI.TEXT.uk, 'тексти обох мов');
['happy', 'content', 'sad', 'sleepy', 'missing'].forEach(function (m) {
  ok(typeof PetUI.moodText(m, 'ru') === 'string' && PetUI.moodText(m, 'ru').length > 0,
     'настрій ' + m + ' має текст ru');
  ok(typeof PetUI.moodText(m, 'uk') === 'string' && PetUI.moodText(m, 'uk').length > 0,
     'настрій ' + m + ' має текст uk');
});
ok(/скуч|суму/i.test(PetUI.moodText('missing', 'ru')), 'сумування впізнаване (ru)');
ok(/скуч|суму/i.test(PetUI.moodText('missing', 'uk')), 'сумування впізнаване (uk)');

/* ---------- 1. чисті допоміжні ---------- */
ok(PetUI.normalizeName('  Пухлик ') === 'Пухлик', 'імʼя обрізає пробіли');
ok(PetUI.normalizeName('   ') === '', 'лише пробіли — порожнє імʼя');
ok(PetUI.normalizeName(null) === '', 'не-рядок — порожнє імʼя');
ok(PetUI.normalizeName('aaaaaaaaaaaaaaaaaaaaa') === 'aaaaaaaaaaaaaaaaaaaa',
   'імʼя довше 20 символів обрізається до 20');
ok(PetUI.validColor('#FF5F9B') === '#ff5f9b', 'колір нормалізується до малих літер');
ok(PetUI.validColor('red;background:url(x)') === '#7a4fe0', 'колір мимо #rrggbb замінюється типовим');
ok(PetUI.validColor(null) === '#7a4fe0', 'не-рядок дає типовий колір');

var cur = P.create(T0);
var curSnap = JSON.stringify(cur);
var merged = PetUI.buildState(cur, { skin: 'bunny', color: '#FF5F9B', name: '  Ласка  ' }, T0 + HOUR);
ok(JSON.stringify(cur) === curSnap, 'buildState не мутує вхідний стан');
ok(merged.skin === 'bunny' && merged.color === '#ff5f9b' && merged.name === 'Ласка',
   'buildState застосовує вибір дитини');
ok(PetUI.buildState(null, { skin: 'cat', color: '#3d6fd6', name: 'Нічик' }, T0).needs.hunger === 100,
   'buildState без базового стану — новенький питомець');
ok(PetUI.buildState(cur, { skin: 'чужий' }, T0).skin === 'monster', 'невідомий скін замінюється типовим');
ok(PetUI.buildState(cur, { color: 'javascript:alert(1)' }, T0).color === '#7a4fe0',
   'небезпечний «колір» не потрапляє у стан');

var fed = PetUI.buildState(P.feed(craftPet(40, 40, 40, 0, T0), T0), { name: 'Дружок' }, T0);
ok(fed.needs.hunger === 70 && fed.name === 'Дружок', 'зміна вибору зберігає потреби');

/* ---------- 2. перший запуск ---------- */
var env = mkEnv(T0);
boot(env);
ok(PetUI.hasPet() === false, 'без сховища питомця нема');
ok(PetUI.getState() === null, 'getState без питомця — null');
ok(env.els['petOnboarding'].attrs['data-open'] === '1', 'перший запуск показує вибір');
ok(PetUI.isOnboarding() === true, 'isOnboarding бачить відкритий екран');
ok(env.els['petBlock'].attrs['data-on'] === '0', 'без питомця блок догляду прихований');
ok(env.els['petFeedLbl'].textContent === 'Покормить', 'кнопки догляду локалізовані (ru)');

var skCat = addSkinBtn(env, 'sk-cat', 'cat');
var skBunny = addSkinBtn(env, 'sk-bunny', 'bunny');
var skAnime = addSkinBtn(env, 'sk-anime', 'anime');
var c1 = addColorBtn(env, 'c-yellow', '#ffd166');
var c2 = addColorBtn(env, 'c-violet', '#7a4fe0');
clickOnb(env, skCat);
ok(skCat.attrs['aria-pressed'] === 'true', 'вибраний скін підсвічений');
ok(skBunny.attrs['aria-pressed'] === 'false', 'інші скіни не підсвічені');
clickOnb(env, c1);

/* клік усередині кнопки (svg/підпис) обробляється делегуванням */
var inner = mkEl('inner');
inner.parentNode = skCat;
clickOnb(env, inner);
ok(skCat.attrs['aria-pressed'] === 'true', 'клік по вкладеному елементу обирає скін');

setName(env, '   ');
createPet(env);
ok(env.els['petOnboarding'].attrs['data-open'] === '1', 'порожнє імʼя не завершує вибір');
ok(env.storage.writes === 0, 'порожнє імʼя нічого не зберігає');
ok(/имя|імʼя/i.test(env.els['petNameMsg'].textContent), 'показано підказку про імʼя');

setName(env, 'Пухлик');
createPet(env);
ok(env.els['petOnboarding'].attrs['data-open'] === '0', 'після створення екран ховається');
ok(PetUI.isOnboarding() === false, 'isOnboarding бачить закритий екран');
ok(env.storage.writes === 1, 'створення — один запис у сховище');
var s2 = petRaw(env);
ok(s2.version === 1 && s2.skin === 'cat' && s2.color === '#ffd166' && s2.name === 'Пухлик',
   'вибір збережено у форматі PetState');
ok(s2.needs.hunger === 100 && s2.needs.fun === 100 && s2.needs.energy === 100,
   'новенький ситий, веселий і бадьорий');
ok(s2.lastUpdate === T0 && s2.lastVisit === T0, 'мітки часу новенького — тепер');
ok(env.els['petNameDisplay'].textContent === 'Пухлик', 'імʼя показано через textContent');
ok(env.els['petBlock'].attrs['data-on'] === '1', 'з питомцем блок догляду зʼявився');
ok(env.saved.length === 1 && env.saved[0].skin === 'cat',
   'застосунок повідомлений про нового питомця');
ok(env.sayCalls.length === 1, 'народження озвучене');
ok(PetUI.getState().name === 'Пухлик', 'getState повертає стан з урахуванням часу');

/* ---------- 3. перезавантаження і мова ---------- */
var env3 = mkEnv(T0);
env3.storage.m['aiBuddyPet'] = env.storage.m['aiBuddyPet'];
boot(env3);
ok(PetUI.hasPet() === true, 'після перезавантаження питомець читается');
ok(env3.els['petOnboarding'].attrs['data-open'] === '0', 'повторний запуск не показує вибір');
ok(env3.els['petNameDisplay'].textContent === 'Пухлик', 'після перезавантаження імʼя на місці');
ok(env3.els['petMood'].attrs['data-mood'] === 'happy', 'новенький щасливий');
env3.langV = 'uk';
PetUI.refresh();
ok(env3.els['petFeedLbl'].textContent === 'Погодувати', 'після зміни мови кнопки переклали');
ok(/Радію/.test(env3.els['petMood'].textContent), 'настрій переклали');

/* ---------- 4. догляд ---------- */
var env4 = mkEnv(T0);
env4.storage.m['aiBuddyPet'] = P.serialize(craftPet(40, 40, 40, 0, T0));
boot(env4);
ok(PetUI.hasPet() === true, 'стан читается для догляду');
var w4 = env4.storage.writes;
var b4 = PetUI.getState();
ok(b4.needs.hunger === 40, 'стартові потреби 40');
clickRow(env4, env4.el('petFeed'));
var afterFeed = PetUI.getState();
ok(afterFeed.needs.hunger === 70, '#petFeed підвищує ситість (+30)');
ok(afterFeed.needs.fun === 40 && afterFeed.needs.energy === 40, 'годування не чіпає інші потреби');
ok(env4.storage.writes === w4 + 1, 'дія зберігається');
clickRow(env4, env4.el('petPlay'));
ok(PetUI.getState().needs.fun === 65, '#petPlay підвищує веселість (+25)');
clickRow(env4, env4.el('petStroke'));
ok(PetUI.getState().needs.fun === 73, '#petStroke трохи веселості (+8)');
clickRow(env4, env4.el('petSleep'));
var last = PetUI.getState();
ok(last.needs.energy === 80, '#petSleep підвищує енергію (+40)');
ok(env4.cared.join(',') === 'feed,play,pet,sleep', 'кнопки викликали дії PetState');
var raw4 = petRaw(env4);
ok(raw4.needs.hunger === 70 && raw4.needs.fun === 73 && raw4.needs.energy === 80,
   'сховище містить стан після дій');
ok(raw4.needs.hunger === last.needs.hunger && raw4.needs.energy === last.needs.energy,
   'стан у сховищі дорівнює getState() без руху часу');
var frozen = env4.storage.m['aiBuddyPet'];
PetUI.getState();
PetUI.getState();
ok(env4.storage.m['aiBuddyPet'] === frozen, 'getState не пише у сховище');

/* догляд означає повернення: сумування знімається і мітка візиту рухається */
var env4b = mkEnv(T0);
env4b.storage.m['aiBuddyPet'] = P.serialize(craftPet(40, 40, 40, 9 * HOUR, T0));
boot(env4b);
ok(env4b.els['petMood'].attrs['data-mood'] === 'missing', 'після 9 год — сумує');
ok(env4b.liveTimeouts().length === 1, 'радісна зустріч запланована');
clickRow(env4b, env4b.el('petFeed'));
ok(PetUI.getState().lastVisit === T0, 'догляд оновлює мітку повернення');
ok(env4b.els['petMood'].attrs['data-mood'] !== 'missing', 'догляд знімає сумування');
ok(env4b.liveTimeouts().length === 0, 'автопривітання скасовано: дитина вже з нами');
ok(env4b.cared.join(',') === 'feed', 'догляд без зайвих фраз був звичайним');

/* ---------- 5. тики таймера лише перемальовують ---------- */
var env5 = mkEnv(T0);
boot(env5);
addSkinBtn(env5, 'sk5-cat', 'cat');
addColorBtn(env5, 'c5-yellow', '#ffd166');
clickOnb(env5, env5.els['sk5-cat']);
clickOnb(env5, env5.els['c5-yellow']);
setName(env5, 'Тік');
createPet(env5);
/* виснажуємо: енергія 6, щоб тики перетнули межу самостійного сну */
var tired = petRaw(env5);
tired.needs.energy = 6;
env5.storage.m['aiBuddyPet'] = JSON.stringify(tired);
boot(env5); /* перечитати базовий стан */
var tickBase = petRaw(env5);
var frozen5 = env5.storage.m['aiBuddyPet'];
var w5 = env5.storage.writes;
var i5;
for (i5 = 0; i5 < 600; i5++) { env5.T += MIN; env5.tick(); }
ok(env5.storage.writes === w5, 'тіки таймера не пишуть у сховище');
ok(env5.storage.m['aiBuddyPet'] === frozen5, 'базовий стан у сховищі не рухається тіками');
var expected5 = P.advance(tickBase, env5.T);
var got5 = PetUI.getState();
ok(got5 && Math.abs(got5.needs.energy - expected5.needs.energy) < 1e-9,
   'енергія дорівнює одному advance від базового стану');
ok(Math.abs(got5.needs.hunger - expected5.needs.hunger) < 1e-9 &&
   Math.abs(got5.needs.fun - expected5.needs.fun) < 1e-9,
   'ситість і веселість теж дорівнюють одному advance');
ok(Math.abs(got5.needs.energy - 32) < 1e-9,
   'виснажений за 10 год виспався частково (6-3*2=0, далі 8*4=32)');
ok(env5.els['petBarHunger'].attrs['style'] === 'width:' + Math.round(expected5.needs.hunger) + '%',
   'смужка потреб перемальована тиком');

/* ---------- 6. повторний вибір не скидає потреби ---------- */
var env6 = mkEnv(T0);
env6.storage.m['aiBuddyPet'] = P.serialize(craftPet(70, 73, 80, 0, T0));
boot(env6);
var sk6Cat = addSkinBtn(env6, 'sk6-cat', 'cat');
var sk6Bunny = addSkinBtn(env6, 'sk6-bunny', 'bunny');
var c6 = addColorBtn(env6, 'c6-pink', '#ff5f9b');
clickRow(env6, env6.el('petEdit'));
ok(env6.els['petOnboarding'].attrs['data-open'] === '1', '#petEdit відкриває повторний вибір');
ok(env6.els['petNameInput'].value === 'Мурчик', 'повторний вибір пригадує імʼя');
ok(sk6Cat.attrs['aria-pressed'] === 'true', 'поточний скін підсвічений при повторному виборі');
clickOnb(env6, sk6Bunny);
clickOnb(env6, c6);
setName(env6, 'Хмаринко');
createPet(env6);
var s6 = petRaw(env6);
ok(s6.skin === 'bunny' && s6.color === '#ff5f9b' && s6.name === 'Хмаринко',
   'зміна скіна, кольору й імені збережена');
ok(s6.needs.hunger === 70 && s6.needs.fun === 73 && s6.needs.energy === 80,
   'зміна вибору не скидає потреби');
ok(env6.els['petOnboarding'].attrs['data-open'] === '0', 'після підтвердження екран ховається');

/* ---------- 7. пошкоджені дані ---------- */
['{broken', '[]', '{}', '123', '{"version":999,"needs":{"hunger":1,"fun":1,"energy":1},"lastUpdate":' + T0 + ',"lastVisit":' + T0 + '}']
.forEach(function (raw, n) {
  var env7 = mkEnv(T0);
  env7.storage.m['aiBuddyPet'] = raw;
  boot(env7);
  ok(env7.els['petOnboarding'].attrs['data-open'] === '1',
     'пошкоджені дані #' + n + ' — показано вибір питомця');
  ok(PetUI.hasPet() === false, 'пошкоджені дані #' + n + ' — питомця нема');
});
var env7 = mkEnv(T0);
env7.storage.m['aiBuddyPet'] = '{broken';
boot(env7);
addSkinBtn(env7, 'sk7-anime', 'anime');
addColorBtn(env7, 'c7-blue', '#3d6fd6');
clickOnb(env7, env7.els['sk7-anime']);
clickOnb(env7, env7.els['c7-blue']);
setName(env7, 'Зіронька');
createPet(env7);
ok(PetUI.getState().skin === 'anime' && PetUI.getState().name === 'Зіронька',
   'нового питомця можна створити після пошкоджених даних');

/* ---------- 8. довга відсутність і радісна зустріч ---------- */
var env8 = mkEnv(T0);
env8.storage.m['aiBuddyPet'] = P.serialize(craftPet(80, 80, 80, 9 * HOUR, T0));
boot(env8);
ok(env8.els['petMood'].attrs['data-mood'] === 'missing', 'після 9 год — data-mood missing');
ok(/скуч|суму/i.test(env8.els['petMood'].textContent),
   'текст настрою каже, що питомець сумував');
var live8 = env8.liveTimeouts();
ok(live8.length === 1, 'радісна зустріч запланована один раз');
var w8 = env8.storage.writes;
live8[0].fn();
live8[0].dead = true; /* таймер спрацював і витрачений */
ok(env8.storage.writes === w8 + 1, 'повернення пишеться рівно один раз');
ok(PetUI.getState().lastVisit === T0, 'мітка візиту оновлена при зустрічі');
ok(env8.els['petMood'].attrs['data-mood'] !== 'missing', 'сумування знято після зустрічі');
ok(env8.sayCalls.length === 1 && /Вот и ты/.test(env8.sayCalls[0]),
   'радісна зустріч озвучена');
ok(env8.liveTimeouts().length === 0, 'таймер зустрічі не планується двічі');

/* коротка відсутність — без «сумував» */
var env8b = mkEnv(T0);
env8b.storage.m['aiBuddyPet'] = P.serialize(craftPet(80, 80, 80, 30 * MIN, T0));
boot(env8b);
ok(env8b.els['petMood'].attrs['data-mood'] !== 'missing', 'півгодини без уваги — ще не missing');
ok(env8b.liveTimeouts().length === 0, 'без сумування зустріч не планується');

/* ---------- 9. синхронізація зі старим перемикачем і батьківським меню ---------- */
var env9 = mkEnv(T0);
env9.storage.m['aiBuddyPet'] = P.serialize(craftPet(50, 50, 50, 0, T0));
boot(env9);
PetUI.setPetSkin('bunny');
var s9 = petRaw(env9);
ok(s9.skin === 'bunny', 'перемикач скінів змінює питомця');
ok(s9.needs.hunger === 50 && s9.needs.fun === 50 && s9.needs.energy === 50,
   'перемикач скінів не чіпає потреби');
PetUI.setPetSkin('чужий');
ok(petRaw(env9).skin === 'monster', 'невідомий скін не потрапляє у стан');
PetUI.setPetSkin('monster'); /* той самий скін — без зайвого запису */
var w9 = env9.storage.writes;
PetUI.setPetSkin('monster');
ok(env9.storage.writes === w9, 'повторний вибір того ж скіна не пише');
PetUI.setPetName('  Нічик  ');
ok(petRaw(env9).name === 'Нічик', 'батьківське меню перейменовує питомця');
PetUI.setPetName('   ');
ok(petRaw(env9).name === 'Нічик', 'порожнє імʼя не перейменовує');
PetUI.setPetName('ьььььььььььььььььььььььььь');
ok(petRaw(env9).name.length === 20, 'задовге імʼя обрізається до 20 символів');

/* ---------- 10. без сховища і без DOM ---------- */
var env10 = mkEnv(T0);
env10.storage = {
  getItem: function () { throw new Error('localStorage недоступний'); },
  setItem: function () { throw new Error('localStorage недоступний'); }
};
boot(env10);
ok(env10.els['petOnboarding'].attrs['data-open'] === '1',
   'без localStorage показується вибір і нічого не падає');
addSkinBtn(env10, 'sk10-cat', 'cat');
addColorBtn(env10, 'c10-yellow', '#ffd166');
clickOnb(env10, env10.els['sk10-cat']);
clickOnb(env10, env10.els['c10-yellow']);
setName(env10, 'Дружок');
createPet(env10);
ok(PetUI.hasPet() === true, 'питомець живе в памʼяті без localStorage');
ok(PetUI.getState().name === 'Дружок', 'стан доступний без сховища');
ok(env10.els['petOnboarding'].attrs['data-open'] === '0', 'екран вибору закрився і без сховища');
clickRow(env10, env10.el('petFeed'));
ok(PetUI.getState().needs.hunger === 100 && PetUI.getState().lastVisit === T0,
   'догляд працює без сховища (ситість і так повна, візит зараховано)');

var threw = false;
try {
  PetUI.init({
    getElementById: function () { return null; },
    querySelectorAll: function () { return []; },
    storage: { getItem: function () { return null; }, setItem: function () {} },
    now: function () { return T0; },
    setInterval: function () { return 1; }, clearInterval: function () {},
    setTimeout: function () { return 1; }, clearTimeout: function () {}
  });
} catch (e) { threw = true; }
ok(threw === false, 'без DOM-елементів init не кидає винятків');
ok(PetUI.isOnboarding() === false, 'без DOM усе спокійно');

/* ---------- 11. виправлення за ревʼю A2 ---------- */

/* Перший вибір підставляє раніше обраний скін (наявні користувачі). */
var envS = mkEnv(T0);
var skS = addSkinBtn(envS, 'skS-cat', 'cat');
PetUI.init({
  getElementById: envS.getElementById,
  querySelectorAll: envS.querySelectorAll,
  storage: envS.storage,
  now: envS.now,
  setInterval: envS.setInterval,
  clearInterval: envS.clearInterval,
  setTimeout: envS.setTimeout,
  clearTimeout: envS.clearTimeout,
  lang: function () { return envS.langV; },
  initialSkin: function () { return 'cat'; },
  onPetSaved: function (st) { envS.saved.push(st); },
  onCare: function (kind) { envS.cared.push(kind); },
  say: function (t) { envS.sayCalls.push(t); }
});
ok(skS.attrs['aria-pressed'] === 'true', 'скін з налаштувань підсвічений одразу');
setName(envS, 'Барсик');
createPet(envS);
ok(petRaw(envS).skin === 'cat', 'підставлений скін зберігається без кліку по ньому');

/* Прихід дитини = візит (не лише догляд), але не частіше ніж раз на 5 хв. */
var envA = mkEnv(T0);
envA.storage.m['aiBuddyPet'] = P.serialize(craftPet(80, 80, 80, 2 * HOUR, T0));
boot(envA);
ok(PetUI.getState().lastVisit === T0, 'прихід без догляду зараховується як візит');
ok(envA.storage.writes === 1, 'візит при приході пишеться один раз');
ok(envA.els['petMood'].attrs['data-mood'] !== 'missing', 'дві години без догляду — ще не missing');

var envB = mkEnv(T0);
envB.storage.m['aiBuddyPet'] = P.serialize(craftPet(80, 80, 80, MIN, T0));
boot(envB);
ok(envB.storage.writes === 0, 'часті перезавантаження не пишуть сховище (менше 5 хв)');

/* Повернення у видиму вкладку без перезавантаження (PWA/кіоск). */
var envR = mkEnv(T0);
envR.storage.m['aiBuddyPet'] = P.serialize(craftPet(80, 80, 80, 2 * HOUR, T0));
boot(envR);
envR.T += 3 * HOUR;
PetUI.onResume();
ok(PetUI.getState().lastVisit === envR.T, 'повернення у вкладку оновлює мітку візиту');
ok(envR.storage.writes === 2, 'повернення у вкладку пише візит');
ok(envR.liveTimeouts().length === 0, 'без сумування повернення не планує зустріч');

var envR2 = mkEnv(T0);
envR2.storage.m['aiBuddyPet'] = P.serialize(craftPet(80, 80, 80, 9 * HOUR, T0));
boot(envR2);
ok(PetUI.isWelcoming() === true, 'isWelcoming бачить заплановану зустріч');
PetUI.onResume();
ok(envR2.liveTimeouts().length === 1, 'повернення не планує другу зустріч');
var liveR2 = envR2.liveTimeouts();
liveR2[0].fn();
liveR2[0].dead = true;
ok(PetUI.isWelcoming() === false, 'після зустрічі isWelcoming скидається');
ok(/Вот и ты|Ось і ти/.test(envR2.sayCalls.join(' ')), 'зустріч після повернення озвучена');

/* Редагування не звучить як нове народження. */
var envN = mkEnv(T0);
envN.storage.m['aiBuddyPet'] = P.serialize(craftPet(70, 70, 70, 0, T0));
boot(envN);
clickRow(envN, envN.el('petEdit'));
setName(envN, 'Нове імʼя');
createPet(envN);
ok(envN.sayCalls.length === 0, 'повторний вибір не каже «тепер ми друзі»');
ok(petRaw(envN).name === 'Нове імʼя', 'редагування все ж зберігає нове імʼя');

/* Назви кольорів у aria-label кнопок палітри. */
var envC = mkEnv(T0);
var swC = addColorBtn(envC, 'swC-violet', '#7a4fe0');
boot(envC);
ok(swC.attrs['aria-label'] === 'Фиолетовый', 'кнопка кольору має назву (ru)');
envC.langV = 'uk';
PetUI.refresh();
ok(swC.attrs['aria-label'] === 'Фіолетовий', 'назви кольорів перекладаються (uk)');

/* ---------- підсумок ---------- */
if (fails > 0) {
  console.log('pet-ui: ' + fails + ' провалено з ' + checks + ' перевірок');
  process.exit(1);
}
console.log('pet-ui: OK, ' + checks + ' перевірок пройшли');
