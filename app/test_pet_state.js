/* PET-A1: тести модуля стану питомця (app/pet-state.js).

   Запуск: node app/test_pet_state.js
   Лише вбудований assert, без мережі й зовнішніх залежностей.
   Час фіксований (Date.UTC), тож усе детерміновано.
*/
var assert = require('assert');
var P = require('./pet-state.js');

var HOUR = 60 * 60 * 1000;
var MIN = 60 * 1000;
var T0 = Date.UTC(2027, 0, 1, 12, 0, 0);

var checks = 0;
var fails = 0;

function ok(cond, msg) {
  checks = checks + 1;
  if (cond) return;
  fails = fails + 1;
  console.log('FAIL: ' + msg);
}

function deepEq(a, b, msg) {
  checks = checks + 1;
  try { assert.deepStrictEqual(a, b); }
  catch (e) {
    fails = fails + 1;
    console.log('FAIL: ' + msg + ' (' + String(e.message).split('\n')[0] + ')');
  }
}

function near(a, b) { return Math.abs(a - b) < 1e-9; }

/* Ручний стан: потреби задані, від візиту минуло sinceVisit мс. */
function craft(hunger, fun, energy, sinceVisit) {
  return {
    version: P.VERSION,
    skin: 'monster',
    color: P.create(0).color,
    name: P.create(0).name,
    needs: { hunger: hunger, fun: fun, energy: energy },
    lastUpdate: T0,
    lastVisit: T0 - (sinceVisit || 0)
  };
}

var NEEDS = ['hunger', 'fun', 'energy'];
var MOODS = ['happy', 'content', 'sad', 'sleepy', 'missing'];

/* ---------- 0. експорт ---------- */
['create', 'advance', 'feed', 'play', 'pet', 'sleep', 'visit', 'mood', 'serialize', 'deserialize'].forEach(function (k) {
  ok(typeof P[k] === 'function', 'експортовано функцію ' + k);
});
ok(JSON.stringify(P.SKINS) === JSON.stringify(['monster', 'anime', 'cat', 'bunny']),
   'SKINS — рівно 4 наявні скіни');

/* ---------- 1. create ---------- */
var s0 = P.create(T0);
ok(typeof s0 === 'object' && s0 !== null, 'create повертає обʼєкт');
ok(s0.version === P.VERSION, 'стан має версію формату');
ok(P.SKINS.indexOf(s0.skin) >= 0, 'скін за замовчуванням валідний');
ok(typeof s0.name === 'string' && s0.name.length > 0, 'у стані є загальне імʼя');
ok(typeof s0.color === 'string' && s0.color.length > 0, 'у стані є колір');
NEEDS.forEach(function (k) {
  ok(typeof s0.needs[k] === 'number' && s0.needs[k] >= 0 && s0.needs[k] <= 100,
     'потреба ' + k + ' — число в межах 0..100');
});
ok(s0.lastUpdate === T0, 'мітка оновлення = now');
ok(s0.lastVisit === T0, 'мітка візиту = now');

/* ---------- 2. спад потреб ---------- */
var d1 = P.advance(s0, T0 + HOUR);
ok(d1.needs.hunger === s0.needs.hunger - P.DECAY_PER_HOUR.hunger, 'ситість спадає за графіком');
ok(d1.needs.fun === s0.needs.fun - P.DECAY_PER_HOUR.fun, 'веселість спадає за графіком');
ok(d1.needs.energy === s0.needs.energy - P.DECAY_PER_HOUR.energy, 'енергія спадає за графіком');
ok(d1.lastUpdate === T0 + HOUR, 'advance рухає мітку оновлення');
ok(d1.lastVisit === T0, 'advance не чіпає мітку візиту');

var d3 = P.advance(s0, T0 + 3 * HOUR);
ok(d3.needs.hunger < s0.needs.hunger && d3.needs.fun < s0.needs.fun &&
   d3.needs.energy < s0.needs.energy, 'за 3 години всі потреби спадають');

var half = P.advance(s0, T0 + 30 * MIN);
ok(near(half.needs.fun, 100 - P.DECAY_PER_HOUR.fun * 0.5), 'спад для неповної години');

deepEq(P.advance(s0, T0).needs, s0.needs, 'advance на той самий момент — потреби без змін');
deepEq(P.advance(d3, T0).needs, d3.needs, 'час назад не ламає потреби');

