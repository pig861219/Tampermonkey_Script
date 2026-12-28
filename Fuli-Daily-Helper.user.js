// ==UserScript==
// @name         巴哈福利社每日助手
// @namespace    fuli-daily-helper-local
// @version      0.1.0
// @description  整理福利社抽獎入口及手動處理紀錄，不代播廣告、不代領獎勵。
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
  const itemId = href => {
    const url = new URL(href, location.href);
    const id = url.searchParams.get('sn');
    return url.origin === location.origin && url.pathname === '/shop_detail.php'
      && /^\d+$/.test(id || '') ? id : null;
  };

  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(STORE) || '{}');
      if (data && data.date === dateKey() && data.done && typeof data.done === 'object')
        return data;
    } catch { /* Storage may be unavailable. */ }
    return { date: dateKey(), done: {} };
  }

  function save(data) {
    try { localStorage.setItem(STORE, JSON.stringify(data)); return true; }
    catch { return false; }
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

  let message = '';
  function render() {
    const data = load();
    section.replaceChildren();
    section.append(el('p', `台灣日期：${data.date}｜手動標記 ${Object.keys(data.done).length} 項`, 'status'));
    const nav = el('div', '', 'actions');
    nav.append(
      link('商品列表', '/shop.php'),
      link('兌換紀錄', '/record.php'),
      link('福利社首頁', '/')
    );
    section.append(nav);

    const currentId = itemId(location.href);
    if (currentId) {
      const title = normalize(document.querySelector('h1')?.textContent || document.title);
      section.append(el('p', title));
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
        entries.push({ id, text, href: a.href, marked });
      }
      entries.sort((a, b) => Number(a.marked) - Number(b.marked));
      section.append(el('p', '目前頁面的抽抽樂商品（不代表必定有免費廣告）'));
      if (!entries.length) section.append(el('p', '此頁沒有找到抽抽樂商品；可前往商品列表。'));
      for (const item of entries) {
        const label = item.text.split(/人氣|商品數量|活動時間|抽抽樂|參加抽獎/)[0].trim() || item.text;
        section.append(link((item.marked ? '✓ ' : '') + label, item.href, 'item' + (item.marked ? ' done' : '')));
      }
    }

    section.append(el('p', '紀錄只存在目前瀏覽器，台灣時間每日午夜換日；不是站方的觀看次數、獎勵或重置時間。', 'note'));
    if (message) section.append(el('p', message, 'status'));
  }
  panel.addEventListener('toggle', () => { if (panel.open) render(); });
  window.addEventListener('storage', event => { if (event.key === STORE && panel.open) render(); });
})();
