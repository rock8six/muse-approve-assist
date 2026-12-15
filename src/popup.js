/* Muse Approve Assist - popup */
(function () {
  'use strict';

  var SETTINGS_KEY = 'maa_settings';

  function getStorage(keys) {
    return new Promise(function (resolve) {
      chrome.storage.local.get(keys, function (items) {
        resolve(items || {});
      });
    });
  }

  function setStorage(items) {
    return new Promise(function (resolve) {
      chrome.storage.local.set(items, function () {
        resolve();
      });
    });
  }

  function sendMessage(message) {
    return new Promise(function (resolve) {
      chrome.runtime.sendMessage(message, function (response) {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response || null);
      });
    });
  }

  function formatTime(ts) {
    var d = new Date(ts);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  var RESULT_LABEL = {
    approved: '自動承認',
    skipped: '見送り',
    no_allow_once_button: 'ボタンなし',
    card_gone: 'カード消滅'
  };
  var REASON_LABEL = {
    allowlist_match: '許可リスト一致',
    hard_blocked: 'ハードブロック',
    not_in_allowlist: 'リスト外',
    hourly_limit: '1時間の上限到達',
    disabled: 'オフ',
    unclassifiable: '分類不可'
  };

  async function render() {
    var state = await sendMessage({ type: 'GET_STATE' });
    var enabledEl = document.getElementById('enabled');
    var statusEl = document.getElementById('status');
    var logEl = document.getElementById('log');

    if (!state) {
      statusEl.textContent = '状態を取得できませんでした。';
      return;
    }

    enabledEl.checked = state.settings.enabled !== false;
    statusEl.textContent =
      '許可リスト: ' + (state.settings.allowlist || []).length + ' 件 / ' +
      '過去1時間の自動承認: ' + state.hourCount + ' / ' +
      (typeof state.settings.hourlyLimit === 'number' ? state.settings.hourlyLimit : 10) + ' 件';

    var recent = state.log.slice(-10).reverse();
    logEl.innerHTML = '';
    if (recent.length === 0) {
      var li = document.createElement('li');
      li.textContent = 'まだ記録はありません。';
      logEl.appendChild(li);
      return;
    }
    recent.forEach(function (entry) {
      var li = document.createElement('li');
      var head = document.createElement('span');
      var resultLabel = RESULT_LABEL[entry.result] || entry.result || '';
      var reasonLabel = REASON_LABEL[entry.reason] || entry.reason || '';
      head.innerHTML =
        '<span class="time"></span> <span class="result-' + entry.result + '"></span> ';
      head.querySelector('.time').textContent = formatTime(entry.ts);
      head.querySelector('span:last-child').textContent = resultLabel + '（' + reasonLabel + '）';
      li.appendChild(head);
      if (entry.summary) {
        var summary = document.createElement('span');
        summary.className = 'summary';
        summary.textContent = (entry.host ? entry.host + ' — ' : '') + entry.summary;
        li.appendChild(summary);
      }
      logEl.appendChild(li);
    });
  }

  document.getElementById('enabled').addEventListener('change', async function (event) {
    var items = await getStorage([SETTINGS_KEY]);
    var settings = Object.assign(
      { enabled: true, hourlyLimit: 10, allowlist: [] },
      items[SETTINGS_KEY] || {}
    );
    settings.enabled = event.target.checked;
    await setStorage({ [SETTINGS_KEY]: settings });
    render();
  });

  document.getElementById('open-options').addEventListener('click', function () {
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open(chrome.runtime.getURL('src/options.html'));
    }
  });

  render();
})();
