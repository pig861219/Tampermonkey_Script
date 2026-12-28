// ==UserScript==
// @name         SteamGifts Add Level 4 UP
// @namespace    http://tampermonkey.net/
// @version      1.2.1
// @description  Add Level 4 UP menu item
// @match        https://www.steamgifts.com/*
// @grant        none
// @run-at       document-end
// @updateURL    https://raw.githubusercontent.com/pig861219/Tampermonkey_Script/main/SteamGifts-Add-Level-4-UP.user.js
// @downloadURL  https://raw.githubusercontent.com/pig861219/Tampermonkey_Script/main/SteamGifts-Add-Level-4-UP.user.js
// ==/UserScript==

(function () {
  'use strict';

  function insertMenu () {
    var nav;
    var items;
    var multipleItem;
    var newLi;
    var newLink;
    var nameDiv;
    var underlineDiv;
    var caret;
    var isSelected;

    nav = document.querySelector('ul.sidebar__navigation');
    if (!nav) {
      return;
    }

    items = nav.querySelectorAll('li.sidebar__navigation__item');
    multipleItem = null;

    items.forEach(function (li) {
      var link = li.querySelector('a.sidebar__navigation__item__link');
      if (link && link.getAttribute('href') === '/giveaways/search?copy_min=2') {
        multipleItem = li;
      }
    });

    if (!multipleItem) {
      return;
    }

    // 避免重複插入
    if (nav.querySelector('a[href="/giveaways/search?level_min=4"]')) {
      return;
    }

    newLi = document.createElement('li');
    newLi.className = 'sidebar__navigation__item';

    newLink = document.createElement('a');
    newLink.className = 'sidebar__navigation__item__link';
    newLink.href = '/giveaways/search?level_min=4';

    nameDiv = document.createElement('div');
    nameDiv.className = 'sidebar__navigation__item__name';
    nameDiv.textContent = 'Level 4 UP';

    underlineDiv = document.createElement('div');
    underlineDiv.className = 'sidebar__navigation__item__underline';

    isSelected = window.location.pathname === '/giveaways/search' &&
      new URLSearchParams(window.location.search).get('level_min') === '4';

    if (isSelected) {
      // Clear the native selection only within the Browse menu.
      nav.querySelectorAll('li.sidebar__navigation__item.is-selected').forEach(function (li) {
        li.classList.remove('is-selected');
        li.querySelectorAll('.fa-caret-right').forEach(function (icon) {
          icon.remove();
        });
      });

      newLi.classList.add('is-selected');
      newLink.setAttribute('aria-current', 'page');

      caret = document.createElement('i');
      caret.className = 'fa fa-caret-right';
      caret.setAttribute('aria-hidden', 'true');
      newLink.appendChild(caret);
    }

    newLink.appendChild(nameDiv);
    newLink.appendChild(underlineDiv);
    newLi.appendChild(newLink);

    multipleItem.insertAdjacentElement('afterend', newLi);
  }

  // Insert as soon as the DOM is ready, without waiting for images.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', insertMenu, { once: true });
  } else {
    insertMenu();
  }

  // Retry once if the sidebar is created later during page loading.
  if (document.readyState !== 'complete') {
    window.addEventListener('load', insertMenu, { once: true });
  }
})();