/* Спад і тоді, коли сторінка була закрита добу. */
var away24 = P.advance(s0, T0 + 24 * HOUR);
ok(away24.needs.hunger < 100 && away24.needs.fun < 100 && away24.needs.energy < 100,
   'доба без сторінки — потреби впали');

/* ---------- 3. межі 0..100 ---------- */
var year = P.advance(s0, T0 + 365 * 24 * HOUR);
ok(year.needs.hunger === 0 && year.needs.fun === 0,
   'ситість і веселість сідають до нуля і не падають нижче');
ok(year.needs.energy === P.SLEEP_MAX,
   'енергія за рік не нуль: виснажений спить і висплюється частково');

var low = P.advance(s0, T0 + 10 * HOUR);
var fed = P.feed(low, T0 + 10 * HOUR);
ok(fed.needs.hunger > low.needs.hunger, 'годування піднімає ситість');
ok(near(fed.needs.hunger, Math.min(100, low.needs.hunger + 30)), 'годування дає +30 ситості');
ok(fed.needs.fun === low.needs.fun && fed.needs.energy === low.needs.energy,
   'годування не чіпає інші потреби');

var played = P.play(low, T0 + 10 * HOUR);
ok(played.needs.fun > low.needs.fun, 'гра піднімає веселість');
ok(near(played.needs.fun, Math.min(100, low.needs.fun + 25)), 'гра дає +25 веселості');

var patted = P.pet(low, T0 + 10 * HOUR);
ok(patted.needs.fun > low.needs.fun, 'погладжування піднімає веселість');
ok(near(patted.needs.fun, Math.min(100, low.needs.fun + 8)), 'погладжування дає трохи веселості');

var rested = P.sleep(low, T0 + 10 * HOUR);
ok(rested.needs.energy > low.needs.energy, 'сон піднімає енергію');
ok(near(rested.needs.energy, Math.min(100, low.needs.energy + P.SLEEP_RAISE)),
   'сон дає +' + P.SLEEP_RAISE + ' енергії');
ok(rested.needs.hunger === low.needs.hunger && rested.needs.fun === low.needs.fun,
   'сон не чіпає ситість і веселість');
ok(P.sleep(P.create(T0), T0 + 2 * HOUR).needs.energy === 100,
   'сон після 2 год: енергія повна і не вище 100');

/* Дія спочатку враховує спад до свого моменту, потім додає. */
var pattedLater = P.pet(s0, T0 + 2 * HOUR);
ok(near(pattedLater.needs.fun, 100 - P.DECAY_PER_HOUR.fun * 2 + 8),
   'дія застосовує спад до свого моменту');
ok(pattedLater.lastUpdate === T0 + 2 * HOUR, 'дія рухає мітку оновлення');

var full = P.create(T0);
var i;
for (i = 0; i < 20; i++) full = P.feed(full, T0);
ok(full.needs.hunger === 100, 'багато годувань — ситість не вище 100');

var fun20 = P.create(T0);
for (i = 0; i < 20; i++) fun20 = P.play(fun20, T0);
for (i = 0; i < 20; i++) fun20 = P.pet(fun20, T0);
ok(fun20.needs.fun === 100, 'багато ігор і погладжувань — веселість не вище 100');

/* Дії тримають у межах і знизу: нульова енергія не стає відʼємною від спаду. */
var sleepy = P.advance(P.create(T0), T0 + 40 * HOUR);
NEEDS.forEach(function (k) { ok(sleepy.needs[k] >= 0, k + ' не нижче 0 при довгому спаді'); });

/* Виснажений питомець спить сам: за відсутності енергія частково повертається. */
ok(sleepy.needs.energy > 0, 'виснажений за 40 год частково виспався сам');
ok(near(sleepy.needs.energy, (40 - 100 / P.DECAY_PER_HOUR.energy) * P.SLEEP_RECOVER_PER_HOUR),
   'самостійний сон відновлює енергію за графіком');
var napped = P.advance(craft(20, 20, 0), T0 + 5 * HOUR);
ok(near(napped.needs.energy, 5 * P.SLEEP_RECOVER_PER_HOUR),
   'спить з нуля: +' + P.SLEEP_RECOVER_PER_HOUR + ' на годину');
var veryLong = P.advance(P.create(T0), T0 + 30 * 24 * HOUR);
ok(veryLong.needs.energy === P.SLEEP_MAX,
   'за довгої відсутності висплюється лише до SLEEP_MAX, не до повної');

