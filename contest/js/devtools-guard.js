/*
  競賽版：阻擋開發者工具（主控台）與檢視原始碼的「嚇阻」措施
  ---------------------------------------------------------------
  注意：網頁本身無法真正禁止瀏覽器開啟開發者工具，以下只能擋住常見的開啟方式、
  並在偵測到開啟時遮住畫面。真正鎖定請在考場電腦設定瀏覽器原則
  （DeveloperToolsAvailability = 2），網頁端只是第二道防線。

  1. 擋快速鍵：F12、Ctrl+Shift+I / J / C / K、Ctrl+U（檢視原始碼）、Ctrl+S（另存網頁）、
     Mac 的 Cmd+Option+I / J / C / U
  2. 擋瀏覽器右鍵選單（「檢查」「檢視網頁原始碼」）；積木區自己的右鍵選單不受影響
  3. 偵測開發者工具停靠在視窗內（視窗內容區突然變窄或變矮）：遮住整個畫面直到關閉，並記錄次數
*/
(function () {
	var CONFIG = {
		blockKeys: true,
		blockContextMenu: true,
		detectDocked: true,
		threshold: 200,          // 視窗外框與內容區差距超過多少 px 視為開啟開發者工具
		logKey: 'devtoolsGuardLog'
	};

	// ---------- 1. 快速鍵 ----------
	function isBlockedKey(e) {
		var k = (e.key || '').toUpperCase();
		var code = e.keyCode;
		if (k === 'F12' || code === 123) return true;
		var ctrl = e.ctrlKey || e.metaKey;
		if (ctrl && e.shiftKey && ['I', 'J', 'C', 'K'].indexOf(k) >= 0) return true;   // Windows / Linux
		if (e.metaKey && e.altKey && ['I', 'J', 'C', 'U'].indexOf(k) >= 0) return true; // Mac
		if (ctrl && !e.shiftKey && (k === 'U' || k === 'S')) return true;              // 檢視原始碼、另存網頁
		return false;
	}
	function onKey(e) {
		if (!CONFIG.blockKeys || !isBlockedKey(e)) return;
		e.preventDefault();
		e.stopPropagation();
		record('key:' + (e.key || e.keyCode));
	}

	// ---------- 2. 右鍵選單 ----------
	// 在冒泡階段的 window 上 preventDefault：Blockly 仍收得到事件並顯示自己的積木選單，
	// 只是瀏覽器原生選單（含「檢查」）不會出現
	function onContextMenu(e) {
		if (CONFIG.blockContextMenu) e.preventDefault();
	}

	// 同來源 iframe（執行結果區）的鍵盤、右鍵事件不會傳到外層，需另外掛上
	function guardDocument(doc) {
		try {
			doc.addEventListener('keydown', onKey, true);
			doc.defaultView.addEventListener('contextmenu', onContextMenu, false);
		} catch (e) {}
	}
	window.__guardDocument = guardDocument;

	// ---------- 3. 偵測停靠式開發者工具 ----------
	var overlay = null;
	function isDockedOpen() {
		var dw = window.outerWidth - window.innerWidth;
		var dh = window.outerHeight - window.innerHeight;
		return dw > CONFIG.threshold || dh > CONFIG.threshold;
	}
	function showOverlay(on) {
		if (on && !overlay) {
			overlay = document.createElement('div');
			overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#1F2A44;color:#fff;' +
				'display:flex;align-items:center;justify-content:center;text-align:center;' +
				'font:bold 22px/1.8 "Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif;';
			overlay.innerHTML = '⚠ 偵測到開發者工具已開啟<br><span style="font-size:16px;font-weight:normal;">' +
				'競賽期間禁止使用開發者工具，請關閉後繼續作答。<br>此事件已記錄。</span>';
			document.body.appendChild(overlay);
			record('devtools-open');
		} else if (!on && overlay) {
			overlay.remove();
			overlay = null;
		}
	}
	function check() {
		if (!CONFIG.detectDocked || !document.body) return;
		// 全螢幕時外框尺寸不可靠，不判斷
		if (document.fullscreenElement) { showOverlay(false); return; }
		showOverlay(isDockedOpen());
	}

	// ---------- 記錄（存在本機 localStorage，監考或評分時可查看） ----------
	function record(type) {
		try {
			var log = JSON.parse(localStorage.getItem(CONFIG.logKey) || '[]');
			log.push({ t: new Date().toLocaleString(), type: type });
			if (log.length > 200) log = log.slice(-200);
			localStorage.setItem(CONFIG.logKey, JSON.stringify(log));
		} catch (e) {}
	}
	window.__devtoolsGuardLog = function () {
		try { return JSON.parse(localStorage.getItem(CONFIG.logKey) || '[]'); } catch (e) { return []; }
	};

	window.addEventListener('keydown', onKey, true);
	window.addEventListener('contextmenu', onContextMenu, false);
	window.addEventListener('resize', check);
	setInterval(check, 1000);
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check);
	else check();
})();
