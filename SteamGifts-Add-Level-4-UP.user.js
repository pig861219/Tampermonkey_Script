// ==UserScript==
// @name         SteamGifts Add Level 4 UP
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Add Level 4 UP menu item
// @match        https://www.steamgifts.com/*
// @grant        none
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
    newLi.style.display = 'flex';
    newLi.style.alignItems = 'center';

    newLink = document.createElement('a');
    newLink.className = 'sidebar__navigation__item__link';
    newLink.href = '/giveaways/search?level_min=4';
    newLink.style.flex = '1';

    nameDiv = document.createElement('div');
    nameDiv.className = 'sidebar__navigation__item__name';
    nameDiv.textContent = 'Level 4 UP';

    underlineDiv = document.createElement('div');
    underlineDiv.className = 'sidebar__navigation__item__underline';

    newLink.appendChild(nameDiv);
    newLink.appendChild(underlineDiv);
    newLi.appendChild(newLink);

    multipleItem.insertAdjacentElement('afterend', newLi);
  }

  window.addEventListener('load', function () {
    insertMenu ();
  });
})();