/* ---------- 4. visit ---------- */
var v0 = P.visit(P.create(T0), T0);
ok(v0.lastVisit === T0, 'visit оновлює мітку повернення');
var away30 = P.advance(v0, T0 + 30 * HOUR);
var back = P.visit(away30, T0 + 30 * HOUR);
ok(back.lastVisit === T0 + 30 * HOUR, 'visit ставить мітку на момент повернення');
ok(back.skin === away30.skin && back.name === away30.name && back.color === away30.color,
   'visit не міняє скін/імʼя/колір');

/* ---------- 5. mood ---------- */
ok(MOODS.indexOf(P.mood(P.create(T0), T0)) >= 0, 'mood — один із пʼяти настроїв');
ok(P.mood(P.create(T0), T0) === 'happy', 'новенький при повних потребах — happy');
ok(P.mood(craft(100, 100, 100), T0) === 'happy', 'всі потреби високі — happy');
ok(P.mood(craft(60, 60, 60), T0) === 'content', 'середні потреби — content');
ok(P.mood(craft(20, 80, 80), T0) === 'sad', 'низька ситість — sad');
ok(P.mood(craft(80, 20, 80), T0) === 'sad', 'низька веселість — sad');
ok(P.mood(craft(80, 80, 20), T0) === 'sleepy', 'мало енергії — sleepy');
ok(P.mood(craft(0, 0, 0), T0) === 'sad', 'нульові потреби без відсутності — sad, не missing');

/* Настрій погіршується з часом без догляду. */
var noCare = P.advance(P.create(T0), T0 + 26 * HOUR);
ok(P.mood(noCare, T0 + 26 * HOUR) === 'missing', 'після 26 год без догляду — missing');

/* ---------- 6. сумування і повернення ---------- */
var m5 = P.advance(v0, T0 + 5 * MIN);
ok(P.mood(m5, T0 + 5 * MIN) !== 'missing', '5 хвилин без уваги — ще не missing');
ok(P.mood(P.advance(v0, T0 + 7 * HOUR), T0 + 7 * HOUR) !== 'missing', '7 годин — ще не missing');
ok(P.mood(P.advance(v0, T0 + P.MISSING_AFTER_MS), T0 + P.MISSING_AFTER_MS) === 'missing',
   'на порозі 8 годин — вже missing');
ok(P.mood(P.advance(v0, T0 + P.MISSING_AFTER_MS - 1), T0 + P.MISSING_AFTER_MS - 1) !== 'missing',
   'за мить до порогу — ще не missing');
ok(P.mood(away30, T0 + 30 * HOUR) === 'missing', '30 годин без уваги — missing');
ok(P.mood(craft(0, 0, 0, 30 * HOUR), T0) === 'missing', 'missing сильніший за голод і сон');
ok(P.mood(craft(100, 100, 100, 30 * HOUR), T0) === 'missing', 'missing навіть при повних потребах');
ok(P.mood(back, T0 + 30 * HOUR) !== 'missing', 'після visit — уже не missing');

/* День із життя: день без уваги, повернення, догляд. */
var day = P.advance(P.create(T0), T0 + 8 * HOUR);
ok(P.mood(day, T0 + 8 * HOUR) === 'missing', 'за день без уваги — сумує');
day = P.visit(day, T0 + 8 * HOUR);
ok(P.mood(day, T0 + 8 * HOUR) !== 'missing', 'повернення знімає сумування');
day = P.feed(day, T0 + 8 * HOUR);
day = P.play(day, T0 + 8 * HOUR);
ok(P.mood(day, T0 + 8 * HOUR) === 'happy', 'нагодований і розважений — знову happy');

/* Кілька діб догляду: годують, грають, кладуть спати — питомець happy. */
var buddy = P.create(T0);
for (i = 1; i <= 9; i++) {
  var day3 = T0 + i * 8 * HOUR;
  buddy = P.visit(buddy, day3);
  buddy = P.feed(buddy, day3);
  buddy = P.feed(buddy, day3);
  buddy = P.play(buddy, day3);
  buddy = P.play(buddy, day3);
  buddy = P.sleep(buddy, day3);
}
NEEDS.forEach(function (k) { ok(buddy.needs[k] === 100, 'добрий день тримає ' + k + ' повним'); });
ok(P.mood(buddy, T0 + 72 * HOUR) === 'happy', 'після трьох діб догляду — happy');

