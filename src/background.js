/*
 * Muse Approve Assist - service worker
 *
 * 設定とログを chrome.storage.local に保持し、content script からの
 * 判定問い合わせ（CHECK）とログ記録（LOG）に応答する。
 * ネットワーク通信は一切行わない。
 */
importScripts('logic.js');

var SETTINGS_KEY = 'maa_settings';
var LOG_KEY = 'maa_log';
var LOG_CAP = 200;

var DEFAULT_SETTINGS = {
  enabled: true,
  hourlyLimit: 10,
  allowlist: [] // 初期値は空。インストール直後は一切自動承認しない
};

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

async function getSettings() {
  var items = await getStorage([SETTINGS_KEY]);
  var stored = items[SETTINGS_KEY] || {};
  return Object.assign({}, DEFAULT_SETTINGS, stored);
}

async function getLog() {
  var items = await getStorage([LOG_KEY]);
  return Array.isArray(items[LOG_KEY]) ? items[LOG_KEY] : [];
}

async function appendLog(entry) {
  var log = await getLog();
  log.push(Object.assign({ ts: Date.now() }, entry));
  if (log.length > LOG_CAP) {
    log = log.slice(log.length - LOG_CAP);
  }
  await setStorage({ [LOG_KEY]: log });
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message || !message.type) return;

  if (message.type === 'CHECK') {
    (async function () {
      var settings = await getSettings();
      var log = await getLog();
      var recent = log
        .filter(function (e) { return e.result === 'approved'; })
        .map(function (e) { return e.ts; });
      var verdict = MAALogic.decide(message.info, settings, recent, Date.now());
      sendResponse(verdict);
    })();
    return true; // 非同期応答
  }

  if (message.type === 'LOG') {
    appendLog(message.entry || {}).then(function () {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.type === 'GET_STATE') {
    (async function () {
      var settings = await getSettings();
      var log = await getLog();
      var hourAgo = Date.now() - 3600 * 1000;
      var hourCount = log.filter(function (e) {
        return e.result === 'approved' && e.ts > hourAgo;
      }).length;
      sendResponse({ settings: settings, log: log, hourCount: hourCount });
    })();
    return true;
  }
});
