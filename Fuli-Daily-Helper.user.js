// ==UserScript==
// @name         巴哈福利社每日助手
// @namespace    fuli-daily-helper-local
// @version      0.4.0
// @description  辨識成功頁並在手動免費兌換後返回商品，從站方紀錄同步計數，不代播廣告、不代領獎勵。
// @match        https://fuli.gamer.com.tw/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  const STORE = 'fuli-daily-helper:v1';
  const dateKey = () => new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const normalize = text => (text || '').replace(/\s+/g, ' ').trim();
  // Product notices differ; unknown or ambiguous values must remain unknown.
  const parseLimit = text => {
    const values = [...normalize(text).normalize('NFKC').matchAll(
      /每帳號\s*(?:1|一)\s*天\s*上限\s*最多\s*可觀看\s*(\d+)\s*次廣告/g
    )].map(match => Number(match[1])).filter(n => Number.isSafeInteger(n) && n > 0);
    const unique = [...new Set(values)];
    return unique.length === 1 ? unique[0] : null;
  };
  const detectStage = text => {
    const page = normalize(text);
    if (/請確認本次兌換資訊/.test(page) && /本次消耗/.test(page) && /確認兌換/.test(page))
      return '兌換確認頁：請核對本次消耗為廣告抽獎券、確認收件資料及注意事項，再自行送出。尚未完成兌換。';
    if (/目前無廣告可播[，,]?請稍後再試|廣告能量補充中[，,]?請稍後再試/.test(page))
      return '廣告供應提示：如果畫面跳出此通知，請稍後再試。';
    if (/是否觀看廣告\s*[?？]/.test(page))
      return '觀看廣告確認：請自行決定是否播放廣告。';
    return '';
  };
  const visiblePageText = () => document.body?.innerText || '';
  const itemId = href => {
    const url = new URL(href, location.href);
    const id = url.searchParams.get('sn');
    return url.origin === location.origin && url.pathname === '/shop_detail.php'
      && /^\d+$/.test(id || '') ? id : null;
  };

  const PENDING = 'fuli-daily-helper:pending-redemption';
  const RETURN_HINT = 'fuli-daily-helper:return-hint';
  const PENDING_TTL = 10 * 60 * 1000;

  function redemptionId(href, path, param, expected) {
    const url = new URL(href, location.href);
    const id = url.searchParams.get('sn');
    return url.origin === location.origin && url.pathname === path
      && url.searchParams.get(param) === expected && /^\d+$/.test(id || '') ? id : null;
  }
  function successId(href, text) {
    return /兌換抽獎資格成功\s*[！!]/.test(normalize(text))
      ? redemptionId(href, '/message_done.php', 'type', '3') : null;
  }
  function matchedPending(id, pending, now) {
    return !!(id && pending?.id === id && Number.isFinite(pending.at)
      && now >= pending.at && now - pending.at <= PENDING_TTL);
  }

  function getSession(key) {
    try { return JSON.parse(sessionStorage.getItem(key) || 'null'); }
    catch { return null; }
  }
  function putSession(key, value) {
    try { sessionStorage.setItem(key, JSON.stringify(value)); }
    catch { /* Fail closed if storage is disabled. */ }
  }
  function clearSession(key) {
    try { sessionStorage.removeItem(key); } catch { /* No state to use. */ }
  }

  // Observe a real user's own final confirmation; never click or submit it.
  if (redemptionId(location.href, '/buyD.php', 'ad', '1')) {
    document.addEventListener('click', event => {
      if (!event.isTrusted || !(event.target instanceof Element)) return;
      const target = event.target.closest('a,button');
      if (!target || normalize(target.innerText) !== '確認兌換') return;
      const id = redemptionId(location.href, '/buyD.php', 'ad', '1');
      const page = normalize(visiblePageText());
      if (id && document.querySelector('#agree-confirm')?.checked
          && /本次消耗\s*[▪・:：]?\s*廣告抽獎券/.test(page)) {
        putSession(PENDING, { id, at: Date.now() });
      }
    }, true);
  }

  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(STORE) || '{}');
      if (data && data.date === dateKey() && data.done && typeof data.done === 'object')
        return { ...data, counts: data.counts && typeof data.counts === 'object' ? data.counts : {}, verified: data.verified && typeof data.verified === 'object' ? data.verified : null };
    } catch { /* Storage may be unavailable. */ }
    return { date: dateKey(), done: {}, counts: {}, verified: null };
  }

  function save(data) {
    try { localStorage.setItem(STORE, JSON.stringify(data)); return true; }
    catch { return false; }
  }

  // Count only real ad redemptions visible on the official record page.
  // Rebuild a snapshot rather than incrementing, so refreshing cannot double count.
  function countRecordRows(rows, today) {
    const counts = Object.create(null);
    let adRows = 0;
    let invalidRows = 0;
    for (const row of rows) {
      const text = normalize(row.text);
      const time = text.match(/(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}:\d{2}\s+觀看廣告(?:\s|$)/);
      if (!time && !/觀看廣告\s*$/.test(text)) continue;
      adRows++;
      if (!row.id || !time) {
        invalidRows++;
        continue;
      }
      if (time[1] !== today) continue;
      counts[row.id] = (counts[row.id] || 0) + 1;
    }
    return { counts, adRows, invalidRows };
  }

  function syncVisibleRecords() {
    if (location.pathname !== '/record.php') return '';
    const container = document.querySelector('.record-form');
    if (!container) return '未找到站方兌換紀錄，未更新計數。';
    const rows = [...container.querySelectorAll('.rc-row')].map(row => ({
      id: itemId(row.querySelector('a.itemname-p[href]')?.href || location.href),
      text: row.querySelector('.form-text')?.innerText || ''
    }));
    if (!rows.length) return '沒有可辨識的紀錄列，未更新計數。';
    const latest = load();
    const result = countRecordRows(rows, latest.date);
    if (result.invalidRows) return '有紀錄無法辨識，未覆寫上次同步結果。';
    latest.verified = { counts: result.counts, at: new Date().toISOString(), rows: rows.length };
    return save(latest) ? '已同步目前紀錄頁的成功廣告兌換。' : '無法儲存同步結果。';
  }

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;bottom:16px;left:16px;z-index:10000;max-width:calc(100vw - 32px)';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    details{font:14px/1.5 system-ui,sans-serif;color:#e8f5f3;background:#17312e;border:1px solid #4e7d75;border-radius:12px;box-shadow:0 4px 16px #0003;max-width:340px}
    summary{cursor:pointer;padding:10px 14px;font-weight:650;list-style:none}
    summary::before{content:'▸ ';color:#a8e6d4} details[open] summary::before{content:'▾ '}
    section{padding:0 14px 14px;max-height:55vh;overflow:auto}
    p{margin:8px 0;color:#c0d7d1}
    a,button{font:inherit;box-sizing:border-box;border:1px solid #4e7d75;color:#e8f5f3;background:#24443e;padding:7px 10px;border-radius:6px;text-decoration:none;cursor:pointer}
    a:hover,button:hover{background:#365e55}
    a:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid #f3d88a;outline-offset:2px}
    .actions{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
    .item{display:block;margin:6px 0;overflow-wrap:anywhere}
    .done{opacity:.65}
    .note{font-size:12px;color:#b8cfc8}
    .status{color:#b9eac9}
  `;
  root.append(style);
  const panel = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = '福利社每日助手';
  const section = document.createElement('section');
  panel.append(summary, section);
  root.append(panel);
  document.body.append(host);

  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const link = (text, href, cls) => {
    const node = el('a', text, cls);
    node.href = href;
    return node;
  };
  const button = (text, handler) => {
    const node = el('button', text);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  };

  let message = syncVisibleRecords();
  let returnTimer = null;
  let handledSuccess = false;
  let successProduct = null;
  const initialHint = getSession(RETURN_HINT);
  if (initialHint && matchedPending(itemId(location.href), initialHint, Date.now())) {
    message = '已返回原商品頁；剛才顯示兌換成功。請同步站方兌換紀錄核對次數。';
    clearSession(RETURN_HINT);
    panel.open = true;
  }
  let stageNode, limitNode;
  let updateTimer = null;

  function updateIndicators() {
    if (!panel.open || !stageNode?.isConnected) return;
    const page = visiblePageText();
    // The product description includes a general no-ad warning, so report
    // that warning only if it is visible in a distinct dialog, not in the body.
    const dialogText = [...document.querySelectorAll('[role="dialog"], [id^="dialogify_"]')]
      .filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
      .map(node => node.innerText || '').join(' ');
    const form = /請確認本次兌換資訊/.test(page) && /本次消耗/.test(page) && /確認兌換/.test(page);
    const doneId = successId(location.href, page);
    const stage = doneId ? '站方顯示兌換抽獎資格成功；實際次數仍以兌換紀錄為準。' : detectStage(form ? page : dialogText);
    if (stageNode.textContent !== stage) stageNode.textContent = stage;
    stageNode.hidden = !stage;
    if (limitNode?.isConnected) {
      const id = itemId(location.href);
      const limit = parseLimit(page);
      const data = load();
      const count = data.counts[id] || 0;
      const actual = data.verified ? (data.verified.counts?.[id] || 0) : null;
      const text = `商品廣告上限：${limit === null ? '未辨識' : limit + ' 次'}｜站方紀錄：${actual === null ? '未同步' : actual + ' 次'}｜手動記錄：${count} 次`;
      if (limitNode.textContent !== text) limitNode.textContent = text;
    }
  }

  function render() {
    const data = load();
    section.replaceChildren();
    stageNode = el('p', '', 'status');
    stageNode.hidden = true;
    limitNode = null;
    section.append(stageNode);
    section.append(el('p', `台灣日期：${data.date}｜手動標記 ${Object.keys(data.done).length} 項`, 'status'));
    const nav = el('div', '', 'actions');
    nav.append(
      link('商品列表', '/shop.php'),
      link('兌換紀錄／同步', '/record.php'),
      link('福利社首頁', '/')
    );
    section.append(nav);

    const currentId = itemId(location.href);
    const doneId = successId(location.href, visiblePageText());
    if (doneId) {
      section.append(el('p', '兌換成功頁已辨識。重新整理此頁不會新增任何計數。', 'status'));
      const successActions = el('div', '', 'actions');
      successActions.append(link('返回原商品', '/shop_detail.php?sn=' + doneId));
      if (returnTimer !== null) {
        successActions.append(button('取消自動返回', () => {
          clearTimeout(returnTimer);
          returnTimer = null;
          message = '已取消自動返回。';
          render();
        }));
      }
      section.append(successActions);
    } else if (location.pathname === '/record.php') {
      section.append(el('p', '此頁僅讀取站方已成功兌換的可見紀錄；重新開啟或同步不會重複加總。'));
      section.append(button('重新同步目前紀錄', () => { message = syncVisibleRecords(); render(); }));
      if (data.verified) section.append(el('p', `今日已同步 ${Object.values(data.verified.counts || {}).reduce((a,b)=>a+b,0)} 筆廣告兌換。`, 'status'));
    } else if (currentId) {
      const title = normalize(document.querySelector('h1')?.textContent || document.title);
      section.append(el('p', title));
      limitNode = el('p', '', 'status');
      section.append(limitNode);
      const controls = el('div', '', 'actions');
      controls.append(
        button('已確認兌換成功 +1', () => {
          const latest = load();
          const limit = parseLimit(visiblePageText());
          const count = Number(latest.counts[currentId]) || 0;
          if (limit !== null && count >= limit) {
            message = '本機紀錄已達商品公告上限；請以站方實際結果為準。';
          } else if (confirm('確定已在站方確認本次兌換成功？此按鈕只增加本機紀錄。')) {
            latest.counts[currentId] = count + 1;
            message = save(latest) ? '本機紀錄已更新。' : '無法儲存本機紀錄。';
          }
          render();
        }),
        button('修正 -1', () => {
          const latest = load();
          latest.counts[currentId] = Math.max(0, (Number(latest.counts[currentId]) || 0) - 1);
          message = save(latest) ? '本機紀錄已更新。' : '無法儲存本機紀錄。';
          render();
        })
      );
      section.append(controls);
      const marked = Object.hasOwn(data.done, currentId);
      section.append(el('p', marked ? '今日已標記' : '今日尚未標記', 'status'));
      section.append(el('p', '請在原網頁手動選擇免費兌換、觀看廣告並確認結果。腳本不會操作廣告、驗證或付費按鈕。'));
      section.append(button(marked ? '取消今日標記' : '標記今日已處理', () => {
        const latest = load();
        if (Object.hasOwn(latest.done, currentId)) delete latest.done[currentId];
        else latest.done[currentId] = title;
        message = save(latest) ? '本機紀錄已更新。' : '無法儲存本機紀錄。';
        render();
      }));
    } else {
      const seen = new Set();
      const entries = [];
      for (const a of document.querySelectorAll('a[href]')) {
        if (!a.getClientRects().length) continue;
        const id = itemId(a.href);
        const text = normalize(a.innerText || a.getAttribute('aria-label') || '');
        if (!id || !/參加抽獎|抽抽樂/.test(text) || seen.has(id)) continue;
        seen.add(id);
        const marked = Object.hasOwn(data.done, id);
        const actual = data.verified ? (data.verified.counts?.[id] || 0) : null;
        entries.push({ id, text, href: a.href, marked, actual });
      }
      entries.sort((a, b) => Number(a.marked) - Number(b.marked));
      section.append(el('p', '目前頁面的抽抽樂商品（不代表必定有免費廣告）'));
      if (!entries.length) section.append(el('p', '此頁沒有找到抽抽樂商品；可前往商品列表。'));
      for (const item of entries) {
        const label = item.text.split(/人氣|商品數量|活動時間|抽抽樂|參加抽獎/)[0].trim() || item.text;
        section.append(link((item.marked ? '✓ ' : '') + label + (item.actual === null ? '' : `｜已記錄 ${item.actual} 次`), item.href, 'item' + (item.marked ? ' done' : '')));
      }
    }

    section.append(el('p', '本機紀錄以台灣日期午夜換日；站方紀錄是上次同步時目前可見頁面的成功兌換數，不代表剩餘觀看次數或站方重置時間。', 'note'));
    if (message) section.append(el('p', message, 'status'));
    updateIndicators();
  }
  const observer = new MutationObserver(() => {
    if (!panel.open || updateTimer !== null) return;
    updateTimer = setTimeout(() => {
      updateTimer = null;
      updateIndicators();
    }, 250);
  });
  panel.addEventListener('toggle', () => {
    if (panel.open) {
      render();
      observer.observe(document.body, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
      });
    } else {
      observer.disconnect();
      clearTimeout(updateTimer);
      updateTimer = null;
    }
  });
  // A directly visited success URL is not proof of a transaction. Only
  // auto-return after a matching trusted manual confirmation in this tab.
  function handleSuccess() {
    if (handledSuccess) return;
    const id = successId(location.href, visiblePageText());
    if (!id) return;
    handledSuccess = true;
    successProduct = id;
    const pending = getSession(PENDING);
    clearSession(PENDING);
    if (matchedPending(id, pending, Date.now())) {
      message = '本次手動免費兌換已顯示成功，5 秒後返回原商品；可取消。';
      returnTimer = setTimeout(() => {
        returnTimer = null;
        if (successId(location.href, visiblePageText()) !== successProduct) return;
        putSession(RETURN_HINT, { id: successProduct, at: Date.now() });
        location.assign('/shop_detail.php?sn=' + successProduct);
      }, 5000);
    } else {
      message = '辨識到成功頁，但無法核對同一分頁的手動確認；不自動返回或計數。';
    }
    panel.open = true;
    render();
  }
  if (location.pathname === '/message_done.php') {
    handleSuccess();
    if (!handledSuccess) {
      const successObserver = new MutationObserver(() => {
        handleSuccess();
        if (handledSuccess) successObserver.disconnect();
      });
      successObserver.observe(document.body, {childList:true, subtree:true, characterData:true});
      setTimeout(() => successObserver.disconnect(), 10000);
    }
  }
  // On a recognized confirmation page, make the manual verification cue visible.
  const initialText = visiblePageText();
  if (location.pathname === '/record.php' || (/請確認本次兌換資訊/.test(initialText) && /確認兌換/.test(initialText))) panel.open = true;
  window.addEventListener('storage', event => { if (event.key === STORE && panel.open) render(); });
})();