/* Ті самі 3 доби без догляду: не happy, а missing, і енергія лише часткова. */
var lonely = P.advance(P.create(T0), T0 + 72 * HOUR);
ok(P.mood(lonely, T0 + 72 * HOUR) === 'missing', 'три доби без уваги — missing');
ok(lonely.needs.energy === P.SLEEP_MAX, 'без догляду енергія висплюється лише частково');

/* Повернення після трьох діб: догляд зі сном піднімає назад у happy. */
var home = T0 + 72 * HOUR;
var revived = P.visit(lonely, home);
revived = P.feed(revived, home);
revived = P.feed(revived, home);
revived = P.feed(revived, home);
revived = P.play(revived, home);
revived = P.play(revived, home);
revived = P.play(revived, home);
revived = P.sleep(revived, home);
ok(P.mood(revived, home) === 'happy', 'повернення, годування, гра і сон — знову happy');

/* ---------- 7. серіалізація і перезавантаження ---------- */
var st = P.feed(P.advance(P.create(T0), T0 + 2 * HOUR), T0 + 2 * HOUR);
var txt = P.serialize(st);
ok(typeof txt === 'string' && txt.length > 0, 'serialize дає рядок');

var rt = P.deserialize(txt, T0 + 2 * HOUR);
ok(rt.skin === st.skin && rt.name === st.name && rt.color === st.color,
   'скін/імʼя/колір переживають збереження');
NEEDS.forEach(function (k) {
  ok(near(rt.needs[k], st.needs[k]), 'миттєве перезавантаження не міняє ' + k);
});

var lived = P.visit(P.pet(P.play(P.advance(P.create(T0), T0 + 2 * HOUR), T0 + 2 * HOUR), T0 + 2 * HOUR), T0 + 2 * HOUR);
deepEq(P.deserialize(P.serialize(lived), T0 + 2 * HOUR), lived,
       'повний стан переживаю serialize -> deserialize на тому ж моменті');

var later = P.deserialize(txt, T0 + 12 * HOUR);
ok(later.needs.hunger < st.needs.hunger, 'перезавантаження враховує спад ситості за 10 год');
ok(later.needs.fun < st.needs.fun, 'перезавантаження враховує спад веселості');

var month = P.deserialize(txt, T0 + 30 * 24 * HOUR);
NEEDS.forEach(function (k) {
  ok(month.needs[k] >= 0 && month.needs[k] <= 100, 'місяць у сховищі — ' + k + ' в межах 0..100');
});
ok(P.mood(month, T0 + 30 * 24 * HOUR) === 'missing', 'місяць без повернень — missing');

/* ---------- 7a. годинник був попереду ---------- */
var ahead = craft(80, 80, 80);
ahead.lastUpdate = T0 + 365 * 24 * HOUR;
ahead.lastVisit = T0 + 365 * 24 * HOUR;
var aheadTxt = P.serialize(ahead);
var thawed = P.deserialize(aheadTxt, T0);
ok(thawed.lastUpdate === T0 && thawed.lastVisit === T0,
   'мітки з майбутнього обрізаються до зараз');
ok(thawed.needs.hunger === 80 && thawed.needs.fun === 80 && thawed.needs.energy === 80,
   'обрізання міток не губить потреби');
ok(P.advance(ahead, T0).lastUpdate === T0, 'advance підтягує майбутню мітку до зараз');
var goneAhead = P.advance(thawed, T0 + 48 * HOUR);
ok(goneAhead.needs.hunger < 80, 'після обрізання спад знову рахується');
ok(P.mood(goneAhead, T0 + 48 * HOUR) === 'missing',
   '48 год без уваги — missing, а не заморожений happy');

/* ---------- 7b. колір та імʼя ---------- */
var ugly = craft(50, 50, 50);
ugly.color = 'red;background:url(x)';
ok(P.deserialize(P.serialize(ugly), T0).color === P.create(0).color,
   'колір мимо формату #rrggbb замінюється на типовий');
var blank = craft(50, 50, 50);
blank.name = '   ';
ok(P.deserialize(P.serialize(blank), T0).name === P.create(0).name,
   'порожнє імʼя замінюється на типове');
var lengthy = craft(50, 50, 50);
lengthy.name = 'Buddy-with-a-very-long-name-2017';
ok(P.deserialize(P.serialize(lengthy), T0).name === P.create(0).name,
   'задовге імʼя замінюється на типове');
