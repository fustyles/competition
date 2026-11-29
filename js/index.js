/*
@license
Copyright 2026 Taiwan (ChungYi Fu)

@author https://www.facebook.com/francefu/
@version online
*/

// 修正 Blockly 10.0.0：拖曳頂層積木時不會移到最上層，會從其他積木底下被拖過去
(function () {
	if (!window.Blockly || !Blockly.BlockDragger) return;
	var proto = Blockly.BlockDragger.prototype;
	if (proto.__bringToFrontPatched) return;
	var originalStartDrag = proto.startDrag;
	proto.startDrag = function (currentDragDeltaXY, healStack) {
		originalStartDrag.call(this, currentDragDeltaXY, healStack);
		// 原本只有 mutator 會置頂；這裡在 unplug 之後一律置頂
		if (this.draggingBlock_ && !this.workspace_.isMutator) {
			this.draggingBlock_.bringToFront();
		}
	};
	proto.__bringToFrontPatched = true;
})();

var mainPath = 'https://fustyles.github.io/competition/';
var workspace;
var subWorkspace;
var category;
var categoryBlocks = [];
var categoryExpand = [];
var scratchStyle = false;
var xmlBlockly = "";
var xmlScratch = "";
var workspaceChangeTimer;
var blockChangeTimer;
var createFunctionVariable = ["", []];
var apiKey = "";
var apiModel = "";

// ===== 記憶工作區積木（localStorage）=====
var WORKSPACE_STORAGE_KEY = 'francis_blockly_workspace';
var workspaceSaveTimer;
var workspaceRestoring = true;   // 還原完成前不寫入，避免啟動時的清空動作蓋掉上次的積木

// ===== 記憶題目欄位 question_input（localStorage）=====
var QUESTION_STORAGE_KEY = 'francis_blockly_question';
var questionSaveTimer;
var questionRestoring = true;    // 還原完成前不寫入，避免語系預設文字蓋掉上次的題目

var sheetNames = [
    "國小題型","國中題型",
    "國小基礎練習","國小基礎應用","國中基礎練習","國中基礎應用",
    "114全國賽國中組","114全國賽國小組","113全國賽","113全國賽範例",
    "114花蓮縣國小組","114金門縣國小組","114屏東縣國小組","114苗栗縣國小組",
    "114桃園市國小組","114臺南市國小組","114南投縣國小組","114基隆市國小組",
    "114雲林縣國小組","114新北市國小組","114新竹市國小組","114新竹縣國小組",
    "114嘉義市國小組","114嘉義縣國小組","114彰化縣國小組","114臺中市國小組",
    "114臺北市國小組","114臺東縣國小組","114澎湖縣國小組",
    "114花蓮縣國中組","114金門縣國中組","114屏東縣國中組","114桃園市國中組",
    "114臺南市國中組","114南投縣國中組","114基隆市國中組","114雲林縣國中組",
    "114新北市國中組","114新竹市國中組","114新竹縣國中組","114嘉義市國中組",
    "114嘉義縣國中組","114彰化縣國中組","114臺中市國中組","114臺北市國中組",
    "114臺東縣國中組","114澎湖縣國中組","114苗栗縣國中組"
];

// =====================================================
//  執行計時（「執行」與「驗證」共用）
//  執行期間顯示全螢幕倒數動畫；超過 RUN_TIMEOUT_MS 仍未完成（也沒有出錯）就強制停止。
//  考生在輸入視窗（prompt）輸入資料的期間暫停計時。
//  迴圈積木會插入 __runGuard() 檢查（INFINITE_LOOP_TRAP），無窮迴圈也能在時間到時停止。
// =====================================================
var RUN_TIMEOUT_MS = 20000;   // 執行時間上限（毫秒）

// 多語系文字：從語系檔 msg/zh-hant.js、zh-hans.js、en.js（Blockly.Msg）讀取。
// 文字中的 %1、%2… 依序換成後面的參數；語系檔中沒有這個變數時使用 def（繁體中文預設文字）。
function msgText(key, def) {
	var t = (window.Blockly && Blockly.Msg && Blockly.Msg[key]) || def || key;
	for (var i = 2; i < arguments.length; i++) t = String(t).split('%' + (i - 1)).join(arguments[i]);
	return t;
}

var RunWatch = (function () {
	var RING_LEN = 2 * Math.PI * 28;   // 倒數圓環周長（r = 28）
	var run = null;   // { start, paused, pauseAt, done, onTimeout, onStop, timer, el }

	// 執行期間鎖定鍵盤（滑鼠由全螢幕遮罩擋住），避免操作積木或重複按按鈕
	// 例外：Esc 等同按「立即停止」
	function keyBlocker(e) {
		e.stopPropagation(); e.preventDefault();
		if (e.type === 'keydown' && e.key === 'Escape') stop();
	}
	function lockKeys(on) {
		['keydown', 'keyup', 'keypress'].forEach(function (t) {
			if (on) document.addEventListener(t, keyBlocker, true);
			else document.removeEventListener(t, keyBlocker, true);
		});
	}

	function elapsed() {
		if (!run) return 0;
		var paused = run.paused + (run.pauseAt ? Date.now() - run.pauseAt : 0);
		return Date.now() - run.start - paused;
	}

	function render() {
		if (!run || !run.el) return;
		var left = Math.max(0, RUN_TIMEOUT_MS - elapsed());
		var sec = Math.ceil(left / 1000);
		var el = run.el;
		el.querySelector('.rw-sec').textContent = sec;
		var fg = el.querySelector('.rw-ring-fg');
		fg.style.strokeDashoffset = String(RING_LEN * (1 - left / RUN_TIMEOUT_MS));
		fg.classList.toggle('rw-warn', sec <= 5);
		el.querySelector('.rw-sub').textContent = run.pauseAt
			? msgText('RUN_WATCH_PAUSED', '等待輸入資料中（暫停計時）')
			: msgText('RUN_WATCH_REMAIN', '剩餘 %1 秒，超過 %2 秒將強制停止', sec, Math.round(RUN_TIMEOUT_MS / 1000));
		el.classList.toggle('rw-paused', !!run.pauseAt);
	}

	function tick() {
		if (!run) return;
		if (!run.pauseAt && elapsed() >= RUN_TIMEOUT_MS) { timeout(); return; }
		render();
	}

	function finish() {
		if (!run) return;
		run.done = true;
		clearInterval(run.timer);
		if (run.el) run.el.remove();
		lockKeys(false);
		run = null;
	}

	// 考生按「立即停止」（或 Esc）：結束倒數並通知（只會觸發一次）
	function stop() {
		if (!run || run.done) return;
		var cb = run.onStop || run.onTimeout;
		finish();
		if (cb) { try { cb(); } catch (e) { console.error(e); } }
	}

	// 時間到：結束倒數並通知（只會觸發一次）
	function timeout() {
		if (!run || run.done) return;
		var cb = run.onTimeout;
		finish();
		if (cb) { try { cb(); } catch (e) { console.error(e); } }
	}

	// 倒數畫面的樣式由程式自行加入，不依賴 index.html 或 css 檔（避免樣式沒載入時畫面擠在左上角）
	var RW_CSS = ".run-watch { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 2147482000; display: flex; align-items: center; justify-content: center; background: rgba(30, 38, 58, .45); cursor: wait; user-select: none; font-family: \"Microsoft JhengHei\", \"PingFang TC\", \"Noto Sans TC\", sans-serif; } .run-watch .rw-card { text-align: center; color: #1F2A44; background: #fff; padding: 30px 46px 26px; border-radius: 16px; box-shadow: 0 16px 48px rgba(0, 0, 0, .3); min-width: 280px; } .run-watch .rw-dial { position: relative; width: 120px; height: 120px; margin: 0 auto 14px; } .run-watch svg { width: 100%; height: 100%; transform: rotate(-90deg); } .run-watch .rw-ring-bg { fill: none; stroke: #DDE2EC; stroke-width: 5; } .run-watch .rw-ring-fg { fill: none; stroke: #4C5C8F; stroke-width: 5; stroke-linecap: round; transition: stroke-dashoffset .2s linear, stroke .3s; } .run-watch .rw-ring-fg.rw-warn { stroke: #DC2626; } .run-watch .rw-spin { position: absolute; top: -9px; right: -9px; bottom: -9px; left: -9px; border-radius: 50%; border: 3px solid transparent; border-top-color: #F0A030; border-right-color: #F0A030; animation: rw-rotate 1s linear infinite; } .run-watch .rw-sec { position: absolute; top: 0; right: 0; bottom: 0; left: 0; display: flex; align-items: center; justify-content: center; font-size: 40px; font-weight: bold; color: #4C5C8F; font-variant-numeric: tabular-nums; } .run-watch .rw-title { font-size: 18px; font-weight: bold; letter-spacing: 1px; } .run-watch .rw-title::after { content: \"\"; display: inline-block; width: 1.4em; text-align: left; animation: rw-dots 1.2s steps(4) infinite; } .run-watch .rw-sub { margin-top: 6px; font-size: 13px; color: #6B7489; } .run-watch .rw-stop { margin-top: 16px; padding: 9px 26px; border: 0; border-radius: 8px; background: #DC2626; color: #fff; font-size: 16px; font-weight: bold; font-family: inherit; letter-spacing: 1px; cursor: pointer; } .run-watch .rw-stop:hover { background: #B91C1C; } .run-watch .rw-stop small { font-size: 12px; font-weight: normal; opacity: .85; margin-left: 2px; } .run-watch.rw-paused .rw-spin { animation-play-state: paused; border-top-color: #CBD2E1; border-right-color: #CBD2E1; } .run-watch.rw-paused .rw-sub { color: #C2410C; font-weight: bold; } @keyframes rw-rotate { to { transform: rotate(360deg); } } @keyframes rw-dots { 0% { content: \"\"; } 25% { content: \".\"; } 50% { content: \"..\"; } 75% { content: \"...\"; } }";
	function ensureStyle() {
		if (document.getElementById('run-watch-style')) return;
		var st = document.createElement('style');
		st.id = 'run-watch-style';
		st.textContent = RW_CSS;
		(document.head || document.documentElement).appendChild(st);
	}
	// onStop：考生按「立即停止」時呼叫（省略時與逾時相同處理）
	function start(title, onTimeout, onStop) {
		finish();
		ensureStyle();
		run = { start: Date.now(), paused: 0, pauseAt: 0, done: false, onTimeout: onTimeout, onStop: onStop, timer: null, el: null };
		// 全螢幕遮罩：執行期間整個畫面鎖定
		var host = document.body;
		var el = document.createElement('div');
		el.className = 'run-watch';
		el.setAttribute('role', 'alertdialog');
		el.setAttribute('aria-live', 'polite');
		el.innerHTML =
			'<div class="rw-card">' +
				'<div class="rw-dial">' +
					'<div class="rw-spin"></div>' +
					'<svg viewBox="0 0 64 64"><circle class="rw-ring-bg" cx="32" cy="32" r="28"></circle>' +
					'<circle class="rw-ring-fg" cx="32" cy="32" r="28" style="stroke-dasharray:' + RING_LEN + '"></circle></svg>' +
					'<div class="rw-sec"></div>' +
				'</div>' +
				'<div class="rw-title"></div>' +
				'<div class="rw-sub"></div>' +
				'<button type="button" class="rw-stop">' + msgText('RUN_WATCH_STOP', '■ 立即停止') + '<small>' + msgText('RUN_WATCH_STOP_KEY', '（Esc）') + '</small></button>' +
			'</div>';
		el.querySelector('.rw-title').textContent = title;
		el.querySelector('.rw-stop').addEventListener('click', function () { stop(); });
		host.appendChild(el);
		run.el = el;
		lockKeys(true);
		if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
		// 焦點移到「立即停止」按鈕：焦點若留在執行結果區（iframe）內，按 Esc 不會傳到這個頁面
		try { el.querySelector('.rw-stop').focus({ preventScroll: true }); } catch (e) {}
		run.timer = setInterval(tick, 200);
		render();
	}

	return {
		start: start,
		finish: finish,
		timeout: timeout,
		stop: stop,
		isActive: function () { return !!run; },
		// 考生輸入資料期間暫停計時
		pause: function (on) {
			if (!run) return;
			if (on && !run.pauseAt) run.pauseAt = Date.now();
			else if (!on && run.pauseAt) { run.paused += Date.now() - run.pauseAt; run.pauseAt = 0; }
			render();
		},
		// 迴圈中呼叫：超過時間就丟出例外結束程式（主執行緒被迴圈佔住時，計時器無法觸發，只能靠這裡檢查）
		guard: function () {
			if (run && !run.pauseAt && elapsed() >= RUN_TIMEOUT_MS) {
				setTimeout(timeout, 0);
				throw new Error('__RUN_TIMEOUT__');
			}
		}
	};
})();
window.__runGuard = function () { RunWatch.guard(); };
window.__runPause = function (on) { RunWatch.pause(on); };

// 每個迴圈積木（重複、當…重複、計數、清單逐項）產生的程式碼都會加上這一行檢查
Blockly.JavaScript.INFINITE_LOOP_TRAP = 'if (window.parent && window.parent.__runGuard) window.parent.__runGuard();\n';

// 執行錯誤時給考生的簡單原因提示
function runErrorHint(msg) {
	msg = String(msg || '');
	if (/is not defined/.test(msg))                       return msgText('RUN_HINT_NOT_DEFINED', '使用了不存在的變數或函式，請檢查變數名稱是否正確、是否已經設定過值。');
	if (/Cannot read prop|of undefined|of null/.test(msg)) return msgText('RUN_HINT_UNDEFINED', '使用了沒有值的資料（例如清單中不存在的項目），請檢查變數是否已設定、清單位置是否超出範圍。');
	if (/is not a function/.test(msg))                    return msgText('RUN_HINT_NOT_FUNCTION', '把不是函式的資料當成函式使用，請檢查積木的組合。');
	if (/call stack/i.test(msg))                          return msgText('RUN_HINT_STACK', '函式一直呼叫自己沒有停止（遞迴沒有結束條件）。');
	if (/Invalid array length/.test(msg))                 return msgText('RUN_HINT_ARRAY', '清單長度設定錯誤（例如負數或太大的數）。');
	return msgText('RUN_HINT_DEFAULT', '請檢查積木的組合、變數的值與資料型態（例如把文字當成數字計算）。');
}
function runStoppedHint() {
	return msgText('RUN_HINT_STOPPED', '程式在執行完成前被停止。若程式一直沒有結束，請檢查迴圈的結束條件，或程式是否在等待輸入資料。');
}
function runTimeoutHint() {
	return msgText('RUN_HINT_TIMEOUT', '程式在 %1 秒內沒有執行完成。可能原因：迴圈的結束條件一直不成立（無窮迴圈）、重複次數太多，或等待（延遲）的時間太長。', Math.round(RUN_TIMEOUT_MS / 1000));
}

