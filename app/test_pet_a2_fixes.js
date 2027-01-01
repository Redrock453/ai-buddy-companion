/* PET-A2: регресійні тести чотирьох обовʼязкових виправлень за ревʼю.

   Сторінка app/index.html — не модуль, тож перевіряємо її як текст: сталі
   інваріанти, які ламають саме регресії з ревʼю. Живу поведінку (браузер)
   перевіряє приймальний скрипт картки, а PetUI — app/test_pet_ui.js.

   Запуск: node app/test_pet_a2_fixes.js
*/
var fs = require('fs');
var path = require('path');

var html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
var petui = fs.readFileSync(path.join(__dirname, 'pet-ui.js'), 'utf8');

var checks = 0;
var fails = 0;

function ok(cond, msg) {
  checks = checks + 1;
  if (cond) return;
  fails = fails + 1;
  console.log('FAIL: ' + msg);
}

function has(needle) { return html.indexOf(needle) !== -1; }

/* Вирізка тіла функції: від «function <name>» до наступного «function ». */
function fnSrc(src, name) {
  var i = src.indexOf('function ' + name);
  if (i < 0) return '';
  var j = src.indexOf('function ', i + 1);
  return src.slice(i, j < 0 ? src.length : j);
}

/* ---------- 1. імʼя питомця не покидає пристрій ---------- */
/* У налаштуваннях (aiBuddySettings) поля «name» більше нема — воно було
   джерелом, з якого імʼя йшло в /api/chat і TTS. Тепер у мережу
   надсилається лише загальне PROFILE.name. */
ok(!/\bsettings\.name\b/.test(html), 'settings.name вилучено з index.html');
ok(!/\bDEFAULTS\.name\b/.test(html), 'DEFAULTS.name вилучено (ключ сховища налаштувань)');
ok(has('companion_name: PROFILE.name'), 'у /api/chat іде лише загальне імʼя PROFILE.name');
ok(html.indexOf('companion_name:') === html.lastIndexOf('companion_name:'),
   'companion_name надсилається рівно один раз');
ok(has('replace(/\\{name\\}/g, PROFILE.name)'),
   'у say() {name} замінюється загальним імʼям — озвучка (TTS) без імені дитини');
ok(!has('Я {name}') && !has('Я {name},'),
   'фрази привітання не вимовляють {name}');
/* Поле батьківського меню редагує лише локальне імʼя питомця. */
ok(has("$('setName').value = petNow ? petNow.name : PROFILE.name;"),
   'батьківське меню показує локальне імʼя питомця, а не мережеве');
ok(has('хранится только на устройстве'),
   'підпис поля імені пояснює: воно лишається на пристрої');
ok(has('id="setName" maxlength="20"'),
   'ліміт поля збігається з обмеженням імені питомця (20)');
/* PetUI узагалі не має мережевих викликів. */
ok(petui.indexOf('XMLHttpRequest') === -1 && !/[^.\w]fetch\(/.test(petui),
   'pet-ui.js не робить мережевих запитів');

/* ---------- 2. колір мордочки після зміни скіна ---------- */
var applySkinSrc = fnSrc(html, 'applySkin');
ok(applySkinSrc.indexOf('syncFaceColor(id);') !== -1,
   'applySkin перераховує колір при кожній зміні скіна (syncFaceColor)');
ok(has('function syncFaceColor') &&
   fnSrc(html, 'syncFaceColor').indexOf('applyFaceColor(skinId, st.color)') !== -1,
   'syncFaceColor тонує мордочку кольором питомця для заданого скіна');
ok(fnSrc(html, 'chooseSkin').indexOf('applySkin(id)') !== -1,
   'перемикач скінів проходить через applySkin (значить, і перефарбується)');
ok(fnSrc(html, 'applySettings').indexOf('applySkin(settings.skin)') !== -1,
   'застосування налаштувань проходить через applySkin');
ok(!/applyFaceColor\(/.test(fnSrc(html, 'onPetSaved')) ||
   fnSrc(html, 'onPetSaved').indexOf('applySkin(st.skin)') !== -1,
   'onPetSaved застосовує скін через applySkin — колір тим самим оновлено');

/* ---------- 3. дотики на екрані вибору не дістають мордочку ---------- */
ok(has("var onbScreen = $('petOnboarding');"), 'екран вибору взято як елемент');
['mousedown', 'touchstart', 'mouseup', 'touchend', 'touchmove'].forEach(function (t) {
  ok(has("onbScreen.addEventListener('" + t + "', stopFaceTouch"),
     'стоп ' + t + ' на #petOnboarding: дотики не проходять до мордочки');
});

/* ---------- 4. екран вибору прокручується на малих екранах ---------- */
var cssStart = html.indexOf('#petOnboarding {');
var css = html.slice(cssStart, cssStart < 0 ? 0 : html.indexOf('#petCard h2', cssStart));
ok(css.indexOf('overflow-y: auto') !== -1, 'екран вибору має overflow-y: auto');
ok(css.indexOf('align-items') === -1 && css.indexOf('box-align') === -1 &&
   css.indexOf('justify-content') === -1 && css.indexOf('box-pack') === -1,
   'без flex-центрування, яке обрізає верх картки, вищої за екран');
ok(css.indexOf('margin: auto') !== -1,
   'картка центрована через margin: auto — верх завжди досяжний прокруткою');

/* ---------- дрібниці з ревʼю, що живуть у сторінці ---------- */
ok(fnSrc(html, 'uiMustStay').indexOf('isWelcoming') !== -1,
   'поки триває зустріч після «сумую» — панель настрою не ховається');
ok(has('if (!pickerOpen()) scheduleAutoResume();'),
   'мікрофон авто-прослуховування не вмикається під час вибору');
ok(has('if (state === \'idle\' && !pickerOpen()) say(pick(\'greeting\'));'),
   'привітання не звучить поверх екрана вибору');
ok(has("document.addEventListener('visibilitychange'") && has('window.PetUI.onResume()'),
   'повернення у вкладку (PWA/кіоск) зустрічає питомця');
ok(has('initialSkin: function () { return settings.skin; }'),
   'перший вибір підставляє раніше обраний скін');

/* ---------- підсумок ---------- */
if (fails > 0) {
  console.log('pet-a2-fixes: ' + fails + ' провалено з ' + checks + ' перевірок');
  process.exit(1);
}
console.log('pet-a2-fixes: OK, ' + checks + ' перевірок пройшли');