var custom = craft(50, 50, 50);
custom.name = 'Buddy-2';
custom.color = '#7A4FE0';
var customRt = P.deserialize(P.serialize(custom), T0);
ok(customRt.name === 'Buddy-2', 'валідне імʼя переживає збереження');
ok(customRt.color === '#7a4fe0', 'валідний колір нормалізується до малих літер');

/* ---------- 8. биті дані ---------- */
var BAD = [
  undefined,
  null,
  '',
  '   ',
  'не json',
  '{broken json',
  '123',
  '[]',
  '"рядок"',
  '{}',
  '{"needs":{"hunger":1,"fun":1,"energy":1}}',
  '{"needs":[1,2,3],"lastUpdate":0,"lastVisit":0}',
  '{"version":999,"skin":"monster","needs":{"hunger":50,"fun":50,"energy":50},"lastUpdate":' + T0 + ',"lastVisit":' + T0 + '}',
  '{"skin":"monster","color":"#7a4fe0","name":"Buddy","needs":{"hunger":50,"fun":50,"energy":50},"lastUpdate":' + T0 + ',"lastVisit":' + T0 + '}'
];
BAD.forEach(function (raw, n) {
  var st2 = null;
  try { st2 = P.deserialize(raw, T0); }
  catch (e) { ok(false, 'биті дані #' + n + ' не кидають винятків'); return; }
  ok(st2 && typeof st2 === 'object' && !!st2.needs, 'биті дані #' + n + ' дають стан');
  ok(typeof st2.needs.hunger === 'number' && st2.needs.hunger >= 0 && st2.needs.hunger <= 100,
     'биті дані #' + n + ': потреби в межах');
  ok(P.SKINS.indexOf(st2.skin) >= 0, 'биті дані #' + n + ': скін валідний');
});
deepEq(P.deserialize(null, T0), P.create(T0), 'порожнє сховище = початковий стан');
deepEq(P.deserialize('{oops', T0), P.create(T0), 'битий JSON = початковий стан');
deepEq(P.deserialize('{"version":999}', T0), P.create(T0), 'невідома версія = початковий стан');
deepEq(P.deserialize('{"skin":"monster","color":"#7a4fe0","name":"Buddy","needs":{"hunger":50,"fun":50,"energy":50},"lastUpdate":' + T0 + ',"lastVisit":' + T0 + '}', T0),
       P.create(T0), 'стан без поля version вважається битим');
var alien = craft(50, 50, 50);
alien.version = 999;
deepEq(P.deserialize(P.serialize(alien), T0), P.create(T0),
       'повний стан з версією 999 = початковий стан');
ok(P.serialize(null) === null, 'serialize сміття дає null, а не стан із часом 0');
ok(P.serialize({ needs: 'x' }) === null, 'serialize невалідного обʼєкта дає null');
deepEq(P.deserialize(P.serialize(undefined), T0), P.create(T0),
       'збережене сміття читається як початковий стан');

/* ---------- 9. чистота ---------- */
var orig = P.create(T0);
var snap = JSON.stringify(orig);
P.advance(orig, T0 + 5 * HOUR);
P.feed(orig, T0 + 5 * HOUR);
P.play(orig, T0 + 5 * HOUR);
P.pet(orig, T0 + 5 * HOUR);
P.sleep(orig, T0 + 5 * HOUR);
P.visit(orig, T0 + 5 * HOUR);
P.mood(orig, T0 + 5 * HOUR);
P.serialize(orig);
P.deserialize(P.serialize(orig), T0);
ok(JSON.stringify(orig) === snap, 'жодна функція не мутує вхідний стан');
var skewed = craft(80, 80, 80);
skewed.lastUpdate = T0 + 24 * HOUR;
var skewedSnap = JSON.stringify(skewed);
P.advance(skewed, T0);
ok(JSON.stringify(skewed) === skewedSnap, 'обрізання майбутньої мітки не мутує вхід');
ok(P.advance(orig, T0) !== orig, 'advance повертає новий обʼєкт');
ok(P.feed(orig, T0).needs !== orig.needs, 'результат не ділить обʼєкт потреб з входом');

/* ---------- підсумок ---------- */
if (fails > 0) {
  console.log('pet-state: ' + fails + ' провалено з ' + checks + ' перевірок');
  process.exit(1);
}
console.log('pet-state: OK, ' + checks + ' перевірок пройшли');