// =====================================================
//  作答說明：輸入與輸出規則（選擇「進階版」進入網頁後顯示；與競賽版相同，但不含計分說明）
//  文字可在語系檔加入 RULES_* 變數翻譯；沒有時使用繁體中文預設文字
// =====================================================
function showAnswerRules() {
	if (document.getElementById('examRulesOverlay')) return;
	if (!document.getElementById('examRulesStyle')) {
		var css = document.createElement('style');
		css.id = 'examRulesStyle';
		css.textContent =
			'#examRulesOverlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;' +
			'background:rgba(30,38,58,.72);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);' +
			'font-family:"Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif;color:#1f2937;animation:erFade .25s ease-out;}' +
			'@keyframes erFade{from{opacity:0}to{opacity:1}}' +
			'@keyframes erRise{from{transform:translateY(14px);opacity:0}to{transform:none;opacity:1}}' +
			'#examRulesOverlay .er-box{width:min(760px,100%);max-height:100%;display:flex;flex-direction:column;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 16px 48px rgba(0,0,0,.35);animation:erRise .3s ease-out;}' +
			'#examRulesOverlay .er-head{background:linear-gradient(135deg,#4a5d85,#66709a);color:#fff;padding:18px 26px;}' +
			'#examRulesOverlay .er-head h2{margin:0;font-size:22px;letter-spacing:2px;}' +
			'#examRulesOverlay .er-head p{margin:4px 0 0;font-size:14px;opacity:.88;}' +
			'#examRulesOverlay .er-body{padding:18px 26px 6px;overflow-y:auto;}' +
			'#examRulesOverlay .er-rule{display:flex;gap:14px;padding:14px 0;border-bottom:1px dashed #e2e6ef;}' +
			'#examRulesOverlay .er-rule:last-child{border-bottom:0;}' +
			'#examRulesOverlay .er-num{flex:0 0 32px;height:32px;border-radius:50%;background:#eef1f8;color:#4a5d85;font-weight:bold;font-size:17px;display:flex;align-items:center;justify-content:center;}' +
			'#examRulesOverlay .er-text{flex:1;font-size:16px;line-height:1.85;}' +
			'#examRulesOverlay .er-text h3{margin:2px 0 4px;font-size:17px;color:#3b4b6e;}' +
			'#examRulesOverlay .er-chip{display:inline-block;min-width:1.6em;padding:1px 9px;margin:2px 1px;border-radius:6px;font-family:Consolas,Menlo,"Courier New",monospace;font-size:15px;font-weight:bold;text-align:center;line-height:1.6;vertical-align:middle;}' +
			'#examRulesOverlay .er-in{background:#fff4e5;color:#b45309;border:1px solid #f6c48a;}' +
			'#examRulesOverlay .er-out{background:#e8f1fb;color:#1d4f91;border:1px solid #9cc0ea;}' +
			'#examRulesOverlay .er-plain{background:#f3f4f6;color:#374151;border:1px solid #d1d5db;}' +
			'#examRulesOverlay .er-arrow{color:#9aa3b5;margin:0 3px;font-weight:bold;}' +
			'#examRulesOverlay .er-demo{margin:10px 0 4px;border:1px solid #e2e6ef;border-radius:10px;overflow:hidden;}' +
			'#examRulesOverlay .er-demo table{border-collapse:collapse;width:100%;}' +
			'#examRulesOverlay .er-demo th{width:64px;background:#f5f7fb;color:#4a5d85;font-size:15px;padding:8px 10px;border-bottom:1px solid #e2e6ef;}' +
			'#examRulesOverlay .er-demo td{padding:8px 12px;border-bottom:1px solid #e2e6ef;font-family:Consolas,Menlo,"Courier New",monospace;font-size:17px;letter-spacing:2px;}' +
			'#examRulesOverlay .er-flow{padding:10px 12px;background:#fbfcfe;font-size:15px;line-height:2.1;}' +
			'#examRulesOverlay .er-flow b{color:#4a5d85;margin-right:6px;}' +
			'#examRulesOverlay .er-nw{white-space:nowrap;}' +
			'#examRulesOverlay .er-foot{padding:14px 26px 20px;border-top:1px solid #eef0f5;background:#fafbfd;}' +
			'#examRulesOverlay .er-foot button{width:100%;padding:12px;font-size:18px;font-weight:bold;letter-spacing:4px;color:#fff;background:#4a5d85;border:0;border-radius:10px;cursor:pointer;font-family:inherit;}' +
			'#examRulesOverlay .er-foot button:hover{background:#3b4b6e;}' +
			'#examRulesOverlay .er-foot button:focus-visible{outline:3px solid rgba(125,139,176,.5);outline-offset:2px;}';
		document.head.appendChild(css);
	}
	var chip = function (cls, t) { return '<span class="er-chip ' + cls + '">' + t + '</span>'; };
	var arrow = '<span class="er-arrow">➜</span>';
	var inLabel = msgText('RULES_IN', '輸入'), outLabel = msgText('RULES_OUT', '輸出');
	var ov = document.createElement('div');
	ov.id = 'examRulesOverlay';
	ov.setAttribute('role', 'dialog');
	ov.setAttribute('aria-modal', 'true');
	ov.setAttribute('aria-labelledby', 'examRulesTitle');
	ov.innerHTML =
		'<div class="er-box">' +
			'<div class="er-head"><h2 id="examRulesTitle">' + msgText('RULES_TITLE', '作答說明：輸入與輸出規則') + '</h2>' +
				'<p>' + msgText('RULES_SUBTITLE', '開始作答前請詳細閱讀，並依照以下規則輸入與輸出資料。') + '</p></div>' +
			'<div class="er-body">' +
				'<div class="er-rule"><div class="er-num">1</div><div class="er-text"><h3>' + msgText('RULES_1_TITLE', '先全部輸入，再全部輸出') + '</h3>' +
					msgText('RULES_1_TEXT', '程式必須依照試題所列的資料順序，先依序輸入全部的輸入值，再依序輸出全部的輸出值，<b>輸入與輸出不可穿插</b>。') + '</div></div>' +
				'<div class="er-rule"><div class="er-num">2</div><div class="er-text"><h3>' + msgText('RULES_2_TITLE', '每個值單獨處理一次') + '</h3>' +
					msgText('RULES_2_TEXT', '試題中若有多個值寫在同一行，並以空白隔開（例如 %1），仍要分開處理，也就是執行兩次輸入：%2。輸出的方式也相同。',
						chip('er-plain', '60 75'),
						'<span class="er-nw">' + chip('er-in', inLabel + ' 60') + arrow + chip('er-in', inLabel + ' 75') + '</span>') + '</div></div>' +
					'<div class="er-demo"><table>' +
						'<tr><th>' + inLabel + '</th><td>3<br>45 75 90</td></tr>' +
						'<tr><th>' + outLabel + '</th><td>2 70</td></tr>' +
					'</table><div class="er-flow"><b>' + msgText('RULES_FLOW', '執行順序') + '</b>' +
						chip('er-in', inLabel + ' 3') + arrow + chip('er-in', inLabel + ' 45') + arrow + chip('er-in', inLabel + ' 75') + arrow + chip('er-in', inLabel + ' 90') + arrow +
						chip('er-out', outLabel + ' 2') + arrow + chip('er-out', outLabel + ' 70') +
					'</div></div>' +
			'</div>' +
			'<div class="er-foot"><button type="button" id="examRulesOk">' + msgText('RULES_OK', '我已了解，開始作答') + '</button></div>' +
		'</div>';
	document.body.appendChild(ov);

	// 說明顯示期間攔截鍵盤事件，避免操作到底下的 Blockly 工作區
	var blocker = function (e) { if (!ov.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } };
	['keydown', 'keyup', 'keypress'].forEach(function (t) { document.addEventListener(t, blocker, true); });
	var btn = ov.querySelector('#examRulesOk');
	btn.addEventListener('click', function () {
		['keydown', 'keyup', 'keypress'].forEach(function (t) { document.removeEventListener(t, blocker, true); });
		ov.remove();
	});
	setTimeout(function () { btn.focus(); }, 0);
}
window.showAnswerRules = showAnswerRules;   // 需要時可再次顯示作答說明


