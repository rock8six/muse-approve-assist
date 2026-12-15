/*
 * Muse Approve Assist - 判定ロジック（純粋関数モジュール）
 *
 * ブラウザ（content script / service worker）では window.MAALogic として、
 * Node.js では module.exports として読み込めるようにしてある。
 * このファイルは DOM や chrome API に一切触らない。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.MAALogic = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /*
   * ハードブロック語。これらを含むカードは、許可リストに一致しても
   * 絶対に自動承認しない（デフォルト拒否をさらに強める側の判定）。
   */
  var HARD_BLOCK_JA = [
    '購入', '決済', '支払', 'チェックアウト',
    '送信', '投稿', '削除',
    'パスワード', '認証情報', 'クレジットカード', '課金'
  ];
  var HARD_BLOCK_EN = [
    /\bpurchase\b/i,
    /\bcheckout\b/i,
    /\bcheck\s*out\b/i,
    /\bpayment\b/i,
    /\bpay\b/i,
    /\bbuy\b/i,
    /\bsend\b/i,
    /\bpost\b/i,
    /\bdelete\b/i,
    /\bremove\b/i,
    /\bpassword\b/i,
    /\bcredential/i
  ];

  function isHardBlocked(text) {
    if (!text) return false;
    for (var i = 0; i < HARD_BLOCK_JA.length; i++) {
      if (text.indexOf(HARD_BLOCK_JA[i]) !== -1) return true;
    }
    for (var j = 0; j < HARD_BLOCK_EN.length; j++) {
      if (HARD_BLOCK_EN[j].test(text)) return true;
    }
    return false;
  }

  /* カードのテキストから対象ホスト名を取り出す。取れなければ null。 */
  function extractHost(text) {
    if (!text) return null;
    var urlMatch = text.match(/https?:\/\/([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    if (urlMatch) return urlMatch[1].toLowerCase();
    var bareMatch = text.match(/\b((?:[a-zA-Z0-9-]+\.)+(?:com|net|org|jp|io|ai|dev|co\.jp|ne\.jp))\b/);
    if (bareMatch) return bareMatch[1].toLowerCase();
    return null;
  }

  function extractCardInfo(text) {
    var normalized = (text || '').replace(/\s+/g, ' ').trim();
    return { host: extractHost(normalized), text: normalized };
  }

  /*
   * 許可リストの1エントリ {host, keyword} とカード情報の照合。
   * - host が空でないエントリ: カードのホストが完全一致、またはそのサブドメインであること
   * - keyword が空でないエントリ: カードのテキストにキーワードを含むこと
   * - 両方空のエントリは無効（何にも一致しない）
   */
  function entryMatches(entry, info) {
    if (!entry) return false;
    var host = (entry.host || '').trim().toLowerCase();
    var keyword = (entry.keyword || '').trim();
    if (!host && !keyword) return false;
    if (host) {
      if (!info.host) return false;
      if (info.host !== host && !info.host.endsWith('.' + host)) return false;
    }
    if (keyword) {
      if (!info.text || info.text.indexOf(keyword) === -1) return false;
    }
    return true;
  }

  function matchAllowlist(info, allowlist) {
    if (!info || !Array.isArray(allowlist)) return null;
    for (var i = 0; i < allowlist.length; i++) {
      if (entryMatches(allowlist[i], info)) return allowlist[i];
    }
    return null;
  }

  var ONE_HOUR_MS = 3600 * 1000;

  /*
   * 承認可否の判定。
   * info: {host, text}
   * settings: {enabled, hourlyLimit, allowlist}
   * recentApprovalTimestamps: 直近の自動承認の時刻(ms)の配列
   * now: 現在時刻(ms)
   * 戻り値: {action: 'approve'|'skip', reason: string, matchedEntry?: object}
   * 分類できない場合は必ず skip（デフォルトは何もしない）。
   */
  function decide(info, settings, recentApprovalTimestamps, now) {
    if (!settings || settings.enabled === false) {
      return { action: 'skip', reason: 'disabled' };
    }
    if (!info || !info.text) {
      return { action: 'skip', reason: 'unclassifiable' };
    }
    if (isHardBlocked(info.text)) {
      return { action: 'skip', reason: 'hard_blocked' };
    }
    var matched = matchAllowlist(info, settings.allowlist || []);
    if (!matched) {
      return { action: 'skip', reason: 'not_in_allowlist' };
    }
    var limit = (typeof settings.hourlyLimit === 'number' && settings.hourlyLimit >= 0)
      ? settings.hourlyLimit : 10;
    var recent = (recentApprovalTimestamps || []).filter(function (t) {
      return now - t < ONE_HOUR_MS;
    });
    if (recent.length >= limit) {
      return { action: 'skip', reason: 'hourly_limit' };
    }
    return { action: 'approve', reason: 'allowlist_match', matchedEntry: matched };
  }

  /*
   * ボタンのラベル一覧から「一度だけ許可」に相当するボタンの index を返す。
   * 「常に許可（Always allow）」と拒否系ボタンは絶対に選ばない。
   * 該当がなければ -1。
   */
  var ALWAYS_PATTERNS = [/常に/, /always/i];
  var DENY_PATTERNS = [
    /許可しない/, /承認しない/, /拒否/, /キャンセル/, /ブロック/,
    /\bdeny\b/i, /don'?t allow/i, /\bcancel\b/i, /\bblock\b/i
  ];
  var ALLOW_ONCE_PATTERNS = [
    /一度だけ許可/,
    /^許可する$/,
    /^許可$/,
    /allow once/i,
    /^allow$/i,
    /^許可する（この回のみ）$/
  ];

  function matchesAny(patterns, label) {
    for (var i = 0; i < patterns.length; i++) {
      if (patterns[i].test(label)) return true;
    }
    return false;
  }

  function pickAllowOnceButton(labels) {
    if (!Array.isArray(labels)) return -1;
    for (var i = 0; i < labels.length; i++) {
      var label = (labels[i] || '').trim();
      if (!label) continue;
      if (matchesAny(ALWAYS_PATTERNS, label)) continue; // 「常に許可」は絶対に押さない
      if (matchesAny(DENY_PATTERNS, label)) continue;
      if (matchesAny(ALLOW_ONCE_PATTERNS, label)) return i;
    }
    return -1;
  }

  return {
    HARD_BLOCK_JA: HARD_BLOCK_JA,
    isHardBlocked: isHardBlocked,
    extractHost: extractHost,
    extractCardInfo: extractCardInfo,
    entryMatches: entryMatches,
    matchAllowlist: matchAllowlist,
    decide: decide,
    pickAllowOnceButton: pickAllowOnceButton
  };
});
