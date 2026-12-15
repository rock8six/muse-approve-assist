/* Muse Approve Assist - options page */
(function () {
  'use strict';

  var SETTINGS_KEY = 'maa_settings';
  var LOG_KEY = 'maa_log';
  var DEFAULT_SETTINGS = { enabled: true, hourlyLimit: 10, allowlist: [] };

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

  async function loadSettings() {
    var items = await getStorage([SETTINGS_KEY]);
    return Object.assign({}, DEFAULT_SETTINGS, items[SETTINGS_KEY] || {});
  }

  async function saveSettings(settings) {
    await setStorage({ [SETTINGS_KEY]: settings });
  }

  function formatTime(ts) {
    var d = new Date(ts);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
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
    var settings = await loadSettings();
    var items = await getStorage([LOG_KEY]);
    var log = Array.isArray(items[LOG_KEY]) ? items[LOG_KEY] : [];

    // 状態
    var hourAgo = Date.now() - 3600 * 1000;
    var hourCount = log.filter(function (e) {
      return e.result === 'approved' && e.ts > hourAgo;
    }).length;
    document.getElementById('status').textContent =
      '自動承認: ' + (settings.enabled === false ? 'オフ' : 'オン') +
      ' / 許可リスト: ' + settings.allowlist.length + ' 件' +
      ' / 過去1時間の自動承認: ' + hourCount + ' / ' + settings.hourlyLimit + ' 件' +
      ' / ログ: ' + log.length + ' 件';

    document.getElementById('enabled').checked = settings.enabled !== false;
    document.getElementById('hourly-limit').value = settings.hourlyLimit;

    // 許可リスト
    var tbody = document.getElementById('allowlist-body');
    tbody.innerHTML = '';
    if (settings.allowlist.length === 0) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 3;
      td.className = 'empty';
      td.textContent = '（空です。この状態では何も自動承認されません）';
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
    settings.allowlist.forEach(function (entry, index) {
      var tr = document.createElement('tr');
      var tdHost = document.createElement('td');
      tdHost.textContent = entry.host || '（指定なし）';
      var tdKeyword = document.createElement('td');
      tdKeyword.textContent = entry.keyword || '（指定なし）';
      var tdAction = document.createElement('td');
      var btn = document.createElement('button');
      btn.textContent = '削除';
      btn.addEventListener('click', async function () {
        var current = await loadSettings();
        current.allowlist.splice(index, 1);
        await saveSettings(current);
        render();
      });
      tdAction.appendChild(btn);
      tr.appendChild(tdHost);
      tr.appendChild(tdKeyword);
      tr.appendChild(tdAction);
      tbody.appendChild(tr);
    });

    // ログ
    var logEl = document.getElementById('log');
    logEl.innerHTML = '';
    if (log.length === 0) {
      var li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'まだ記録はありません。';
      logEl.appendChild(li);
      return;
    }
    log.slice().reverse().forEach(function (entry) {
      var li = document.createElement('li');
      var head = document.createElement('span');
      head.textContent =
        formatTime(entry.ts) + ' — ' +
        (RESULT_LABEL[entry.result] || entry.result || '') +
        '（' + (REASON_LABEL[entry.reason] || entry.reason || '') + '）';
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

  document.getElementById('add-entry').addEventListener('click', async function () {
    var host = document.getElementById('new-host').value.trim().toLowerCase();
    var keyword = document.getElementById('new-keyword').value.trim();
    if (!host && !keyword) {
      alert('ホスト名とキーワードのどちらかは入力してください。');
      return;
    }
    var settings = await loadSettings();
    settings.allowlist.push({ host: host, keyword: keyword });
    await saveSettings(settings);
    document.getElementById('new-host').value = '';
    document.getElementById('new-keyword').value = '';
    render();
  });

  document.getElementById('save-limit').addEventListener('click', async function () {
    var value = parseInt(document.getElementById('hourly-limit').value, 10);
    if (isNaN(value) || value < 0) {
      alert('0以上の数値を入力してください。');
      return;
    }
    var settings = await loadSettings();
    settings.hourlyLimit = value;
    await saveSettings(settings);
    render();
  });

  document.getElementById('enabled').addEventListener('change', async function (event) {
    var settings = await loadSettings();
    settings.enabled = event.target.checked;
    await saveSettings(settings);
    render();
  });

  document.getElementById('clear-log').addEventListener('click', async function () {
    await setStorage({ [LOG_KEY]: [] });
    render();
  });

  render();
})();