document.addEventListener('DOMContentLoaded', function() {
	
	initialMoveDiv();	

	function loadToolbox(renderer, categorySystem, scale) {
		category = [
			categorySystem
		];
	
		var xmlToolbox='<xml id="toolbox">';
		try {
			for (var i=0;i<category.length;i++){
				category[i] = category[i].replace(/\<category /g, "<category expanded=\"false\" ");
				var xml = new DOMParser().parseFromString(category[i],"text/xml");
				xmlToolbox+=new XMLSerializer().serializeToString(xml.firstChild).replace("<xml>","").replace("</xml>","");
			}
		} catch (error) {
			console.log(error);
		}		
		xmlToolbox+='</xml>';

		if (renderer=="zelos") {
			registerContinuoutToolboxCustomFlyout();
			
			workspace = Blockly.inject('root',{
					renderer: 'zelos'
					,theme: 'zelos'				
					,media: 'media/'
					,toolbox: xmlToolbox
					,grid:{spacing: 20,length: 3,colour: '#eee',snap: true}
					,zoom:{controls: true, wheel: false, startScale: scale, maxScale: 3, minScale: 0.3, scaleSpeed: 1.2}
					,trashcan: true
					,move:{
						scrollbars: {
						  horizontal: true,
						  vertical: true
						},
						drag: true,
						wheel: true
					}			
					,plugins: {
					  'flyoutsVerticalToolbox': ContinuousFlyout,
					  'toolbox': ContinuousToolbox,	
					  'metricsManager': ContinuousMetrics,
					}
				});
		} else {
			workspace = Blockly.inject('root',{
					renderer: renderer
					,theme: 'classic'
					,media: 'media/'
					,toolbox: xmlToolbox
					,grid:{spacing: 20,length: 3,colour: '#eee',snap: true}
					,zoom:{controls: true, wheel: false, startScale: scale, maxScale: 3, minScale: 0.3, scaleSpeed: 1.2}
					,trashcan: true
					,move:{
						scrollbars: {
						  horizontal: true,
						  vertical: true
						},
						drag: true,
						wheel: true
					}			
				}
			);	
		}
		
		function onWorkspaceChanged(event) {
			const targetWorkspace = Blockly.getMainWorkspace();
			
			if (event.type === Blockly.Events.BLOCK_DELETE) {
				handleBlockDelete(event);
			}
			
			const allowedTypes = [
				Blockly.Events.BLOCK_CREATE,
				Blockly.Events.BLOCK_DELETE,
				Blockly.Events.BLOCK_MOVE,
				Blockly.Events.BLOCK_CHANGE,
				Blockly.Events.VAR_CREATE,
				Blockly.Events.VAR_DELETE,
				Blockly.Events.VAR_RENAME,
				Blockly.Events.FINISHED_LOADING
			];

			clearTimeout(workspaceChangeTimer);
			workspaceChangeTimer = setTimeout(function(){
				if (allowedTypes.includes(event.type)) {
					if (scratchStyle) {
						xmlScratch = Blockly.Xml.workspaceToDom(targetWorkspace);
						xmlScratch = Blockly.Xml.domToText(xmlScratch);
					} else {	
						xmlBlockly = Blockly.Xml.workspaceToDom(targetWorkspace);
						xmlBlockly = Blockly.Xml.domToText(xmlBlockly);
					}
				}
			}, 250);
		
			if (event.type === Blockly.Events.MOVE || event.type === Blockly.Events.BLOCK_DRAG) {
					clearTimeout(blockChangeTimer);
					blockChangeTimer = setTimeout(function(){
						let eventBlock = targetWorkspace.getBlockById(event.blockId);
						if (eventBlock){
							eventBlock.bringToFront();
							var blocks = [
							  ...this.workspace.getBlocksByType("javascript_variable_ns_scratch"),
							  ...this.workspace.getBlocksByType("javascript_variable_boolean_scratch")
							];
							blocks.forEach(block => {
								if (block)
									checkArgVariableRootBlock(block);
							});
						}
					}, 1000);
			} else if (event.type==Blockly.Events.CREATE) {
				let eventBlock = targetWorkspace.getBlockById(event.blockId);
				if (eventBlock) {
					if (eventBlock.type == "procedures_defnoreturn" || eventBlock.type == "procedures_defreturn") {
						targetWorkspace.getToolbox().refreshSelection();
					}
				}
			} else if (event.type==Blockly.Events.DELETE) {
				if (event.oldJson.type == "procedures_defnoreturn" || event.oldJson.type == "procedures_defreturn") {
					targetWorkspace.getToolbox().refreshSelection();
				}
			}			
		}
		workspace.addChangeListener(onWorkspaceChanged);

		// 工作區積木有變動時（非 UI 事件），停手 3 秒後自動存到瀏覽器
		var thisWorkspace = workspace;
		workspace.addChangeListener(function (event) {
			if (event.isUiEvent) return;
			if (thisWorkspace !== workspace) return;   // 已切換外觀、舊工作區不再儲存
			clearTimeout(workspaceSaveTimer);
			workspaceSaveTimer = setTimeout(saveWorkspaceToStorage, 3000);
		});
		
		function handleBlockDelete(event) {
			const deletedXml = event.oldXml;
			if (!deletedXml) {
				return;
			}

			const blockType = deletedXml.getAttribute('type');

			if (blockType === "javascript_procedures_defnoreturn_scratch") {
				const nameField = deletedXml.querySelector('field[name="NAME"]');
				if (!nameField) return;
				
				var workspaceXml = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
				const mutation = deletedXml.querySelector('mutation');

				Blockly.Events.setGroup(true);
				try {
					if (mutation) {
						var ns = workspace.getBlocksByType("javascript_variable_ns_scratch");
						var b = workspace.getBlocksByType("javascript_variable_boolean_scratch");
						
						const args = mutation.getElementsByTagName('arg');
						for (let i = 0; i < args.length; i++) {
							workspace.deleteVariableById(args[i].getAttribute('varid'));
							
							const varId = args[i].getAttribute('varid');
							const varName = args[i].getAttribute('name');
							const varType = args[i].getAttribute('type');
							
							for (let j=0;j<ns.length;j++) {
								if ("arg_"+ns[j].getFieldValue("variableName")==varName)
									safeDisposeBlock(ns[j]);
							}
							for (let k=0;k<b.length;k++) {
								if ("arg_"+b[k].getFieldValue("variableName")==varName)
									safeDisposeBlock(b[k]);
							}
						}
					}
					
					workspace.getToolbox().refreshSelection();
					workspace.getToolbox().clearSelection();
				} finally {
					Blockly.Events.setGroup(false);
					workspace.render();
				}
			}
		}
		
		function checkArgVariableRootBlock(block) {
			const topBlock = block.getRootBlock(true);
			if (topBlock) {
				// 不在這裡 bringToFront：會把參數積木所在的整串積木拉到最上層，蓋過剛放下的積木
				if (topBlock.type == 'javascript_procedures_defnoreturn_scratch') {
					let argNames = topBlock.arguments_||[];
					for (let i = 0; i < argNames.length; i++) {
						if (argNames[i]=="arg_"+block.getFieldValue("variableName")) {
							block.setWarningText(null);
							return;
						}
					}
				}
				/*
				if (topBlock.type !== 'javascript_procedures_defnoreturn_scratch') {
					try {
						const outputConn = block.outputConnection;
						if (outputConn && outputConn.targetConnection) {
						  const parentConn = outputConn.targetConnection;
						  parentConn.disconnect();
						}
					} finally {
						block.bringToFront();
					}
				}
				*/
			}
			block.setWarningText(Blockly.Msg["JAVASCRIPT_CONNECT_MESSAGE_SCRATCH"]);
		}		
		


		handleFlyoutDoubleClick();
		workspace.scrollCenter();		
		
		return workspace;
	}
	window.loadToolbox = loadToolbox;
	
	function safeDisposeBlock(block, withEvent = false) {
	  if (!block) return;
	  
	  if (block.getParent()) {
		block.unplug(false);
	  }

	  block.inputList.forEach(input => {
		if (input.connection && input.connection.targetBlock()) {
		  input.connection.targetBlock().unplug();
		}
	  });

	  if (block.outputConnection && block.outputConnection.targetConnection) {
		block.outputConnection.disconnect();
	  }

	  block.dispose(withEvent);
	}	
	
	function handleFlyoutDoubleClick(){
		var blocklyWorkspace = document.getElementsByClassName("blocklyFlyout");
		for (var f=0;f<blocklyWorkspace.length;f++) {
			blocklyWorkspace[f].addEventListener('dblclick', function(){ 
				Blockly.hideChaff();
			});
		}
	}
	
	function registerContinuoutToolboxCustomFlyout() {
		registerMyVariable();
		registerMyLists();
		registerMyFunction();
		
		Blockly.Flyout.prototype.getDynamicCategoryContents = function(a){
			this.workspace_.targetWorkspace.toolboxCategoryCallbacks.set('MYVARIABLE' ,Blockly.myvariable.flyoutCategory);
			this.workspace_.targetWorkspace.toolboxCategoryCallbacks.set('MYLIST' ,Blockly.mylist.flyoutCategory);
			this.workspace_.targetWorkspace.toolboxCategoryCallbacks.set('MYFUNCTION' ,Blockly.myfunction.flyoutCategory);		

			a=this.workspace_.targetWorkspace.getToolboxCategoryCallback(a);
			if("function"!==typeof a) {
				throw TypeError("Couldn't find a callback function when opening a toolbox category.");
				return null;
			} else
				return a(this.workspace_.targetWorkspace)
		}		
	}
	
	function registerMyVariable(){
		Blockly.myvariable = {};
		Blockly.MYVARIABLE_CATEGORY_NAME = "MYVARIABLE"; 
		Blockly.myvariable.CATEGORY_NAME = Blockly.MYVARIABLE_CATEGORY_NAME; 
		Blockly.myvariable.NAME_TYPE=Blockly.MYVARIABLE_CATEGORY_NAME;

		Blockly.myvariable.flyoutCategory = function(workspace) {
			var blocks = [];
			const btn = document.createElement("button");
			btn.setAttribute("text","%{BKY_NEW_VARIABLE_OTHER}");
			btn.setAttribute("callbackKey","CREATE_MYVARIABLE");
			
			workspace.registerButtonCallback("CREATE_MYVARIABLE", function(d) {
				const currentWorkspace = d.getTargetWorkspace();
				currentWorkspace.eventHistory = [];
				Blockly.Variables.createVariableButtonHandler(currentWorkspace, null, 'other');			
			});
			blocks.push(btn);
			
			const variables = workspace.getVariablesOfType("other");
			if (variables.length > 0) {
				const latestVariable = variables[variables.length - 1];

				if (Blockly.Blocks['variables_get_other']) {
					variables.sort(Blockly.VariableModel.compareByName);

					for (const variable of variables) {
						const getBlock = Blockly.utils.xml.createElement('block');
						getBlock.setAttribute('type', 'variables_get_other');
						getBlock.setAttribute('gap', '8');
						
						getBlock.appendChild(Blockly.Variables.generateVariableFieldDom(variable));
						blocks.push(getBlock);
					}
				}
				
				if (Blockly.Blocks['variables_set_other']) {
					const listAddXml = '<block type="variables_set_other" gap="8"><field name="VAR" variabletype="other">'+latestVariable.name+'</field><value name="VALUE"><shadow type="text_noquotes"><field name="TEXT">0</field></shadow></value></block>';
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}

				if (Blockly.Blocks['math_change_other']) {
					const listAddXml = '<block type="math_change_other" gap="8"><field name="VAR" variabletype="other">'+latestVariable.name+'</field><value name="DELTA"><shadow type="text_noquotes"><field name="TEXT">1</field></shadow></value></block>';
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));					
				}
			}

			return blocks;
		};

		function registerMyVariableCategory() {
			if (workspace) {
				var r = workspace.registerToolboxCategoryCallback(
					Blockly.MYVARIABLE_CATEGORY_NAME, 
					Blockly.myvariable.flyoutCategory
				);			
			} else {
				setTimeout(registerMyVariableCategory, 100);
			}
		}
		registerMyVariableCategory();
	}
	
	function registerMyLists(){
		Blockly.mylist = {};
		Blockly.MYLIST_CATEGORY_NAME = "MYLIST"; 
		Blockly.mylist.CATEGORY_NAME = Blockly.MYLIST_CATEGORY_NAME; 
		Blockly.mylist.NAME_TYPE=Blockly.MYLIST_CATEGORY_NAME;	

		Blockly.mylist.flyoutCategory = function(workspace) {
			var blocks = [];
			const btn = document.createElement("button");
			btn.setAttribute("text","%{BKY_NEW_LIST}");
			btn.setAttribute("callbackKey","CREATE_MYLIST");
			
			workspace.registerButtonCallback("CREATE_MYLIST", function(d) {
				const currentWorkspace = d.getTargetWorkspace();
				currentWorkspace.eventHistory = [];
				Blockly.Variables.createVariableButtonHandler(currentWorkspace, null, 'Array');		
			});
			blocks.push(btn);
		
	
			const variables = workspace.getVariablesOfType("Array");
			if (variables.length > 0) {
				const latestVariable = variables[variables.length - 1];
				variables.sort(Blockly.VariableModel.compareByName);
			
				if (Blockly.Blocks['variables_get_array']) {
					for (const variable of variables) {
						const getBlock = Blockly.utils.xml.createElement('block');
						getBlock.setAttribute('type', 'variables_get_array');
						getBlock.setAttribute('gap', '24');
						
						getBlock.appendChild(Blockly.Variables.generateVariableFieldDom(variable));
						blocks.push(getBlock);
					}
				}
				
				if (Blockly.Blocks['list_addtolist_scratch']) {
					const listAddXml = '<block type="list_addtolist_scratch" gap="24"><value name="ITEM"><shadow type="text_noquotes"><field name="TEXT">thing</field></shadow></value><field name="VAR" variabletype="Array">'+latestVariable.name+'</field></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}	
				
				if (Blockly.Blocks['list_itemoflist_scratch']) {
					const listAddXml = '<block type="list_itemoflist_scratch" gap="24"><value name="INDEX"><shadow type="text_noquotes"><field name="TEXT">1</field></shadow></value><field name="VAR" variabletype="Array">'+latestVariable.name+'</field></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}

				if (Blockly.Blocks['list_deletealloflist_scratch']) {
					const listAddXml = '<block type="list_deletealloflist_scratch" gap="24"><field name="VAR" variabletype="Array">'+latestVariable.name+'</field></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}	

				if (Blockly.Blocks['list_lengthoflist_scratch']) {
					const listAddXml = '<block type="list_lengthoflist_scratch" gap="24"><field name="VAR" variabletype="Array">'+latestVariable.name+'</field></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}

				if (Blockly.Blocks['list_insertatlist_scratch']) {
					const listAddXml = '<block type="list_insertatlist_scratch" gap="24"><value name="ITEM"><shadow type="text_noquotes"><field name="TEXT">thing</field></shadow></value><field name="VAR" variabletype="Array">'+latestVariable.name+'</field><value name="INDEX"><shadow type="text_noquotes"><field name="TEXT">1</field></shadow></value></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}	

				if (Blockly.Blocks['list_replaceitemoflist_scratch']) {
					const listAddXml = '<block type="list_replaceitemoflist_scratch" gap="24"><field name="VAR" variabletype="Array">'+latestVariable.name+'</field><value name="INDEX"><shadow type="text_noquotes"><field name="TEXT">1</field></shadow></value><value name="ITEM"><shadow type="text_noquotes"><field name="TEXT">thing</field></shadow></value></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}

				if (Blockly.Blocks['list_deleteoflist_scratch']) {
					const listAddXml = '<block type="list_deleteoflist_scratch" gap="24"><field name="VAR" variabletype="Array">'+latestVariable.name+'</field><value name="INDEX"><shadow type="text_noquotes"><field name="TEXT">1</field></shadow></value></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}

				if (Blockly.Blocks['list_listcontainsitem_scratch']) {
					const listAddXml = '<block type="list_listcontainsitem_scratch" gap="24"><field name="VAR" variabletype="Array">'+latestVariable.name+'</field><value name="ITEM"><shadow type="text_noquotes"><field name="TEXT">thing</field></shadow></value></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}

				if (Blockly.Blocks['list_itemnumoflist_scratch']) {
					const listAddXml = '<block type="list_itemnumoflist_scratch" gap="24"><value name="ITEM"><shadow type="text_noquotes"><field name="TEXT">thing</field></shadow></value><field name="VAR" variabletype="Array">'+latestVariable.name+'</field></block>';
			
					blocks.push(Blockly.utils.xml.textToDom(listAddXml));
				}					
			}

			return blocks;
		};

		function registerMyListCategory() {
			if (workspace) {
				workspace.registerToolboxCategoryCallback(
					Blockly.MYLIST_CATEGORY_NAME, 
					Blockly.mylist.flyoutCategory
				);				
			} else {
				setTimeout(registerMyListCategory, 100);
			}
		}
		registerMyListCategory();
	}
	
	const paramContainer = document.getElementById('paramListContainer');
	
	function registerMyFunction(){
		Blockly.myfunction = {};
		Blockly.MYFUNCTION_CATEGORY_NAME = "MYFUNCTION"; 
		Blockly.myfunction.CATEGORY_NAME = Blockly.MYFUNCTION_CATEGORY_NAME; 
		Blockly.myfunction.NAME_TYPE=Blockly.MYFUNCTION_CATEGORY_NAME;	

		Blockly.myfunction.flyoutCategory = function(workspace) {
			var blocks = [];
			const btn = document.createElement("button");
			btn.setAttribute("text","%{BKY_NEW_FUNCTION}");
			btn.setAttribute("callbackKey","CREATE_MYFUNCTION");
			
			workspace.registerButtonCallback("CREATE_MYFUNCTION", function(d) {
				const currentWorkspace = d.getTargetWorkspace();
				currentWorkspace.eventHistory = [];
				
				toggleCreateFunctionForm(1);
                
                if (subWorkspace)
                    subWorkspace.dispose();
				
                subWorkspace = Blockly.inject('createFunctionDiv', {
                    renderer: 'zelos'
                    ,grid:{spacing: 20,length: 3,colour: '#eee',snap: true}
                    ,zoom:{wheel: true, startScale: 1, maxScale: 1.8, minScale: 0.6, scaleSpeed: 1.2}
                    ,move:{
                        scrollbars: {
                          horizontal: false,
                          vertical: false
                        },
                        drag: true,
                        wheel: true
                    }						
                });
                
                subWorkspace.addChangeListener(function(event) {
                    if (event.type == "viewport_change"||event.type == "create") {
                        var blocks = subWorkspace.getAllBlocks();
                        if (blocks.length==1)
                            subWorkspace.centerOnBlock(blocks[0].id);
                    } else if (event.type == "block_field_intermediate_change") {
                        if (event.blockId) {
                            var block = subWorkspace.getBlockById(event.blockId);
                            createFunctionVariable[0] = block.getFieldValue("NAME");
                        }
                    }
                });
				
				createFunctionVariable = ["", []];
				createFunctionVariable[0] = Blockly.Msg["JAVASCRIPT_CREATE_BLOCKNAME_INPUT"];
				paramContainer.innerHTML = "";
				createFunctionBlock();
			});
			blocks.push(btn);
			
			var procedureBlocks = workspace.getBlocksByType("javascript_procedures_defnoreturn_scratch");
	
			for (var i=0;i<procedureBlocks.length;i++) {
				var procBlock = procedureBlocks[i];
				var varModels = procBlock.argumentVarModels_;

				var blockXml = '<block type="javascript_procedures_callnoreturn_scratch"><mutation name="'+procBlock.getFieldValue("NAME")+'">';
				varModels.forEach(function(variable) {
					blockXml += '<arg name="'+variable.name+'" type="'+variable.type+'"></arg>';			  
				});
				blockXml += '</mutation></block>';
				blocks.push(Blockly.utils.xml.textToDom(blockXml));
				
				varModels.forEach(function(variable) {
					if (variable.type=="NS") {
						if (Blockly.Blocks['javascript_variable_ns_scratch']) {
							blocks.push(Blockly.utils.xml.textToDom('<block type="javascript_variable_ns_scratch"><field name="variableName">'+variable.name.replace("arg_","")+'</field></block>'));
						}
					} else if (variable.type=="Boolean") {
						if (Blockly.Blocks['javascript_variable_boolean_scratch']) {
							blocks.push(Blockly.utils.xml.textToDom('<block type="javascript_variable_boolean_scratch"><field name="variableName">'+variable.name.replace("arg_","")+'</field></block>'));
						}
					}
				});
			}
			return blocks;
		};

		function registerMyFunctionCategory() {
			if (workspace) {
				workspace.registerToolboxCategoryCallback(
					Blockly.MYFUNCTION_CATEGORY_NAME, 
					Blockly.myfunction.flyoutCategory
				);				
			} else {
				setTimeout(registerMyFunctionCategory, 100);
			}
		}
		registerMyFunctionCategory();
	}
	
	function createFunctionBlock() {
		if (subWorkspace) {	
			subWorkspace.clear();		
			var xml = '<block type="javascript_createfunction_scratch"><field name="NAME">'+createFunctionVariable[0]+'</field></block>';
			var singleBlock = Blockly.Xml.domToBlock(Blockly.utils.xml.textToDom(xml), subWorkspace);

			for (var i=0;i<createFunctionVariable[1].length;i++) {
				addBlockToInput(singleBlock, "INPUT_"+createFunctionVariable[1][i][0], createFunctionVariable[1][i]);
			}
		}
	}

	function addBlockToInput(block, inputName, fieldValue) {
		let customField;
		if (fieldValue[1]=="NS") {
			customField = new FieldZelosInputBackground(fieldValue[0], null, {
				textColor: '#FFFFFF',
				backgroundColor: '#FF8C1A',
				shapeType: 1
			});
		}
		else if (fieldValue[1]=="Boolean") {
			customField = new FieldZelosInputBackground(fieldValue[0], null, {
				textColor: '#FFFFFF',
				backgroundColor: '#4C97FF',
				shapeType: 2
			});
		} 
		else if (fieldValue[1]=="label") {
			customField = new FieldZelosInputBackground(fieldValue[0], null, {
				textColor: '#FFFFFF',
				backgroundColor: '#59C059',
				shapeType: 0
			});
		}
		
		if (customField && customField.setValidator) {
			const input_field = block.appendDummyInput(inputName).appendField(customField, 'TEXT');
			customField.setValidator(function(newValue) {
				var fieldTpye = "";
				if (this.backgroundStyle_==1)
					fieldTpye = "NS";
				else if (this.backgroundStyle_==2)
					fieldTpye = "Boolean";
				else if (this.backgroundStyle_==0)
					fieldTpye = "label";			
			
				const oldValue = this.getValue();

				if (newValue !== oldValue) {
					const index = createFunctionVariable[1].findIndex(item => {						
						return item[0] === oldValue&&item[1] === fieldTpye;
					});				
					
					if (index !== -1) {
						 createFunctionVariable[1][index][0] = newValue;
						 updateParamContainer(); 
					}
				}
				return newValue;
			});
		}
	}	

	function toggleCreateFunctionForm(show) {
		const formDiv = document.getElementById('createFunction');
		if (show) {
			formDiv.style.display = 'flex'; 			
		} else {
			formDiv.style.display = 'none';
		}
	}
	
	function createFunctionVariableExist(name) {
		const variableModels = workspace.getAllVariables();
		for (const variableModel of variableModels) {
			if (variableModel.name.toLowerCase() === "arg_" + name.toLowerCase()) {
				return true;
			}
		}
		return false;
	}	

	function hasDuplicateNull(dataArray) {
		const variableModels = workspace.getAllVariables();
		const variableNames = variableModels.map(variableModel => variableModel.name);
	
		if (Array.isArray(dataArray)) {
			for (var i = 0; i < dataArray.length - 1; i++) {
				for (var j = i + 1; j < dataArray.length; j++) {
					if (dataArray[i][0] === dataArray[j][0]&&dataArray[i][1]!="label"&&dataArray[j][1]!="label") {
						return Blockly.Msg["JAVASCRIPT_CREATE_VARIABLE_EXIST_SCRATCH"];
					}
				}
			}
		}
		if (Array.isArray(dataArray)) {
			for (var i = 0; i < dataArray.length - 1; i++) {
				if (dataArray[i][0].trim() == "") {
					return Blockly.Msg["JAVASCRIPT_CREATE_VARIABLE_NULL_SCRATCH"];
				} 
				else if (variableNames.includes("arg_"+dataArray[i][0])&&dataArray[i][1]!="label") {
					//return Blockly.Msg["JAVASCRIPT_CREATE_VARIABLE_EXIST_SCRATCH"];
				}
			}
		}
		return "";
	}	
	
    document.getElementById('confirmButton').addEventListener('click', () => {
		createFunctionVariable[0] = subWorkspace.getBlocksByType("javascript_createfunction_scratch")[0].getFieldValue("NAME");
		
		var functionBlocks = workspace.getBlocksByType("javascript_procedures_defnoreturn_scratch");
		for (var i=0;i<functionBlocks.length;i++) {
			if (functionBlocks[i].getFieldValue("NAME")==createFunctionVariable[0]) {
				alert(Blockly.Msg["JAVASCRIPT_CREATE_FUNCTION_EXIST_SCRATCH"]);
				//return;
			}
		}
		
		var message = hasDuplicateNull(createFunctionVariable[1]);
		if (message) {
			alert(message);
			return;
		}
		
        toggleCreateFunctionForm(false);
		
		var xml = '<block type="javascript_procedures_defnoreturn_scratch">\n'+
		'<mutation>\n';
		for (var i=0;i<createFunctionVariable[1].length;i++) {
			if (createFunctionVariable[1][i][0].trim()!=""&&createFunctionVariable[1][i][1]!="label")
				xml += '<arg name="'+"arg_"+createFunctionVariable[1][i][0]+'" varid="'+createFunctionVariable[1][i][2]+'" type="'+createFunctionVariable[1][i][1]+'"></arg>\n';
		}	
		xml += '</mutation>\n'+		
		'<field name="NAME">'+createFunctionVariable[0]+'</field>\n';
		var title = "";
		for (var i=0;i<createFunctionVariable[1].length;i++) {
			if (createFunctionVariable[1][i][0].trim()!=""&&createFunctionVariable[1][i][1]=="label")
				title += createFunctionVariable[1][i][0]+' ';
		}
		xml += '<field name="TITLE">'+title+'</field>\n';
		xml += '<comment pinned="false"></comment>\n'+
		'</block>';
		
		var domBlock = Blockly.utils.xml.textToDom(xml);
		var block = Blockly.Xml.domToBlock(domBlock, workspace);
			
		Blockly.Events.disable();
		try {
			workspace.getToolbox().refreshSelection();
			workspace.getToolbox().clearSelection();
		} catch (e) {
			console.error(e);
		} finally {
			Blockly.Events.enable();
			workspace.render();
			document.getElementById('javascript_content').style.display = "none";
		}
    });
	
    document.getElementById('cancelButton').addEventListener('click', () => {
        toggleCreateFunctionForm(false);
		
		workspace.getToolbox().clearSelection();
    });		

    
	function toggleAiAssistantForm(show) {
		const formDiv = document.getElementById('aiAssistant');
		if (show) {
			formDiv.style.display = 'flex'; 			
		} else {
			formDiv.style.display = 'none';
		}
	}
	window.toggleAiAssistantForm = toggleAiAssistantForm;
    
    document.getElementById('button_ai').addEventListener('click', () => {	
        toggleAiAssistantForm(true);
    });

	function toggleImportQuestionForm(show) {
		const formDiv = document.getElementById('importQuestion');
		if (show) {
			formDiv.style.display = 'flex'; 			
		} else {
			formDiv.style.display = 'none';
		}
	}
	window.toggleImportQuestionForm	 = toggleImportQuestionForm;
	
    document.getElementById('button_question').addEventListener('click', () => {
		var id = document.getElementById('importQuestion_sheet_id').value;
		if (id=="") {
			document.getElementById('importQuestion_sheet_id').value = Blockly.Msg["IMPORTQUESTION_SHEET_ID"];
			document.getElementById('importQuestion_sheet_name').value = Blockly.Msg["IMPORTQUESTION_SHEET_NAME"];
		}		
			
        toggleImportQuestionForm(true);
    }); 

    document.getElementById('button_resetSheet').addEventListener('click', () => {
        document.getElementById('importQuestion_sheet_id').value = Blockly.Msg["IMPORTQUESTION_SHEET_ID"];
        document.getElementById('importQuestion_sheet_name').value = Blockly.Msg["IMPORTQUESTION_SHEET_NAME"];
        document.getElementById('importQuestionsList').innerHTML = "";
    });    
	
    document.getElementById('editButton').addEventListener('click', () => {
		const sheetId = Blockly.Msg["IMPORTQUESTION_SHEET_ID"];
		const gid = Blockly.Msg["IMPORTQUESTION_SHEET_GID"];

		const url = `https://docs.google.com/spreadsheets/d/${sheetId}/edit#gid=${gid}`;
		window.open(url, "_blank");		
    });		

    document.getElementById('importCancelButton').addEventListener('click', () => {
        toggleImportQuestionForm(false);
    });	
	
    document.getElementById('importQuestionsButton').addEventListener('click', () => {
		document.getElementById('importQuestionsList').innerHTML = "";
		
		var sheetID = document.getElementById('importQuestion_sheet_id').value;
		var sheetName = document.getElementById('importQuestion_sheet_name').value;
		var keyword = document.getElementById('importQuestion_sheet_keyword').value;
		
		if (sheetID.indexOf("https")>=0) {
			sheetID = sheetID.match(/\/d\/([a-zA-Z0-9_-]+)/)[0];
			sheetID = sheetID.replace("/d/", "");
		}
			
		function spreadsheetsql_QueryResponse_question(res) {
			spreadsheetsql_QueryResponse(res, "question");
		}
		window.spreadsheetsql_QueryResponse_question = spreadsheetsql_QueryResponse_question;

		async function spreadsheetsql_getDataFinish_question(head_response, response) {
			spreadsheetsql_getQuestionsList('importQuestionsList', "question", true);
            reloadZoom();
		};
		window.spreadsheetsql_getDataFinish_question = spreadsheetsql_getDataFinish_question;

		spreadsheetsql_settings(sheetID, sheetName, "question");
	
		if (!keyword)
			spreadsheetsql_executeSql('select *', "question");
		else
			spreadsheetsql_executeSql("select * where A like '%"+keyword+"%' or B like '%"+keyword+"%' or C like '%" +keyword+"%' or D like '%"+keyword+"%'", "question");
    });
    
    document.getElementById('button_standardpage').addEventListener('click', () => {
		window.location.href = "offline";
    });     
    
	function toggleConsoleForm(show) {
		const formDiv = document.getElementById('consoleLog');
		if (show) {
			formDiv.style.display = 'flex'; 

            var metrics = Blockly.getMainWorkspace().getMetrics();
            formDiv.style.left = (metrics.toolboxWidth + 100) + 'px';
            formDiv.style.top = (metrics.viewHeight - 280) + 'px';
            formDiv.style.width = '200px';
            formDiv.style.height = '300px';
            
            var div = document.getElementById('console_output');
            div.innerHTML = '';

		} else {
			formDiv.style.display = 'none';
		}
	}
	window.toggleConsoleForm = toggleConsoleForm;

    document.getElementById('consoleCancelButton').addEventListener('click', () => {
        toggleConsoleForm(false);
    });	
    
    var box = document.getElementById('consoleLog');
    var header = document.getElementById('console_header');
    var offsetX = 0, offsetY = 0, dragging = false;

    header.addEventListener('pointerdown', function (e) {
        if (e.target.closest('#consoleCancelButton')) return;

        var rect = box.getBoundingClientRect();
        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;

        box.style.left = rect.left + 'px';
        box.style.top = rect.top + 'px';
        box.style.right = 'auto';
        box.style.bottom = 'auto';

        dragging = true;
        header.setPointerCapture(e.pointerId);
        e.preventDefault();
    });

    header.addEventListener('pointermove', function (e) {
        if (!dragging) return;

        var maxX = window.innerWidth - box.offsetWidth;
        var maxY = window.innerHeight - box.offsetHeight;
        var x = Math.min(Math.max(0, e.clientX - offsetX), maxX);
        var y = Math.min(Math.max(0, e.clientY - offsetY), maxY);

        box.style.left = x + 'px';
        box.style.top = y + 'px';
    });

    function stopDrag(e) {
        if (!dragging) return;
        dragging = false;
        header.releasePointerCapture(e.pointerId);
    }
    header.addEventListener('pointerup', stopDrag);
    header.addEventListener('pointercancel', stopDrag); 

	function toggleBugReportForm(show) {
		const formDiv = document.getElementById('bugReport');
		if (show) {
			formDiv.style.display = 'flex'; 

            var metrics = Blockly.getMainWorkspace().getMetrics();
            formDiv.style.left = (metrics.viewWidth/2 - 250) + 'px';
            formDiv.style.top = (metrics.viewHeight/2 - 200) + 'px';
            formDiv.style.width = '500px';
            formDiv.style.height = '400px';
            
            var div = document.getElementById('bugReport_message');
            div.value = '';

		} else {
			formDiv.style.display = 'none';
		}
	}
	window.toggleBugReportForm = toggleBugReportForm;
    
    document.getElementById('button_report').addEventListener('click', () => {	
        toggleBugReportForm(true);
    });
    
    document.getElementById('bugReportCancelButton').addEventListener('click', () => {	
        toggleBugReportForm(false);
    });  
    
    document.getElementById('bugReportSendButton').addEventListener('click', () => {
        const textareaMessage = document.getElementById('bugReport_message');        
        var response = linebot_push_message(Blockly.Msg["LINEBOT_TOKEN"], Blockly.Msg["LINEBOT_USERID"], textareaMessage.value);
        if (response == 1) {
            textareaMessage.value = Blockly.Msg["BUGREPORT_SEND_OK"];
            setTimeout(function () {
              toggleBugReportForm(false);
            }, 1000);    
        }
        else 
            alert(Blockly.Msg["BUGREPORT_SEND_ERROR"] + "\n\n" + response);
    }); 
    
	function promptAndAddParam(type) {
		var message = hasDuplicateNull(createFunctionVariable[1]);
		if (message) {
			alert(message);
			return;
		}	
		
		var promptText = prompt(Blockly.Msg["JAVASCRIPT_CREATE_VARIABLE_TITLE_SCRATCH"]);
		if (promptText) {
			if (type!="label"&&createFunctionVariableExist(promptText)) {
				alert(Blockly.Msg["JAVASCRIPT_CREATE_VARIABLE_EXIST_SCRATCH"]);
				return;
			}	

			createFunctionVariableAdd(promptText, type);			
			updateParamContainer();
			createFunctionBlock();
		}			
	}

	function addParamTag(name, type, varid) {
		const tag = document.createElement('div');
		tag.className = `param-tag ${type}`;
		tag.setAttribute('data-name', name);
		tag.setAttribute('data-type', type);
		tag.setAttribute('data-varid', varid);
		tag.classList.add("draggable");

		const deleteBtn = document.createElement('span');
		deleteBtn.className = 'delete-btn';
		deleteBtn.textContent = 'x'; 
		
		deleteBtn.onclick = function(event) {
			event.stopPropagation();
			createFunctionVariableDelete(tag.getAttribute('data-varid'));
			paramContainer.removeChild(tag);
		};

		tag.textContent = name;
		tag.appendChild(deleteBtn);
		
		paramContainer.appendChild(tag);
	}
	
	function createFunctionVariableAdd(name, type) {
		createFunctionVariable[1].push([name, type, Blockly.utils.idGenerator.genUid()]);		
	}
	
	function createFunctionVariableDelete(varid) {
		const index = createFunctionVariable[1].findIndex(item => {
			return (item[2] === varid);
		});		
		createFunctionVariable[1].splice(index, 1);
		updateParamContainer();
		createFunctionBlock();		
	}

	function updateParamContainer() {
		paramContainer.innerHTML = "";
		var createFunctionVariableTemp = [];
		for (var i=0;i<createFunctionVariable[1].length;i++) {
			if (createFunctionVariable[1][i][1] != "label") {
				addParamTag(createFunctionVariable[1][i][0], createFunctionVariable[1][i][1], createFunctionVariable[1][i][2]);
				createFunctionVariableTemp.push([createFunctionVariable[1][i][0], createFunctionVariable[1][i][1], createFunctionVariable[1][i][2]]);
			}
		}
		for (var i=0;i<createFunctionVariable[1].length;i++) {
			if (createFunctionVariable[1][i][1] == "label") {			
				addParamTag(createFunctionVariable[1][i][0], createFunctionVariable[1][i][1], createFunctionVariable[1][i][2]);
				createFunctionVariableTemp.push([createFunctionVariable[1][i][0], createFunctionVariable[1][i][1], createFunctionVariable[1][i][2]]);
			}
		}
		createFunctionVariable[1] = createFunctionVariableTemp;
	}
	
	function showTrashCanIcon(field) {
		if (field.name == "NAME") return;

		var subworkspace = field.sourceBlock_.workspace;
		const fieldCoords = getFieldWorkspaceCoordinates(subworkspace, field);		
		const fieldPageCoords = toPageCoordinates(subworkspace, fieldCoords);
		
		const ICON_WIDTH = 22; 
		const ICON_HEIGHT = 28;

		const fieldRect = field.getSvgRoot().getBoundingClientRect();
		const fieldWidth = fieldRect.width;
		
		const X_CENTERING_ADJUSTMENT = 0;
		const Y_SPACING_OFFSET = -20;		

		const finalX = fieldPageCoords.x + (fieldWidth / 2) - (ICON_WIDTH / 2) + X_CENTERING_ADJUSTMENT;
		const finalY = fieldPageCoords.y - ICON_HEIGHT + Y_SPACING_OFFSET;

		const createFunctionDiv = document.getElementById("createFunctionDiv");
		
		const trashIconElement = document.createElement("img");
		trashIconElement.id = "trashIconElement";
		trashIconElement.src = Blockly.Msg["ICON_TRASH"];
		trashIconElement.width = ICON_WIDTH;
		trashIconElement.height = ICON_HEIGHT;
		trashIconElement.style.position = 'absolute';
		trashIconElement.style.left = `${finalX}px`;
		trashIconElement.style.top = `${finalY}px`;
		trashIconElement.style.display = 'block';
		
		createFunctionDiv.appendChild(trashIconElement);
		const trashClickHandler = (event) => {
			event.stopPropagation();
			event.preventDefault();			
			trashClickHandle(field); 
		};
		trashIconElement.addEventListener('click', trashClickHandler);
		
		const leftIconElement = document.createElement("img");
		leftIconElement.id = "leftIconElement";
		leftIconElement.src = Blockly.Msg["ICON_LEFT"];
		leftIconElement.width = ICON_WIDTH;
		leftIconElement.height = ICON_HEIGHT;
		leftIconElement.style.position = 'absolute';
		leftIconElement.style.left = `${finalX-ICON_WIDTH*2}px`;
		leftIconElement.style.top = `${finalY}px`;
		leftIconElement.style.display = 'block';
		
		createFunctionDiv.appendChild(leftIconElement);
		const leftClickHandler = (event) => {
			event.stopPropagation();
			event.preventDefault();			
			leftClickHandle(field); 
		};
		leftIconElement.addEventListener('click', leftClickHandler);

		const rightIconElement = document.createElement("img");
		rightIconElement.id = "rightIconElement";
		rightIconElement.src = Blockly.Msg["ICON_RIGHT"];
		rightIconElement.width = ICON_WIDTH;
		rightIconElement.height = ICON_HEIGHT;
		rightIconElement.style.position = 'absolute';
		rightIconElement.style.left = `${finalX+ICON_WIDTH*2}px`;
		rightIconElement.style.top = `${finalY}px`;
		rightIconElement.style.display = 'block';
		
		createFunctionDiv.appendChild(rightIconElement);
		const rightClickHandler = (event) => {
			event.stopPropagation();
			event.preventDefault();			
			rightClickHandle(field); 
		};
		rightIconElement.addEventListener('click', rightClickHandler);		
	}
	window.showTrashCanIcon = showTrashCanIcon;
	
	function trashClickHandle(field) {
		var fieldName = field.value_;
		var fieldTpye = "";
		if (field.backgroundStyle_==1)
			fieldTpye = "NS";
		else if (field.backgroundStyle_==2)
			fieldTpye = "Boolean";
		else if (field.backgroundStyle_==0)
			fieldTpye = "label";
		const index = createFunctionVariable[1].findIndex(item => {
			return (item[0] === fieldName&&item[1] === fieldTpye);
		});
		if (index!=-1) {
			createFunctionVariableDelete(createFunctionVariable[1][index][2]);
			hideTrashCanIcon(field);
		}
	}
	
	function leftClickHandle(field) {
		var fieldName = field.value_;
		var fieldTpye = "";
		if (field.backgroundStyle_==1)
			fieldTpye = "NS";
		else if (field.backgroundStyle_==2)
			fieldTpye = "Boolean";
		else if (field.backgroundStyle_==0)
			fieldTpye = "label";
		const index = createFunctionVariable[1].findIndex(item => {
			return (item[0] === fieldName&&item[1] === fieldTpye);
		});
		if (index!=-1) {
			if (createFunctionVariable[1][index-1]) {
				var exchangeItem = createFunctionVariable[1][index];
				createFunctionVariable[1][index] = createFunctionVariable[1][index-1];
				createFunctionVariable[1][index-1] = exchangeItem;
				
				updateParamContainer();
				createFunctionBlock();				
			}
		}
	}

	function rightClickHandle(field) {
		var fieldName = field.value_;
		var fieldTpye = "";
		if (field.backgroundStyle_==1)
			fieldTpye = "NS";
		else if (field.backgroundStyle_==2)
			fieldTpye = "Boolean";
		else if (field.backgroundStyle_==0)
			fieldTpye = "label";
		const index = createFunctionVariable[1].findIndex(item => {
			return (item[0] === fieldName&&item[1] === fieldTpye);
		});
		if (index!=-1) {
			if (createFunctionVariable[1][index+1]) {
				var exchangeItem = createFunctionVariable[1][index];
				createFunctionVariable[1][index] = createFunctionVariable[1][index+1];
				createFunctionVariable[1][index+1] = exchangeItem;
				
				updateParamContainer();
				createFunctionBlock();				
			}
		}
	}	
	
	function hideTrashCanIcon(field) {
		var trashIconElement = document.getElementById("trashIconElement");
		if (trashIconElement)
			trashIconElement.parentNode.removeChild(trashIconElement);
		var leftIconElement = document.getElementById("leftIconElement");
		if (leftIconElement)
			leftIconElement.parentNode.removeChild(leftIconElement);
		var rightIconElement = document.getElementById("rightIconElement");
		if (rightIconElement)
			rightIconElement.parentNode.removeChild(rightIconElement);		
	}
	window.hideTrashCanIcon = hideTrashCanIcon;
	
	function getFieldWorkspaceCoordinates(subworkspace, field) {
		const fieldSvgElement = field.getSvgRoot();
		const workspaceCoords = subworkspace.getSvgXY(fieldSvgElement);
		
		if (workspaceCoords && typeof workspaceCoords.x === 'number') {
			return {
				x: workspaceCoords.x,
				y: workspaceCoords.y
			};
		}
	}
	
	function toPageCoordinates(subworkspace, workCoords) {
		const scale = subworkspace.getScale();
		
		const rootElement = subworkspace.getInjectionDiv();
		const svgRect = rootElement.getBoundingClientRect();
		
		const pageX_scaled = workCoords.x;
		const pageY_scaled = workCoords.y;

		const pageX = pageX_scaled + svgRect.left;
		const pageY = pageY_scaled + svgRect.top;

		return { x: pageX, y: pageY };
	}	

	function initialMoveDiv() {
		const container = document.getElementById('paramListContainer');
		// 確保這些變數在外部作用域被定義 (例如在 document.addEventListener('DOMContentLoaded', ...) 內部)
		let draggedElement = null; 
		let offsetX = 0;           // 滑鼠點擊點與元素左邊緣的偏移量
		let offsetY = 0;           // 滑鼠點擊點與元素上邊緣的偏移量

		const handleMouseDown = (e) => {
			// 確保只對 .draggable 元素響應，且不是刪除按鈕
			if (!e.target.classList.contains('draggable') || e.target.classList.contains('delete-btn')) {
				return;
			}

			draggedElement = e.target;
			
			// 1. 獲取元素在文檔流中的當前位置 (相對於視口)
			const rect = draggedElement.getBoundingClientRect();
			
			// 2. 計算滑鼠點擊位置和元素左上角位置的【偏移量】
			offsetX = e.clientX - rect.left;
			offsetY = e.clientY - rect.top;

			// 將元素設定為 dragging 狀態 (這會將其 position 設為 absolute)
			document.body.classList.add('no-select');
			draggedElement.classList.add('dragging');
			
			// 3. 設定元素的初始絕對定位位置 (非常重要！)
			// 必須先將 position 設為 absolute 才能透過 style.left/top 定位。
			// 在這一步，元素應該看起來完全沒有移動。
			draggedElement.style.left = rect.left + 'px';
			draggedElement.style.top = rect.top + 'px';
			
			// 註冊 document 上的移動和釋放事件
			document.addEventListener('mousemove', handleMouseMove);
			document.addEventListener('mouseup', handleMouseUp);

			// 阻止瀏覽器默認的拖曳行為 (例如圖片拖曳)
			e.preventDefault(); 
		};
		
		
		/**
		 * 處理滑鼠移動事件 (拖曳中)
		 * @param {MouseEvent} e - 滑鼠事件對象
				 */
		const handleMouseMove = (e) => {
			if (!draggedElement) return;

			// 根據滑鼠當前位置 減去 偏移量，計算元素的新位置
			const newX = e.clientX - offsetX; // <-- 使用了 offsetX
			const newY = e.clientY - offsetY; // <-- 使用了 offsetY

			// 更新元素的位置
			draggedElement.style.left = newX + 'px';
			draggedElement.style.top = newY + 'px';
		};

		/**
		 * 處理滑鼠釋放事件 (拖曳結束)
		 * @param {MouseEvent} e - 滑鼠事件對象
		 */
		const handleMouseUp = (e) => {
			if (!draggedElement) return;

			// 移除 document 上的事件監聽器
			document.removeEventListener('mousemove', handleMouseMove);
			document.removeEventListener('mouseup', handleMouseUp);
			
			document.body.classList.remove('no-select');
			
			// 獲取所有 div 元素
			const allElements = Array.from(container.children).filter(el => el.classList.contains('draggable'));
			const currentIndex = allElements.indexOf(draggedElement);
			
			if (currentIndex === -1) {
				 // 發生錯誤，重置樣式並退出
				resetDraggedElement();
				return;
			}

			// 被拖曳元素的中心 X 坐標
			const draggedRect = draggedElement.getBoundingClientRect();
			const draggedCenterX = draggedRect.left + draggedRect.width / 2;
			
			let targetElement = null;

			// 1. 檢查右邊的元素 (如果存在)
			const nextIndex = currentIndex + 1;
			if (nextIndex < allElements.length) {
				const nextElement = allElements[nextIndex];
				const nextRect = nextElement.getBoundingClientRect();
				// 如果被拖曳元素的中心點越過了右邊元素的左邊緣
				if (draggedCenterX > nextRect.left + nextRect.width / 2) {
					targetElement = nextElement;
				}
			}

			// 2. 檢查左邊的元素 (如果還沒有找到目標，並且左邊元素存在)
			if (!targetElement) {
				const prevIndex = currentIndex - 1;
				if (prevIndex >= 0) {
					const prevElement = allElements[prevIndex];
					const prevRect = prevElement.getBoundingClientRect();
					// 如果被拖曳元素的中心點越過了左邊元素的右邊緣
					if (draggedCenterX < prevRect.left + prevRect.width / 2) {
						 targetElement = prevElement;
					}
				}
			}
			
			// 執行交換
			if (targetElement) {
				swapElements(draggedElement, targetElement);
			}
			
			// 重置被拖曳元素的樣式和狀態
			resetDraggedElement();
			
			updateVariablesList();
		};
		
		/**
		 * 交換兩個 DOM 元素的位置
		 * @param {HTMLElement} node1 - 元素 A
		 * @param {HTMLElement} node2 - 元素 B
		 */
		const swapElements = (node1, node2) => {
			// node1 (被拖曳的) 和 node2 (目標) 必須在同一個父元素內
			const parent = node1.parentNode;
			
			// 判斷 node1 在 node2 的前面還是後面
			if (Array.from(parent.children).indexOf(node1) < Array.from(parent.children).indexOf(node2)) {
				// node1 在 node2 前面: 將 node2 插入到 node1 的前面，然後將 node1 插入到 node2 的新位置 (即 node2 的下一個元素)
				parent.insertBefore(node2, node1);
				parent.insertBefore(node1, node2.nextSibling);
			} else {
				// node1 在 node2 後面: 將 node1 插入到 node2 的前面，然後將 node2 插入到 node1 的新位置 (即 node1 的下一個元素)
				parent.insertBefore(node1, node2);
				parent.insertBefore(node2, node1.nextSibling);
			}
		};
		
		/**
		 * 重置被拖曳元素的樣式
		 */
		const resetDraggedElement = () => {
			 if (draggedElement) {
				draggedElement.classList.remove('dragging');
				draggedElement.style.position = ''; // 移除 position 屬性，回歸到 CSS 的設定 (relative)
				draggedElement.style.left = '';     // 清除絕對定位的坐標
				draggedElement.style.top = '';
				draggedElement.style.zIndex = '';
				draggedElement = null;              // 清空當前被拖曳元素
				offsetX = 0;
				offsetY = 0;
			}
		};

		container.addEventListener('mousedown', handleMouseDown);
	}

	function updateVariablesList() {
		const container = document.getElementById('paramListContainer');
		
		if (!container) {
			return [];
		}

		const divElements = container.querySelectorAll('div');
		
		var createFunctionVariable1 = ["", []];
		Array.from(divElements).map(div => {
			createFunctionVariable1[0] = createFunctionVariable[0];
			for (var i=0;i<createFunctionVariable[1].length;i++) {
				if (createFunctionVariable[1][i][0]==div.getAttribute('data-name')&&createFunctionVariable[1][i][1]==div.getAttribute('data-type')) {
					createFunctionVariable1[1].push([createFunctionVariable[1][i][0],createFunctionVariable[1][i][1],createFunctionVariable[1][i][2]]);
					break;
				}
			} 
		});
		createFunctionVariable = createFunctionVariable1;
		updateParamContainer();
		createFunctionBlock();
	}	
	
    document.getElementById('createFunction_add_ns').addEventListener('click', () => {
        promptAndAddParam('NS');
    });
	
	document.getElementById('createFunction_add_b').addEventListener('click', () => {
        promptAndAddParam('Boolean');
    });	
	
    document.getElementById('createFunction_add_l').addEventListener('click', () => {
        promptAndAddParam('label');
    });
		
	setTimeout(function(){
		loadToolbox('geras', catSystem, 0.9);
		//scratchStyle = true;
		//loadToolbox('zelos', catSystemScratch, 0.9);
		updateMsg();
		newFile();
		restoreWorkspaceFromStorage();   // 載入上次編輯的積木
		restoreQuestionFromStorage();    // 載入上次的題目內容（需在 updateMsg 之後，才不會被預設文字蓋掉）
	}, 1000);

	function addScript(url) {
		var s = document.createElement("script");
		s.type = "text/javascript";
		s.src = location.href.substr(0, location.href.lastIndexOf("/"))+"/"+url;
		$("body").append(s);
	}

	function checkCategoryExist(child) {
		for (var i=1;i<customCategory.length;i++) {
			if (child==customCategory[i][2])
				customCategory.splice(i, 1);
		}
	}	
		
	$(function() {
        $("#javascript_content").draggable({
            handle: "#javascript_title",   // 只能拖標題列（標題列本來就是 cursor: move）
            cancel: "a, .contentzoom, .contentzoom_resize, .contentzoom_hide, .contentzoom_enlarge",
            //containment: "#main",          // 不能拖出主畫面
            scroll: false                  // 拖到邊緣時不要捲動頁面
        });
        $("#javascript_content").resizable({
            containment: "#main",          // 不能拉超過主畫面
            minWidth: 250,
            minHeight: 150
        });
        initQuestionSplitter();
	});

	// 試題欄位與執行結果欄位之間的分隔條：上下拖曳調整兩區高度，雙擊還原 60% / 35%
	function initQuestionSplitter() {
		var splitter = document.getElementById('question_splitter');
		var codeDiv  = document.getElementById('javascript_code');
		var topEl    = document.getElementById('question_input');
		var bottomEl = document.getElementById('iframe_output');
		if (!splitter || !codeDiv || !topEl || !bottomEl) return;

		var MIN = 40;   // 每一區最少保留的高度 (px)
		var startY, startTop, total;
		var shield = null;   // 拖曳時暫時覆蓋畫面的透明遮罩

		splitter.addEventListener('pointerdown', function (e) {
			if (e.button !== 0) return;
			e.preventDefault();
			startY   = e.clientY;
			startTop = topEl.offsetHeight;
			total    = topEl.offsetHeight + bottomEl.offsetHeight;   // 兩區總高度維持不變
			splitter.setPointerCapture(e.pointerId);
			codeDiv.classList.add('splitting');
			// 拖曳中用透明遮罩蓋住 iframe，避免游標滑進輸出區時事件被 iframe 吃掉。
			// 注意：不可直接切換 iframe 的 pointer-events，Chrome 在拖曳結束後會讓 iframe 收不到滑鼠滾輪。
			if (!shield) {
				shield = document.createElement('div');
				shield.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483647;cursor:row-resize;background:transparent;';
			}
			document.body.appendChild(shield);
		});

		splitter.addEventListener('pointermove', function (e) {
			if (!splitter.hasPointerCapture(e.pointerId)) return;
			var newTop = Math.max(MIN, Math.min(total - MIN, startTop + (e.clientY - startY)));
			// 百分比是以內容區高度計算，需扣掉上下 padding（底部預留給縮放把手的空間）
			var cs = getComputedStyle(codeDiv);
			var h = codeDiv.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
			// 用百分比設定，之後縮放整個視窗時兩區仍維持比例
			topEl.style.height    = (newTop / h * 100) + '%';
			bottomEl.style.height = ((total - newTop) / h * 100) + '%';
		});

		function endDrag(e) {
			if (splitter.hasPointerCapture(e.pointerId)) splitter.releasePointerCapture(e.pointerId);
			codeDiv.classList.remove('splitting');
			if (shield && shield.parentNode) shield.parentNode.removeChild(shield);
		}
		splitter.addEventListener('pointerup', endDrag);
		splitter.addEventListener('pointercancel', endDrag);
		splitter.addEventListener('lostpointercapture', endDrag);

		splitter.addEventListener('dblclick', function () {
			topEl.style.height    = '60%';
			bottomEl.style.height = '35%';
		});
	}
	
	function newFile() {
		workspace.clear(true);
		var xmlDoc = Blockly.utils.xml.textToDom('<xml></xml>');
		Blockly.Xml.domToWorkspace(xmlDoc, workspace);
		workspace.scrollCenter();
		
		xmlBlockly = "";	
		xmlScratch = "";
		
		resetOutput();
		
		//Blockly.getMainWorkspace().clearUndo();
	}

	// 將目前工作區（含 Blockly / Scratch 兩種外觀的積木）存到 localStorage
	function saveWorkspaceToStorage() {
		if (workspaceRestoring || !workspace) return;
		try {
			var xmlText = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
			if (scratchStyle)
				xmlScratch = xmlText;
			else
				xmlBlockly = xmlText;

			var data = {
				version: 1,
				style: scratchStyle ? 'scratch' : 'blockly',
				blockly: xmlBlockly || '',
				scratch: xmlScratch || '',
				time: Date.now()
			};
			localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(data));
		} catch (e) {
			console.log('saveWorkspaceToStorage:', e);
		}
	}
	window.saveWorkspaceToStorage = saveWorkspaceToStorage;

	// 開啟網頁時還原上次的工作區
	function restoreWorkspaceFromStorage() {
		workspaceRestoring = true;
		try {
			var raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
			if (!raw) return;
			var data = JSON.parse(raw);
			var savedBlockly = data.blockly || '';
			var savedScratch = data.scratch || '';

			if (data.style === 'scratch') {
				// 切換成 Scratch 外觀：changeToolboxStyle 會自動載入 xmlScratch
				scratchStyle = true;
				xmlScratch = savedScratch;
				changeToolboxStyle();
				xmlBlockly = savedBlockly;   // changeToolboxStyle 會用空白工作區覆蓋，這裡補回
			} else {
				xmlBlockly = savedBlockly;
				xmlScratch = savedScratch;
				if (savedBlockly)
					Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(savedBlockly), workspace);
			}

			// 不呼叫 toolbox.refreshSelection()：Scratch 外觀的 ContinuousToolbox 會因此自動打開積木清單
			workspace.scrollCenter();
		} catch (e) {
			// 資料損毀時清除記憶，回到空白工作區
			console.log('restoreWorkspaceFromStorage:', e);
			try { localStorage.removeItem(WORKSPACE_STORAGE_KEY); } catch (e2) {}
			try { workspace.clear(true); } catch (e3) {}
		} finally {
			workspaceRestoring = false;
		}
	}

	// 關閉或切換分頁時立即再存一次，避免最後 3 秒內的變動遺失
	window.addEventListener('pagehide', function () {
		saveWorkspaceToStorage();
		saveQuestionToStorage();
	});
	document.addEventListener('visibilitychange', function () {
		if (document.visibilityState === 'hidden') {
			saveWorkspaceToStorage();
			saveQuestionToStorage();
		}
	});

	// 將題目欄位 question_input 的內容存到 localStorage
	function saveQuestionToStorage() {
		clearTimeout(questionSaveTimer);
		if (questionRestoring) return;
		var el = document.getElementById('question_input');
		if (!el) return;
		try {
			localStorage.setItem(QUESTION_STORAGE_KEY, el.value);
		} catch (e) {
			console.log('saveQuestionToStorage:', e);
		}
	}
	window.saveQuestionToStorage = saveQuestionToStorage;

	function scheduleQuestionSave() {
		if (questionRestoring) return;
		clearTimeout(questionSaveTimer);
		questionSaveTimer = setTimeout(saveQuestionToStorage, 3000);   // 停手 3 秒後儲存
	}

	// 開啟網頁時還原上次的題目內容
	function restoreQuestionFromStorage() {
		questionRestoring = true;
		try {
			var el = document.getElementById('question_input');
			if (!el) return;
			var saved = localStorage.getItem(QUESTION_STORAGE_KEY);
			if (saved !== null) {
				el.value = saved;
				el.scrollTop = 0;
			}
		} catch (e) {
			console.log('restoreQuestionFromStorage:', e);
		} finally {
			questionRestoring = false;
		}
	}

	(function () {
		var el = document.getElementById('question_input');
		if (!el) return;

		// 自己輸入（打字、貼上、剪下）
		el.addEventListener('input', scheduleQuestionSave);

		// 匯入題目等程式直接設定 value 時不會觸發 input 事件，
		// 這裡攔截 value 的寫入，讓程式改寫的內容也會被儲存
		try {
			var desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
			if (desc && desc.get && desc.set) {
				Object.defineProperty(el, 'value', {
					configurable: true,
					enumerable: desc.enumerable,
					get: function () { return desc.get.call(this); },
					set: function (v) {
						desc.set.call(this, v);
						scheduleQuestionSave();
					}
				});
			}
		} catch (e) {
			console.log('question_input value hook:', e);
		}
	})();
	
	function iframeWrite(iframe_id, iframe_code) {
		var iframe = document.getElementById(iframe_id);
		iframe.contentWindow.document.open();
		iframe.contentWindow.document.write(iframe_code);
		iframe.contentWindow.document.close();
		// 執行或驗證中不搶焦點：焦點須留在「立即停止」按鈕，Esc 才有作用
		if (!RunWatch.isActive()) iframe.focus();
	}
	
	function resetOutput() {
		iframeWrite("iframe_output", "");
	}
	
	document.getElementById('button_code').onclick = function () {
		var div = document.getElementById('javascript_content');
		if (div.style.display == "none") {
			div.style.display = "block";
		}
		else {
			div.style.display = "none";
		}
	}
    
	document.getElementById('button_hide').onclick = function () {
		var div = document.getElementById('javascript_content');
		div.style.display = "none";
	}    
	
	document.getElementById('button_reset').onclick = function () {
		var result = confirm(Blockly.Msg.BUTTON_RESET);
		if (result) {
			newFile();
		}
	}
    
	document.getElementById('button_enlarge').onclick = function () {
		var div = document.getElementById('javascript_content');

        var metrics = Blockly.getMainWorkspace().getMetrics();
        div.style.left = (metrics.toolboxWidth + 272) + 'px';
        div.style.top = "64px";
        div.style.width = (metrics.viewWidth - 300) + 'px';
        div.style.height = (metrics.viewHeight - 45) + 'px';
        
        document.getElementById("question_input").style.width = "100%";
        document.getElementById("question_input").style.height = "100%"; 
        document.getElementById("iframe_output").style.display = "none";  
        document.getElementById("question_splitter").style.display = "none"; 
	}    

	document.getElementById('button_save_xml').onclick = function () {
		try {
			var xml = Blockly.Xml.workspaceToDom(workspace);
			if (scratchStyle)
				xml.setAttribute('platform', 'scratch');
			else
				xml.setAttribute('platform', 'blockly');
			var xmlText = Blockly.Xml.domToText(xml);

			var link = document.createElement('a');
			link.download="id_number.xml";
			link.href="data:application/octet-stream;utf-8," + encodeURIComponent(xmlText);
			document.body.appendChild(link);
			link.click();
			link.remove();	

			/*
				var code = Blockly.JavaScript.workspaceToCode(workspace);
				code = js_beautify(code);
	
				var link = document.createElement('a');
				link.download="id_number.js";
				link.href="data:application/octet-stream;utf-8," + encodeURIComponent(code);
				document.body.appendChild(link);
				link.click();
				link.remove();	
			*/
		} catch (e) {
			alert(e);
		}
	}
	
	document.getElementById('button_png').onclick = function () {
		Blockly.downloadScreenshot(workspace)
	}	
	
	var output_result = "";

	async function gemini_chat_response(gemini_chat_data) {

	}
	window.gemini_chat_response = gemini_chat_response;
	
	// 放在主程式之前的獨立 <script>：主程式有語法錯誤（整段無法執行）或在 main() 之外出錯時，
	// 也會立即回報錯誤，不必等到 20 秒逾時
	var IFRAME_ERROR_TRAP = "<script>window.onerror=function(m,s,l,c,e){try{var f=window.frameElement;if(f&&!f.title){f.setAttribute('data-error',(e&&e.message)?e.message:String(m));f.title='err';}}catch(x){}};window.addEventListener('unhandledrejection',function(ev){try{var f=window.frameElement,e=ev.reason;if(f&&!f.title){f.setAttribute('data-error',(e&&e.message)?e.message:String(e));f.title='err';}}catch(x){}});<\/script>";

	// 執行：輸出顯示在下方執行結果區；執行中顯示倒數動畫，逾時、出錯或按「立即停止」時停止並提示原因
	function runCode() {
	  if (RunWatch.isActive()) return;
	  var code = Blockly.JavaScript.workspaceToCode(workspace);

	  // 包裝 prompt：考生輸入資料期間通知外層暫停計時
	  var promptHook = "(function(){var p=window.prompt;window.prompt=function(m,d){try{parent.__runPause(true);}catch(e){}try{return p.call(window,m,d);}finally{try{parent.__runPause(false);}catch(e){}}};})();";

	  // 「輸出至訊息視窗」積木改為寫入執行結果（橙色），與輸入、輸出依時間順序排列在同一區
	  var consoleHook = "window.__consoleToBody=true;";

	  var iframe_code="\<!DOCTYPE html\>\<html\>\<head\>\<meta charset='utf-8'\>\<meta http-equiv='Access-Control-Allow-Headers' content='Origin, X-Requested-With, Content-Type, Accept'\>\<meta http-equiv='Access-Control-Allow-Methods' content='GET,POST,PUT,DELETE,OPTIONS'\>\<meta http-equiv='Access-Control-Allow-Headers' content='Origin, X-Requested-With, Content-Type, Accept'\>\<meta http-equiv='Access-Control-Allow-Methods' content='GET,POST,PUT,DELETE,OPTIONS'\>\<meta http-equiv='Access-Control-Allow-Origin' content='*'\>\<meta http-equiv='Access-Control-Allow-Credentials' content='true'\>\<script src='https://ajax.googleapis.com/ajax/libs/jquery/3.7.1/jquery.min.js'\>\<\/script\>";

	  iframe_code += "\<\/head\>\<body\>" + IFRAME_ERROR_TRAP + "\<script\>"+promptHook+consoleHook+js_beautify("const delay=(seconds)=>{return new Promise((resolve)=>{setTimeout(resolve,seconds*1000);});};const main=async()=>{try{"+code+"}catch(e){console.log(e);window.frameElement.setAttribute('data-error',(e&&e.message)?e.message:String(e));window.frameElement.title = 'err';return;}window.frameElement.title = 'ok';}main();")+"\<\/script\>\<\/body\>\<\/html\>";

	  var container = document.getElementById('iframeContainer');
	  if (container) container.remove();
	  container = document.createElement('div');
	  container.id = 'iframeContainer';
	  document.body.appendChild(container);

	  var iframe = document.createElement("iframe");
	  iframe.id = "iframe_0";
	  iframe.style.width = "0";
	  iframe.style.height = "0";
	  iframe.style.border = "none";
	  container.appendChild(iframe);

	  var finished = false;
	  var bodyText = function () {
		try { return iframe.contentWindow.document.body.innerText; } catch (e) { return ''; }
	  };
	  var formatOutput = function (text) {
		return text.replace(/ /g,"&nbsp;").replace(/\n/g, "<br>");
	  };
	  // 執行結果改取 HTML（去掉 <script>），保留訊息的橙色；取不到時退回純文字
	  var bodyHtml = function () {
		try {
			var b = iframe.contentWindow.document.body.cloneNode(true);
			b.querySelectorAll('script').forEach(function (el) { el.remove(); });
			return b.innerHTML.trim();
		} catch (e) { return formatOutput(bodyText()); }
	  };
	  var end = function (html) {
		if (finished) return;
		finished = true;
		RunWatch.finish();
		container.remove();               // 清除執行中的 iframe
		iframeWrite("iframe_output", html);
	  };

	  // 逾時：強制停止並提示
	  RunWatch.start(msgText('RUN_WATCH_RUNNING', '程式執行中'), function () {
		var out = bodyHtml();
		end((out ? out + '<br>' : '') + runMessageHtml('timeout'));
	  }, function () {
		var out = bodyHtml();
		end((out ? out + '<br>' : '') + runMessageHtml('stopped'));
	  });

	  var checkFinish = function () {
		if (finished || !iframe.isConnected) return;
		var body = null;
		try { body = iframe.contentWindow.document.body; } catch (e) {}
		if (body && iframe.title == "ok") {
		  end(bodyHtml());
		} else if (body && iframe.title == "err") {
		  var err = iframe.getAttribute('data-error') || '';
		  if (err === '__RUN_TIMEOUT__') { RunWatch.timeout(); return; }   // 迴圈中的時間檢查已逾時
		  var out = bodyHtml();
		  end((out ? out + '<br>' : '') + runMessageHtml('error', err));
		} else {
		  setTimeout(checkFinish, 100);
		}
	  };

	  iframe.onload = function () {
		iframe.onload = null;
		checkFinish();
	  };

	  try {
		iframeWrite("iframe_output", "");
		iframeWrite(iframe.id, iframe_code);
	  } catch (e) {
		console.log(e);
		end(runMessageHtml('error', e && e.message));
	  }
	  setTimeout(checkFinish, 100);   // onload 未觸發時也會檢查
	}

	// 執行結果區（iframe）中的提示訊息：kind = 'timeout' 或 'error'
	function runMessageHtml(kind, detail) {
		var esc = function (t) { return String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
		var box = 'margin:10px 0;padding:12px 14px;border-radius:8px;font-family:Microsoft JhengHei,PingFang TC,Noto Sans TC,sans-serif;line-height:1.7;font-size:15px;';
		if (kind === 'stopped') {
			return '<div style="' + box + 'background:#EEF1F8;border:1px solid #B7BFD6;color:#3B4A78;">' +
				'<b style="font-size:16px;">' + esc(msgText('RUN_MSG_STOPPED', '⏹ 已手動停止執行')) + '</b><br>' + esc(runStoppedHint()) + '</div>';
		}
		if (kind === 'timeout') {
			return '<div style="' + box + 'background:#FFF7ED;border:1px solid #FDBA74;color:#9A3412;">' +
				'<b style="font-size:16px;">' + esc(msgText('RUN_MSG_TIMEOUT', '⏱ 執行超過 %1 秒，已強制停止', Math.round(RUN_TIMEOUT_MS / 1000))) + '</b><br>' + esc(runTimeoutHint()) + '</div>';
		}
		return '<div style="' + box + 'background:#FEF2F2;border:1px solid #FCA5A5;color:#991B1B;">' +
			'<b style="font-size:16px;">' + esc(msgText('RUN_MSG_ERROR', '❌ 程式執行發生錯誤，已停止')) + '</b><br>' + esc(runErrorHint(detail)) +
			(detail ? '<br><span style="font-size:13px;color:#7F1D1D;">' + esc(msgText('RUN_MSG_DETAIL', '錯誤訊息：%1', detail)) + '</span>' : '') + '</div>';
	}

	/*
		Program Validation Function Description:

		Question: Input the dividend and the divisor, output the quotient.

		Test Data Format: 1st input value; 2nd input value; Correct validation value
		(Semicolon ";" separates numbers or strings, followed by the correct value for validation)

		Window input: 12;4;3 → Automatically input 12 and 4, compare whether the output value equals the validation value 3
	*/
	document.getElementById('button_test').onclick = function () {
		if (RunWatch.isActive()) return;   // 執行或驗證中
		document.getElementById('javascript_content').style.display = "block";
		reloadZoom();
        document.getElementById("question_input").style.height = "35%";
        document.getElementById("iframe_output").style.height = "60%";
		
	    if (scratchStyle) {
		  const topBlocks = workspace.getBlocksByType("javascript_start_scratch", false); 
		  if (topBlocks.length!=1) {
			iframeWrite("iframe_output", Blockly.Msg["JAVASCRIPT_START_ALERT_SCRATCH"]);
			//alert(Blockly.Msg["JAVASCRIPT_START_ALERT_SCRATCH"]);
			if (topBlocks.length==0) {
				var xml = '<block type="javascript_start_scratch" x="10" y="10"></block>';
				//Blockly.Xml.domToBlock(Blockly.utils.xml.textToDom(xml), workspace);			
			}
			return;
		  }
	    }
		
		const blocks_blockly = workspace.getBlocksByType("javascript_data_output", false); 
		const blocks_scratch = workspace.getBlocksByType("javascript_data_output_scratch", false);
		if (blocks_blockly.length==0 && blocks_scratch.length==0) {
			if (scratchStyle)
				iframeWrite("iframe_output", Blockly.Msg["JAVASCRIPT_OUTPUT_ALERT_SCRATCH"]);
			else
				iframeWrite("iframe_output", Blockly.Msg["JAVASCRIPT_OUTPUT_ALERT"]);
			return;
		}
        
        toggleConsoleForm(false);

		var question_input = document.getElementById("question_input").value;
		const jsonRegex = /\{[\s\S]*?\}/;
		const match = question_input.match(jsonRegex);
		var inputArray = [];
		if (match) {
			try {
				var jsonObject = JSON.parse(match[0]);
				inputArray = jsonObject.data;
			} catch (e) {
				console.error("JSON Parsing Error:", e);
				alert(Blockly.Msg["TEST_DATA_JSON_ERROR"]);
				return;
			}
		} else {
            iframeWrite("iframe_output", "");
            var input;
            var i = 0;
            while (true) {
                i++;
                input = prompt(Blockly.Msg["TEST_CODE_MESSAGE"].replace("%1", i));
                if (input === null || input.trim() === "") {
                    break;
                }
                inputArray.push(input);
            }
		}	  

		if (inputArray.length>0) {
			iframeWrite("iframe_output", Blockly.Msg["TEST_RUNNING"]);
			runMultipleIframeTests(inputArray);
		}
	}
	
	// 驗證結果以表格呈現（與普通版的正式評分相同格式）：
	//   答對 5 / 5 筆測資
	//   2026/11/22 13:10:01
	//   # | 測資 | 輸出 | 結果
	function testMsg(key, def) {
		var t = (Blockly.Msg && Blockly.Msg[key]) || def;
		for (var i = 2; i < arguments.length; i++) t = String(t).split('%' + (i - 1)).join(arguments[i]);
		return t;
	}
	function testEscape(t) {
		return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
	}
	function testTime(d) {
		var p = function (n) { return (n < 10 ? '0' : '') + n; };
		return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
	}
	// 輸出中的 [orange]…[/orange]（讀入的測資，顯示藍色）、[blue]…[/blue]（程式輸出，顯示橘紅色）標色
	function testColorOutput(text) {
		return testEscape(text)
			.replace(/\[orange\]/g, '<span style="color:#1D4ED8;">').replace(/\[\/orange\]/g, '</span>')   // 讀入的測資：藍色
			.replace(/\[blue\]/g, '<span style="color:#C2410C;">').replace(/\[\/blue\]/g, '</span>');      // 程式輸出：橘紅色
	}
	// note：'timeout' 或 'stopped' 時在表格上方顯示說明
	function renderTestResults(results, note) {
		var passed = results.filter(function (r) { return r.outcome === 'pass'; }).length;
		var cell = 'padding:6px;border:1px solid #E5E8EF;';
		var th = 'padding:6px;border:1px solid #DDE2EC;background:#EEF1F7;color:#3A4A6B;white-space:nowrap;';
		var io = cell + 'text-align:left;word-break:break-all;font-family:Consolas,Menlo,"Courier New",monospace;font-size:13px;';
		var rows = results.map(function (r, i) {
			var lab = r.outcome === 'pass' ? ['#15803D', testMsg('GRADE_PASS', '✔ 通過')]
				: r.outcome === 'error' ? ['#B91C1C', testMsg('GRADE_ERROR', '❌ 執行錯誤')]
				: r.outcome === 'timeout' ? ['#C2410C', testMsg('GRADE_TIMEOUT', '⏱ 逾時')]
				: r.outcome === 'stopped' ? ['#9CA3AF', testMsg('GRADE_CASE_STOPPED', '－ 已停止')]
				: ['#B91C1C', testMsg('GRADE_FAIL', '✘ 不通過')];
			var out = (r.output != null && r.output !== '') ? testColorOutput(r.output) : '<span style="color:#9CA3AF;">—</span>';
			if (r.outcome === 'error' && r.error)
				out += '<div style="color:#B91C1C;font-family:inherit;font-size:12px;">' + testEscape(r.error) + '</div>';
			return '<tr><td style="' + cell + 'text-align:center;">' + (i + 1) + '</td>' +
				'<td style="' + io + '">' + testEscape(r.input) + '</td>' +
				'<td style="' + io + '">' + out + '</td>' +
				'<td style="' + cell + 'text-align:center;white-space:nowrap;font-weight:bold;color:' + lab[0] + ';">' + testEscape(lab[1]) + '</td></tr>';
		}).join('');
		return '<div style="font-family:\'Microsoft JhengHei\',\'PingFang TC\',\'Noto Sans TC\',sans-serif;color:#1f2937;padding:4px 2px;">' +
			'<div style="font-size:18px;margin:2px 0 8px;">' +
				testMsg('GRADE_CORRECT', '答對 %1 / %2 筆測資', '<b style="font-size:26px;color:#C2410C;">' + passed + '</b>', results.length) +
				'<span style="display:block;font-size:13px;color:#6b7280;margin-top:2px;">' + testTime(new Date()) + '</span></div>' +
			'<table style="width:100%;border-collapse:collapse;font-size:14px;"><thead><tr>' +
				'<th style="' + th + '">#</th>' +
				'<th style="' + th + '">' + testEscape(testMsg('GRADE_TH_INPUT', '測資')) + '</th>' +
				'<th style="' + th + '">' + testEscape(testMsg('GRADE_TH_OUTPUT', '輸出')) + '</th>' +
				'<th style="' + th + '">' + testEscape(testMsg('GRADE_TH_RESULT', '結果')) + '</th>' +
			'</tr></thead><tbody>' + rows + '</tbody></table></div>' +
			(note ? runMessageHtml(note) : '');
	}

	function runMultipleIframeTests(inputArray, containerId = 'iframeContainer') {
		if (inputArray.length === 0) return;

		// 每筆測資的結果依原本順序記錄（各 iframe 完成的先後不一定）
		var cases = [];
		inputArray.forEach(function (testCode, index) {
			if (testCode != "") cases.push({ index: index, input: String(testCode).trim() });
		});
		var results = new Array(cases.length);
		let completedCount = 0;
		let totalTests = cases.length;
		if (totalTests === 0) return;

		let container = document.getElementById(containerId);
		if (container) {
			container.parentNode.removeChild(container);
		}
		container = document.createElement('div');
		container.id = containerId;
		document.body.appendChild(container);		

		// 全部結束（含逾時、手動停止）：補上未完成的測資並顯示結果
		var finished = false;
		var finishAll = function (note) {
			if (finished) return;
			finished = true;
			RunWatch.finish();
			for (var k = 0; k < results.length; k++) {
				if (!results[k]) results[k] = { input: cases[k].input, output: null, outcome: note || 'stopped', error: null };
			}
			if (container) container.remove();   // 清除執行中的 iframe
			iframeWrite("iframe_output", renderTestResults(results, note));
		};
		RunWatch.start(testMsg('RUN_WATCH_TESTING', '驗證中（%1 組測資）', totalTests),
			function () { finishAll('timeout'); },
			function () { finishAll('stopped'); });

		cases.forEach((c, pos) => {
			const iframe = document.createElement("iframe");
			iframe.id = "iframe_" + c.index;
			iframe.style.width = "0";
			iframe.style.height = "0";
			iframe.style.border = "none";
			
			container.appendChild(iframe);

			iframe.onload = async function() {
			  iframe.onload = null;
			  
			  const checkFinish = async () => {
				if (finished || !iframe.isConnected) return;
				const body = iframe.contentWindow.document.body;
				if (!body) return;

				if (iframe.title=="ok"||iframe.title=="err") {
				  var err = iframe.getAttribute('data-error');
				  if (err === '__RUN_TIMEOUT__') { RunWatch.timeout(); return; }   // 迴圈中的時間檢查已逾時
				  results[pos] = {
					  input: c.input,
					  output: iframe.getAttribute('data-user'),                     // 程式的輸出（含標色記號）
					  outcome: iframe.title == "ok" ? 'pass' : (err ? 'error' : 'fail'),
					  error: err
				  };
				  completedCount++;
				  if (completedCount === totalTests) finishAll(null);
				} else {
				  setTimeout(checkFinish, 100);
				}
			  };

			  checkFinish();
			};

			runTest(iframe, c.input);
		});
	}	

	function runTest(iframe, input) {
		var code = Blockly.JavaScript.workspaceToCode(workspace);
		code = code.replace(/variable_input\(/g,"variable_input_test('"+input.replace(/\\/g, "\\\\").replace(/\'/g, "\\\'")+"', ");
		code = code.replace(/data_output\(/g,"data_output_test('"+input.replace(/\\/g, "\\\\").replace(/\'/g, "\\\'")+"', ");		
		code = 'var systemAnswer = "'+input+'"; var userAnswer = ""; var userAnswerHTML = ""; var variable_data_test_index = -1;\n' + code;
        
		var blocks_scratch = workspace.getBlocksByType("javascript_data_input_scratch");       

		if (blocks_scratch.length==0) {
			code += ''+
			'async function variable_input_test (input, msg, type){\n'+
			'  if (input === null) {'+
			'      input = "";'+
			'  }'+			
			'  variable_data_test_index++;\n'+
			'  var arr = input.split(";");\n'+
			'  if (variable_data_test_index>(arr.length-1)) return "";\n'+			
			'  input = arr[variable_data_test_index];\n'+
			'  userAnswer += (variable_data_test_index>0 ? ";" : "") + input;\n'+
			'  userAnswerHTML += (variable_data_test_index>0 ? ";" : "") + "[orange]" + input + "[/orange]";\n'+ 			
			'  if (type=="NUMBER")\n'+
			'  	input = Number(input);\n'+
			'  else\n'+
			'    input = input;\n'+
			'  //document.body.insertAdjacentHTML("beforeend", (msg?(msg+"："):"")+String(input).replace(/ /g,"&nbsp;")+"<br>");\n'+
			'  return input;\n'+
			'}';
			
		} else {
			code += ''+
			'async function variable_input_test (input, msg){\n'+
			'  if (input === null || input === undefined) {'+
			'      input = "";'+
			'  }'+			
			'  variable_data_test_index++;\n'+
			'  var arr = input.split(";");\n'+
			'  if (variable_data_test_index>(arr.length-1)) return "";\n'+			
			'  input = arr[variable_data_test_index];\n'+					
			'  userAnswer += (variable_data_test_index>0 ? ";" : "") + input;\n'+	
			'  userAnswerHTML += (variable_data_test_index>0 ? ";" : "") + "[orange]" + input + "[/orange]";\n'+             
            '  if (input.trim() !== "" && !isNaN(input) && input.replace(/[+\\-.]/g, "").length <= 15)\n'+
            '      input = Number(input);\n'+
			'  //document.body.insertAdjacentHTML("beforeend", (msg?(msg+"："):"")+String(input).replace(/ /g,"&nbsp;")+"<br>");\n'+		
			'  return input;\n'+
			'}\n';
		}

		code += ''+
			'async function data_output_test (input, msg, text) {\n'+
			'  if (input === null) {'+
			'      input = "";'+
			'  }'+
			'  variable_data_test_index++;\n'+			
			'  var arr = input.split(";");\n'+					
			'  input = arr[variable_data_test_index];\n'+
			'  userAnswer += (variable_data_test_index>0 ? ";" : "") + text;\n'+
			'  userAnswerHTML += (variable_data_test_index>0 ? ";" : "") + "[blue]" + text + "[/blue]";\n'+            
			'  //document.body.insertAdjacentHTML("beforeend", "<BR>"+(msg?(msg+"："):"")+String(text).replace(/ /g,"&nbsp;"));\n'+				
			'}\n';

		code += ''+		
			'try { window.frameElement.setAttribute("data-user", userAnswerHTML); } catch (e) {}\n'+
			'if (userAnswer.trim()==systemAnswer.trim()) {\n'+		
			'  document.body.insertAdjacentHTML("beforeend", "<BR><BR>"+"'+Blockly.Msg["TEST_CODE_TEST"]+'".replace("%1", systemAnswer.trim()));\n'+					
			'  document.body.insertAdjacentHTML("beforeend", "<BR>"+"'+Blockly.Msg["TEST_CODE_CORRECT"]+'".replace("%1", userAnswerHTML));\n'+            
			'} else {\n'+
			'  document.body.insertAdjacentHTML("beforeend", "<BR><BR>"+"'+Blockly.Msg["TEST_CODE_TEST"]+'".replace("%1", systemAnswer.trim()));\n'+					
			'  document.body.insertAdjacentHTML("beforeend", "<BR>"+"'+Blockly.Msg["TEST_CODE_ERROR"]+'".replace("%1", userAnswerHTML));\n'+            
			'}\n';				
			
		var iframe_code="\<!DOCTYPE html\>\<html\>\<head\>\<meta charset='utf-8'\>\<meta http-equiv='Access-Control-Allow-Headers' content='Origin, X-Requested-With, Content-Type, Accept'\>\<meta http-equiv='Access-Control-Allow-Methods' content='GET,POST,PUT,DELETE,OPTIONS'\>\<meta http-equiv='Access-Control-Allow-Headers' content='Origin, X-Requested-With, Content-Type, Accept'\>\<meta http-equiv='Access-Control-Allow-Methods' content='GET,POST,PUT,DELETE,OPTIONS'\>\<meta http-equiv='Access-Control-Allow-Origin' content='*'\>\<meta http-equiv='Access-Control-Allow-Credentials' content='true'\>\<script src='https://ajax.googleapis.com/ajax/libs/jquery/3.7.1/jquery.min.js'\>\<\/script\>";

		iframe_code += "\<\/head\>\<body\>" + IFRAME_ERROR_TRAP + "\<script\>"+js_beautify("const delay=(seconds)=>{return new Promise((resolve)=>{setTimeout(resolve,seconds*1000);});};const main=async()=>{try{"+code+"}catch(e){console.log(e);try{window.frameElement.setAttribute('data-error',String((e&&e.message)||e));}catch(x){}window.frameElement.title = 'err';return;}window.frameElement.title = ((document.body.innerText.indexOf('🔴')!=-1)?'err':'ok');}main();")+"\<\/script\>\<\/body\>\<\/html\>";

		output_result = "";
		
		try {
			iframeWrite(iframe.id, iframe_code);				
		} catch (e) {
			console.log(e);
		}
	}
	
	function stopCode() {
	  // 原本設定 src = "about:blank"：本機 file:// 開啟時 iframe 會變成不同來源，之後無法寫入執行結果。
	  // 改為直接清空內容（效果相同）。
	  resetOutput();
	}
	
	document.getElementById('button_run').onclick = function () {  
	  if (RunWatch.isActive()) return;   // 執行或驗證中
	  document.getElementById('javascript_content').style.display = "block";
		
        if (scratchStyle) {
            const topBlocks = workspace.getBlocksByType("javascript_start_scratch", false); 
            if (topBlocks.length!=1) {
				iframeWrite("iframe_output", Blockly.Msg["JAVASCRIPT_START_ALERT_SCRATCH"]);
                //alert(Blockly.Msg["JAVASCRIPT_START_ALERT_SCRATCH"]);
                if (topBlocks.length==0) {
                    var xml = '<block type="javascript_start_scratch" x="10" y="10"></block>';
                    //Blockly.Xml.domToBlock(Blockly.utils.xml.textToDom(xml), workspace);				
                }
                return;
            }
        }
      
		// 訊息已合併到執行結果（橙色），不再另外開啟訊息視窗
		toggleConsoleForm(false);
        
		reloadZoom();
        document.getElementById("question_input").style.height = "35%";
        document.getElementById("iframe_output").style.height = "60%";
        
		document.getElementById('iframe_output').innerHTML = "";
		stopCode();
		setTimeout(function(){
			runCode();
		}, 100);	
	}	
	
	function updateMsg() {
		if (typeof msg != "undefined") {
			for (var i=0;i<msg.length;i++) {
				if (msg[i][0]=="document") {
					document.title=msg[i][2];
				}				
				else if (msg[i][1]=="innerHTML") {
					if (document.getElementById(msg[i][0]))
						document.getElementById(msg[i][0]).innerHTML=msg[i][2];
				}
				else if (msg[i][1]=="title") {
					if (document.getElementById(msg[i][0]))
						document.getElementById(msg[i][0]).title=msg[i][2];
				}	
				else if (msg[i][1]=="value") {
					if (document.getElementById(msg[i][0]))
						document.getElementById(msg[i][0]).value=msg[i][2];
				}
				else if (msg[i][1]=="placeholder") {
					if (document.getElementById(msg[i][0]))
						document.getElementById(msg[i][0]).placeholder=msg[i][2];
				}				
			}
		}
	}		
	
	document.getElementById('button_copycode').onclick = function () {
		var iframeElement = document.getElementById('iframe_output');
		const iframeDocument = iframeElement.contentDocument || iframeElement.contentWindow.document;
		navigator.clipboard.writeText(iframeDocument.body.innerText.trim()).then(function() {
			alert(Blockly.Msg.COPY_CLIPBOARD);
		}, function(err) {
			console.error(err);
		});
	}
	
	document.getElementById('button_open_xml').onclick = function () {
		var e = document.getElementById("importBlocks");
		if (e) {
			e.parentElement.removeChild(e);
		}
		
		var input=document.createElement('input');
		input.type="file";
		input.id="importBlocks";
		input.style.display = "none";
		input.accept=".xml";
		input.onchange = function(element) {
			try {	
				var file = this.files[0];
				if (file) {
					var fr = new FileReader();           
					fr.onload = function (event) {
						var blocks = Blockly.utils.xml.textToDom(event.target.result);
						var platformValue = blocks.getAttribute('platform');
						if (platformValue == 'scratch'){
							scratchStyle = true;
							changeToolboxStyle(true);
						} else {
							scratchStyle = false;
							changeToolboxStyle(false);
						}
						
						workspace.clear(true);
						Blockly.Xml.domToWorkspace(blocks, workspace);
						
						workspace.getToolbox().clearSelection();
						workspace.getToolbox().refreshSelection();
						
						workspace.scrollCenter();
					
						reloadZoom();
						javascriptCode();
						resetOutput();
					};
					fr.readAsText(file);
				}
			} catch (e) {
				alert(e);
			}	  
		}

		document.body.appendChild(input);
		setTimeout(function(){
			input.click();
		},500);
	}

	function changeToolboxStyle() {
		if (scratchStyle) {
			Blockly.Msg["PROCEDURES_BEFORE_PARAMS"] = "";
			Blockly.Msg["PROCEDURES_CALL_BEFORE_PARAMS"] = "";
			xmlBlockly = Blockly.Xml.workspaceToDom(this.workspace);
			xmlBlockly = Blockly.Xml.domToText(xmlBlockly);
			this.workspace.dispose();
			this.workspace = null;
			document.getElementById("root").innerHTML = "";
			var workspace = window.loadToolbox('zelos', catSystemScratch, 0.9);
			if (xmlScratch)
				Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xmlScratch), workspace);
		} else {
			Blockly.Msg["PROCEDURES_BEFORE_PARAMS"] = Blockly.Msg["PROCEDURES_BEFORE_PARAMS_BACKUP"];
			Blockly.Msg["PROCEDURES_CALL_BEFORE_PARAMS"] = Blockly.Msg["PROCEDURES_CALL_BEFORE_PARAMS_BACKUP"];		
			xmlScratch = Blockly.Xml.workspaceToDom(this.workspace);
			xmlScratch = Blockly.Xml.domToText(xmlScratch);
			this.workspace.dispose();
			this.workspace = null;
			document.getElementById("root").innerHTML = "";		
			var workspace = window.loadToolbox('geras', catSystem, 0.9);
			if (xmlBlockly)
				Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(xmlBlockly), workspace);
		}
	}

	// 載入參考答案：path 例如 exam/answer/114南投縣國小組/勇者的挑戰_Blockly.xml（已 URL 編碼）
	function showAnswer(path) {
		if (!path) return;
        
        path = decodeURIComponent(path).split(";");
        //path = "exam/answer/" + path[0] + "/" + path[1] + "_" + path[2] + ".xml");
        path = "exam/answer/" + document.getElementById("importQuestion_sheet_name").value + "/" + path[1] + "_" + path[2] + ".xml";

		// 工作區已有積木時先確認，避免覆蓋學生自己的作答
		if (workspace && workspace.getAllBlocks(false).length > 0) {
			var ok = confirm(Blockly.Msg["SHOW_ANSWER_CONFIRM"] || Blockly.Msg["SHOWANSWER_QUEST"]);
			if (!ok) return;
		}

		fetch(path, { cache: "no-cache" })
			.then(function (response) {
				if (!response.ok) throw new Error("HTTP " + response.status);
				return response.text();
			})
			.then(function (xmlText) {
				var blocks = Blockly.utils.xml.textToDom(xmlText);

				// 依 XML 的 platform 屬性切換 Blockly / Scratch 外觀，只在不同時才切換
				var isScratch = (blocks.getAttribute('platform') == 'scratch');
				if (isScratch != scratchStyle) {
					scratchStyle = isScratch;
					changeToolboxStyle();
				}

				workspace.clear(true);
				Blockly.Xml.domToWorkspace(blocks, workspace);

				workspace.getToolbox().clearSelection();
				workspace.getToolbox().refreshSelection();
				workspace.scrollCenter();

				toggleImportQuestionForm(false);
				reloadZoom();
				javascriptCode();
				resetOutput();
			})
			.catch(function (err) {
				console.log(err);
				var name = path;
				try { name = decodeURIComponent(path); } catch (e) {}
				alert((Blockly.Msg["SHOW_ANSWER_ERROR"] || Blockly.Msg["SHOWANSWER_ERROR"]) + "\n" + name);
			});
	}
	window.showAnswer = showAnswer;
	
    const langToggle = document.getElementById("lang-toggle");
    const langPanel  = document.getElementById("lang-panel");

    // 點圖示：顯示 / 隱藏
    langToggle.addEventListener("click", function (e) {
        e.stopPropagation();
        langPanel.classList.toggle("show");
    });

    // 點選語言：跳轉
    langPanel.querySelectorAll(".lang-option").forEach(function (opt) {
        opt.addEventListener("click", function () {
            location.href = "?lang=" + this.dataset.lang;
        });
    });

    // 點其他地方：收起
    document.addEventListener("click", function (e) {
        if (!langPanel.contains(e.target)) {
            langPanel.classList.remove("show");
        }
    });

    // 標示目前語言
    const currentLang = new URLSearchParams(location.search).get("lang");
    if (currentLang) {
        const cur = langPanel.querySelector('[data-lang="' + currentLang + '"]');
        if (cur) cur.classList.add("active");
    }  
	
	function appendChatMessage(role, text) {
		const container = document.getElementById('aiAssistantsMessages');
		if (!container) return;

		const bubble = document.createElement('div');
		bubble.className = 'chat-bubble ' + role;

		const label = document.createElement('span');
		label.className = 'role-label';
		label.textContent = role === 'user' ? Blockly.Msg["GEMINI_ROLE_YOU"] : Blockly.Msg["GEMINI_ASK"];
		bubble.appendChild(label);

		const content = document.createElement('div');
		content.className = 'markdown-body';

		const rawHtml = marked.parse(text || '');
		content.innerHTML = DOMPurify.sanitize(rawHtml);

		bubble.appendChild(content);
		container.appendChild(bubble);

		//container.scrollTop = container.scrollHeight;
	}

	async function initialAiAssistant() {
		gemini_chat_initial(apiKey, apiModel, 10000, 0, Blockly.Msg["GEMINI_ROLE"]);
        const container = document.getElementById('aiAssistantsMessages');
        container.innerHTML = "";
	}
		
	async function sendAiAssistantMessage() {
		const input = document.getElementById('aiAssistant_message');
		const text = (input.value || '').trim();
		if (!text) {
            return;
        }
        
		const key = document.getElementById('aiAssistant_key');
		const aikey = (key.value || '').trim();
		if (!aikey) {          
            return;
        }
        
        apiModel = document.getElementById('aiAssistant_model').value;

        if (apiKey == "") {
            apiKey = aikey;
            
            initialAiAssistant(); 
        }
		else if (apiKey != aikey) {
            var res = confirm(Blockly.Msg["GEMINI_KEY_MESSAGE"]);
            if (res) {
                apiKey = aikey;
                initialAiAssistant();
            }
            else
                return;
        }

        gemini_chat_model(apiModel);

		appendChatMessage('user', text);
		input.value = '';

		appendChatMessage('ai', Blockly.Msg["GEMINI_THINKING"]);
		const container = document.getElementById('aiAssistantsMessages');
		const thinkingBubble = container.lastElementChild;

		try {
			const replyText = await callGeminiForAssistant(text);
			thinkingBubble.remove();
			appendChatMessage('ai', replyText);
		} catch (err) {
			thinkingBubble.remove();
			appendChatMessage('ai', Blockly.Msg["GEMINI_CHAT_ERROR"]);
			console.error('AI Assistant error:', err);
		}
	}

	async function callGeminiForAssistant(userText) {
        
        const container = document.getElementById('aiAssistantsMessages');
        if (container)
            container.scrollTop = container.scrollHeight;        
		
		var code = Blockly.Msg["NOCODE"];
		if (workspace.getAllBlocks().length > 0)
			code = Blockly.JavaScript.workspaceToCode(workspace);

		var promptTemplate = Blockly.Msg["GEMINI_PROMPT"];

		var var1 = document.getElementById("question_input").value;
		var var2 = code;
		var var3 = userText;

		var prompt = promptTemplate
			.replace("%1", var1)
			.replace("%2", var2)
			.replace("%3", var3)
            .replace("%4", (scratchStyle?'scratch':'blockly'));          

		var replyText = await gemini_chat_run(prompt);
        
        return replyText;
	}
    
    const sendBtn = document.getElementById('aiAssistantsChatButton');
    if (sendBtn) sendBtn.addEventListener('click', sendAiAssistantMessage);
    
    const resetBtn = document.getElementById('aiResetButton');
    if (resetBtn) resetBtn.addEventListener('click', initialAiAssistant);   

    const cancelBtn = document.getElementById('aiCancelButton');
    if (cancelBtn) {
        cancelBtn.addEventListener('click', function () {
            document.getElementById('aiAssistant').style.display = 'none';
        });
    }

    const msgInput = document.getElementById('aiAssistant_message');
    if (msgInput) {
        msgInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendAiAssistantMessage();
            }
        });
    }
    
    function makeDraggable(dragHandle, targetEl) {
        let isDragging = false;
        let offsetX = 0;
        let offsetY = 0;

        dragHandle.addEventListener('pointerdown', function (e) {
            isDragging = true;

            const rect = targetEl.getBoundingClientRect();
            targetEl.style.position = 'fixed';
            targetEl.style.left = rect.left + 'px';
            targetEl.style.top = rect.top + 'px';
            targetEl.style.margin = '0';

            targetEl.parentElement.style.justifyContent = 'flex-start';
            targetEl.parentElement.style.alignItems = 'flex-start';

            offsetX = e.clientX - rect.left;
            offsetY = e.clientY - rect.top;

            dragHandle.setPointerCapture(e.pointerId);
        });

        dragHandle.addEventListener('pointermove', function (e) {
            if (!isDragging) return;

            let newLeft = e.clientX - offsetX;
            let newTop = e.clientY - offsetY;

            const margin = 40;
            const maxLeft = window.innerWidth - margin;
            const maxTop = window.innerHeight - margin;
            newLeft = Math.min(Math.max(newLeft, -(targetEl.offsetWidth - margin)), maxLeft);
            newTop = Math.min(Math.max(newTop, 0), maxTop);

            targetEl.style.left = newLeft + 'px';
            targetEl.style.top = newTop + 'px';
        });

        dragHandle.addEventListener('pointerup', function (e) {
            isDragging = false;
            dragHandle.releasePointerCapture(e.pointerId);
        });
    }

    const aiAssistantHeader = document.getElementById('aiAssistant_header');
    const aiAssistantContent = document.getElementById('aiAssistant_content');
    if (aiAssistantHeader && aiAssistantContent) {
        makeDraggable(aiAssistantHeader, aiAssistantContent);
    }  

    var sheetId = document.getElementById("importQuestion_sheet_id");
    var sheetName = document.getElementById("importQuestion_sheet_name");
    var sheetList  = document.getElementById("importQuestion_sheet_list");

    function render(filter) {
        sheetList.innerHTML = "";
        sheetNames
            .filter(function (n) { return !filter || n.indexOf(filter) !== -1; })
            .forEach(function (n) {
                var item = document.createElement("div");
                item.textContent = n;
                item.addEventListener("mousedown", function (e) {
                    e.preventDefault();
                    sheetName.value = n;
                    sheetList.classList.remove("show");
                    document.getElementById('importQuestionsButton').click();
                });
                sheetList.appendChild(item);
            });
    }

    function open() {
        if (sheetId.value.trim() != Blockly.Msg["IMPORTQUESTION_SHEET_ID"]) {
            sheetName.placeholder = "";
            return;
        }
        sheetName.placeholder = Blockly.Msg["IMPORTQUESTION_EXAM_LIST"];
        
        render("");
        sheetList.classList.add("show");
        sheetList.scrollTop = 0;
    }

    sheetName.addEventListener("click", open);
    sheetName.addEventListener("focus", open);
    sheetName.addEventListener("input", function () {
        if (sheetId.value.trim() != Blockly.Msg["IMPORTQUESTION_SHEET_ID"]) return;
        render(sheetName.value.trim());
        sheetList.classList.add("show");
    });
    sheetName.addEventListener("keydown", function (e) {
        if (e.key === "Escape") sheetList.classList.remove("show");
    });
    document.addEventListener("click", function (e) {
        if (!e.target.closest(".sheet-picker")) sheetList.classList.remove("show");
    });   
  
    const questionInput = document.getElementById('question_input');
    if (!questionInput) return;

    const DEFAULT_SIZE = 14, MIN_SIZE = 8, MAX_SIZE = 48, STEP = 2;
    let fontSize = DEFAULT_SIZE;

    // 讀取上次的設定（瀏覽器不允許時就用預設值）
    try {
        const saved = parseInt(localStorage.getItem('question_input_fontsize'), 10);
        if (saved >= MIN_SIZE && saved <= MAX_SIZE) fontSize = saved;
    } catch (e) {}

    function applyFontSize() {
        questionInput.style.fontSize = fontSize + 'px';
        try { localStorage.setItem('question_input_fontsize', fontSize); } catch (e) {}
    }
    applyFontSize();

    questionInput.addEventListener('keydown', function (e) {
        if (!(e.ctrlKey || e.metaKey)) return;   // metaKey 讓 Mac 的 Cmd 也能用

        if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
            fontSize = Math.min(MAX_SIZE, fontSize + STEP);
        } else if (e.key === '-' || e.code === 'NumpadSubtract') {
            fontSize = Math.max(MIN_SIZE, fontSize - STEP);
        } else if (e.key === '0' || e.code === 'Numpad0') {
            fontSize = DEFAULT_SIZE;
        } else {
            return;
        }
        e.preventDefault();   // 阻止瀏覽器整頁縮放
        applyFontSize();
    });

    // Ctrl + 滑鼠滾輪也能縮放
    questionInput.addEventListener('wheel', function (e) {
        if (!(e.ctrlKey || e.metaKey)) return;
        e.preventDefault();
        fontSize = e.deltaY < 0 ? Math.min(MAX_SIZE, fontSize + STEP)
                                : Math.max(MIN_SIZE, fontSize - STEP);
        applyFontSize();
    }, { passive: false }); 

    window.addEventListener('scroll', function () {
        if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
    });    
});	

var tabs = ['code_content','xml_content','category_content'];
function displayTab(id) {
	var div = document.getElementById('javascript_content');
	for (var i in tabs) {
		const tab = document.getElementById(tabs[i]);
		tab.style.display = (tabs[i]==id)?"block":"none";
		if (id=='code_content') {
			div.style.display = "none";
			javascriptCode();
		}
		else if (id=='xml_content') {
			div.style.display = "none";
			xmlCode();
		}
		else
			div.style.display = "block";	
	}
}

function javascriptCode() {
	var code = Blockly.JavaScript.workspaceToCode(workspace);
	code = js_beautify("const delay=(seconds)=>{return new Promise((resolve)=>{setTimeout(resolve,seconds*1000);});};const main=async()=>{"+code+"}main();");
	document.getElementById('code_content').innerHTML = code.replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\n/g,"<br>").replace(/ /g,"&nbsp;");
}

function xmlCode() {
	var xml = Blockly.Xml.workspaceToDom(workspace, true);
	var code = Blockly.Xml.domToPrettyText(xml);
	document.getElementById('xml_content').innerHTML = code.replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\n/g,"<br>").replace(/ /g,"&nbsp;");
}

var contents = ['javascript_content'];
function textareaFocus(id) {
	for (var i in contents) {
		const content = document.getElementById(contents[i]);
		content.style.zIndex = (contents[i]==id)?"99":"98";
	}
}

function contentZoom(content) {
	if (!content) content = "javascript";
	const div_title = document.getElementById(content+"_title");
	const div_content = document.getElementById(content+"_content");
	const div_code = document.getElementById(content+"_code");
	if (div_content.style.height!= "40px") {
		div_content.w = div_content.style.width;
		div_content.h = div_content.style.height;
		div_content.l = div_content.style.left;
		div_content.t = div_content.style.top;
		
		div_content.style.width = "calc(20vw)";
		div_content.style.height = "40px";
		div_code.style.display = "none";

		if (content=="javascript") {
			div_content.style.left = "calc(98% - 20vw)";
			div_content.style.top = "64px";
		}
	}
	else {
		div_content.style.width = div_content.w;
		div_content.style.height = div_content.h;
		div_code.style.display = "block";
		
		if (content=="javascript") {
			div_content.style.left = div_content.l;	
			div_content.style.top = div_content.t;
		}			
	}
}

function reloadZoom(content) {
	if (!content) content = "javascript";

	const codeDiv = document.getElementById(content+"_code");
	codeDiv.style.display = "block";

    const contentDiv = document.getElementById(content + "_content");
	contentDiv.style.width = '450px';
	contentDiv.style.height = 'calc(100vh - 100px)';
	contentDiv.style.left = 'calc(100vw - 478px)';
	contentDiv.style.top = '64px';
	contentDiv.style.padding = '0em';
	contentDiv.style.fontSize = '14px';
	contentDiv.style.position = 'absolute';

	const questionInput = document.getElementById("question_input");

	questionInput.style.flex = '1';
	questionInput.style.height = '60%';
	questionInput.style.width = '100%';
    questionInput.scrollTop = 0;
    questionInput.style.fontSize = '14px';  
    
    document.getElementById("iframe_output").style.display = "flex";
    document.getElementById("iframe_output").style.height = "35%";
    document.getElementById("question_splitter").style.display = ""; 

}

function loadExam() {
	document.getElementById("question_input").style.height = '60%';
	document.getElementById("question_input").scrollTop = 0;
	document.getElementById("iframe_output").style.display = "block";
	document.getElementById("iframe_output").style.height = "35%";
}

function linebot_push_message(bot_token, bot_userid, bot_message) {
	bot_message = (bot_message+"").replace(/\'/g,"%27").replace(/\"/g,"%22").replace(/(\r\n|\r|\n)/g, '<br>');	
    var bot_msg = '{"type":"text","text":"'+bot_message+'"}';
    bot_msg = JSON.parse(bot_msg);
    bot_msg["token"]=CryptoJS.AES.decrypt(bot_token, 'test').toString(CryptoJS.enc.Utf8);
    bot_msg["userid"]=CryptoJS.AES.decrypt(bot_userid, 'test').toString(CryptoJS.enc.Utf8);
    
    bot_msg["start"]="1325437200";
    bot_msg["end"]="1325439000";
    bot_msg["prefix"]="alert";
    
    var input_url="https://script.google.com/macros/s/AKfycbx7fPo4QFwPUB__LzFqx1-fkNbPTuxv2_cVce_p6M9McZLiprS2LS1mG4dgkl9CGBQJ/exec";
    var res = $.ajax({
        "type": "POST",
        "dataType": "jsonp",
        "url": input_url,
        "data":bot_msg,
        success: function(jsonp)
        {
          return jsonp;
        },
        error: function(jqXHR, textStatus, errorThrown)
        {
          return errorThrown;
        }
    });
    
    return res.readyState;
}

if (typeof require !== "undefined") {
	var http = require('http');
	var fs = require('fs');
	var path = require('path');

	http.createServer(function (request, response) {

		var filePath = './package.nw' + request.url.split("?")[0];
		if (filePath == './package.nw/') {
			filePath = './package.nw/index.html'
		}

		var extname = String(path.extname(filePath)).toLowerCase();
		var mimeTypes = {
			'.html': 'text/html',
			'.js': 'text/javascript',
			'.css': 'text/css',
			'.json': 'application/json',
			'.png': 'image/png',
			'.jpg': 'image/jpg',
			'.gif': 'image/gif',
			'.svg': 'image/svg+xml',
			'.wav': 'audio/wav',
			'.mp4': 'video/mp4',
			'.woff': 'application/font-woff',
			'.ttf': 'application/font-ttf',
			'.eot': 'application/vnd.ms-fontobject',
			'.otf': 'application/font-otf',
			'.wasm': 'application/wasm'
		};

		var contentType = mimeTypes[extname] || 'application/octet-stream';

		fs.readFile(filePath, function(error, content) {
			if (error) {
				if(error.code == 'ENOENT') {
					fs.readFile('./404.html', function(error, content) {
						response.writeHead(404, { 'Content-Type': 'text/html' });
						response.end(content, 'utf-8');
					});
				}
				else {
					response.writeHead(500);
					response.end('Sorry, check with the site admin for error: '+error.code+' ..\n');
				}
			}
			else {
				response.writeHead(200, { 'Content-Type': contentType });
				response.end(content, 'utf-8');
			}
		});

	}).listen(3000);

	// Server: http://127.0.0.1:3000
}
