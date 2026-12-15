/*
 * Muse Approve Assist - content script
 *
 * muse.ai のページで承認カード（data-testid="hatch-inline-approval-card"）を監視し、
 * service worker に判定を問い合わせて、許可された場合のみ
 * 「一度だけ許可」ボタンを1回クリックする。
 * この目印の外のボタンには絶対に触らない。「常に許可」は絶対に押さない。
 */
(function () {
  'use strict';

  var CARD_SELECTOR = '[data-testid="hatch-inline-approval-card"]';
  var SIGNATURE_COOLDOWN_MS = 60 * 1000;

  var processedCards = new WeakSet();
  var recentSignatures = new Map(); // signature -> timestamp

  function signatureOf(info) {
    return (info.host || '') + '|' + info.text.slice(0, 200);
  }

  function sendMessage(message) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(message, function (response) {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(response || null);
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  function log(entry) {
    sendMessage({ type: 'LOG', entry: entry });
  }

  function handleCard(card) {
    var text = (card.innerText || '').trim();
    if (!text) return;
    var info = MAALogic.extractCardInfo(text);

    var now = Date.now();
    var sig = signatureOf(info);
    var last = recentSignatures.get(sig);
    if (last && now - last < SIGNATURE_COOLDOWN_MS) return;
    recentSignatures.set(sig, now);

    var buttons = Array.prototype.slice.call(card.querySelectorAll('button'));
    if (buttons.length === 0) return;
    var labels = buttons.map(function (b) {
      return (b.innerText || b.textContent || '').trim();
    });
    var buttonIndex = MAALogic.pickAllowOnceButton(labels);

    sendMessage({ type: 'CHECK', info: info }).then(function (verdict) {
      if (!verdict) return;
      var base = {
        host: info.host,
        summary: info.text.slice(0, 120),
        reason: verdict.reason
      };
      if (verdict.action !== 'approve') {
        log(Object.assign({}, base, { result: 'skipped' }));
        return;
      }
      if (buttonIndex < 0) {
        log(Object.assign({}, base, { result: 'no_allow_once_button' }));
        return;
      }
      // カードがまだ画面に残っている場合だけクリックする
      if (!document.contains(card)) {
        log(Object.assign({}, base, { result: 'card_gone' }));
        return;
      }
      buttons[buttonIndex].click();
      log(Object.assign({}, base, { result: 'approved' }));
    });
  }

  function scan() {
    var cards = document.querySelectorAll(CARD_SELECTOR);
    Array.prototype.forEach.call(cards, function (card) {
      if (processedCards.has(card)) return;
      processedCards.add(card);
      handleCard(card);
    });
  }

  var scheduled = false;
  function scheduleScan() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      scan();
    }, 300);
  }

  var observer = new MutationObserver(scheduleScan);
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      observer.observe(document.body, { childList: true, subtree: true });
      scan();
    });
  }
  scan();
})();
