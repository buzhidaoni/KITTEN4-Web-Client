(function () {
  'use strict';
  if (window.__K4_LOCAL_PATCH__) return;
  window.__K4_LOCAL_PATCH__ = 1;

  try { if (!localStorage.getItem('has_visited_midi_guide')) localStorage.setItem('has_visited_midi_guide', 'true'); } catch (e) {}

  function isExternalUrl(url) {
    var u = String(url || '').trim();
    if (!u) return false;
    if (/^(about:|blob:|data:)/i.test(u)) return false;
    if (/^\/(?!\/)/.test(u)) return false;
    try {
      return new URL(u, location.href).origin !== location.origin;
    } catch (e) {
      return /^(https?:)?\/\//i.test(u);
    }
  }
  var GITHUB_URL = 'https://github.com/buzhidaoni/KITTEN4-Web-Client';
  function isAllowedExternal(url) {
    return String(url || '').replace(/\/+$/, '') === GITHUB_URL;
  }
  var nativeOpen = window.open;
  window.open = function (url) {
    if (isExternalUrl(url) && !isAllowedExternal(url)) return null;
    return nativeOpen.apply(this, arguments);
  };
  document.addEventListener('click', function (e) {
    var node = e.target;
    while (node && node !== document && !node.getAttribute) node = node.parentElement;
    if (!node || node === document) return;
    var a = node.closest && node.closest('a[href]');
    if (!a) return;
    if (a.getAttribute('data-k4-github')) return;
    if (!isExternalUrl(a.getAttribute('href'))) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  }, true);

  try {
    var nativeFetch = window.fetch;
    if (typeof nativeFetch === 'function') {
      window.fetch = function (input, init) {
        var u = (input && input.url) || (typeof input === 'string' ? input : String(input));
        if (isExternalUrl(u)) {

          if (/\.(png|jpe?g|gif|webp|svg|ico|bmp|mp3|wav|m4a|aac|ogg|flac)(?:[?#]|$)/i.test(u) || /static-material\.codemao\.cn\/4\//i.test(u)) {
            return nativeFetch('/mock/external?url=' + encodeURIComponent(u));
          }
          return Promise.resolve(new Response('{}', {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8' }
          }));
        }
        return nativeFetch.apply(this, arguments);
      };
    }
  } catch (e) {}
  try {
    var nativeXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function () {
      if (arguments.length > 1 && isExternalUrl(arguments[1])) {
        arguments[1] = '/mock/external?url=' + encodeURIComponent(String(arguments[1]));
      }
      return nativeXhrOpen.apply(this, arguments);
    };
  } catch (e) {}
  try {
    var nativeBeacon = navigator.sendBeacon;
    if (typeof nativeBeacon === 'function') {
      navigator.sendBeacon = function (url) {
        return isExternalUrl(url) ? true : nativeBeacon.apply(this, arguments);
      };
    }
  } catch (e) {}

  var MAT_TYPES = {
    ROLE: ['ALL', 'CHARACTER', 'INTERFACE', 'ITEM', 'EFFECT'],
    BACKGROUND: ['ALL', 'GAME', 'LIFE', 'NATURE'],
    AUDIO: ['ALL', 'SOUND_EFFECT', 'MUSIC']
  };
  var EXPIRE_MS = 30 * 60 * 1000;

  function cacheValid(key) {
    try {
      var o = JSON.parse(localStorage.getItem(key) || 'null');
      return !!(o && o.expire_time > Date.now() && o.material_items && o.material_items.length);
    } catch (e) { return false; }
  }

  function preloadMaterials() {
    var jobs = [];
    Object.keys(MAT_TYPES).forEach(function (type) {
      MAT_TYPES[type].forEach(function (cat) {
        var key = type + '-' + cat;
        if (cacheValid(key)) return;
        jobs.push(
          fetch('/mock/api/web/materials/default?offset=0&limit=500&type=' + type + '&category=' + cat)
            .then(function (r) { return r.json(); })
            .then(function (d) {
              if (d && d.items && d.items.length) {
                localStorage.setItem(key, JSON.stringify({
                  material_items: d.items,
                  total: d.total,
                  expire_time: Date.now() + EXPIRE_MS
                }));
              }
            })
            .catch(function () {})
        );
      });
    });
    return Promise.all(jobs);
  }

  setTimeout(preloadMaterials, 3000);
  setInterval(preloadMaterials, 25 * 60 * 1000);

  var HIDE_TIPS = /^(背包|帮助|保存|发布|多人协作|登录|注册|登录\/注册)$/;
  var HIDE_MENU = /^(手机编程Nemo|精选活动|工具|新手引导|教程|源码图鉴|反馈|Kitten 客户端|积木图片|硬件助手|转为EXE格式|创作环境检测|关于Kitten)$/;

  function isTopLevelMenuItem(item) {
    var menu = item.parentElement;
    if (!menu || menu.className.indexOf('CUI-menu-menu') < 0) return false;

    return !(menu.parentElement && menu.parentElement.className.indexOf('CUI-menu-menu-item') >= 0);
  }

  function hideByText() {
    var btns = document.querySelectorAll('header .k4-old-btn:not([data-k4h])');
    for (var i = 0; i < btns.length; i++) {
      var btn = btns[i];
      btn.setAttribute('data-k4h', '1');
      var tip = btn.querySelector('.CUI-button-btn-tooltip');
      var t = (tip ? tip.textContent : '').trim();
      if (t && HIDE_TIPS.test(t)) btn.style.setProperty('display', 'none', 'important');
    }

    var items = document.querySelectorAll('.CUI-menu-menu-item:not([data-k4h])');
    for (var j = 0; j < items.length; j++) {
      var item = items[j];
      item.setAttribute('data-k4h', '1');
      if (!isTopLevelMenuItem(item)) continue;
      var tt = (item.textContent || '').trim();
      if (tt && HIDE_MENU.test(tt)) item.style.setProperty('display', 'none', 'important');
    }

    var divs = document.querySelectorAll('.CUI-menu-dropdown-divider:not([data-k4d])');
    for (var k = 0; k < divs.length; k++) {
      var dv = divs[k];
      dv.setAttribute('data-k4d', '1');
      var next = dv.nextElementSibling;
      if (next && next.style.display === 'none') dv.style.setProperty('display', 'none', 'important');
    }

    var fmenus = document.querySelectorAll('header .k4-old-btn .CUI-menu-menu');
    for (var fm = 0; fm < fmenus.length; fm++) {
      var menu = fmenus[fm];
      var txt = (menu.textContent || '');
      if (txt.indexOf('打开电脑文件') < 0) continue;
      var seps = menu.querySelectorAll('.CUI-menu-dropdown-divider');
      for (var sp = 0; sp < seps.length; sp++) seps[sp].style.setProperty('display', 'none', 'important');
    }
  }

  function blockLogo() {
    var logos = document.querySelectorAll('[data-report-click="进入官网"]:not([data-k4logo])');
    for (var i = 0; i < logos.length; i++) {
      (function (el) {
        el.setAttribute('data-k4logo', '1');
        el.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
        }, true);
      })(logos[i]);
    }
  }

  var EXTERNAL_CLICKS = /^(进入官网|帮助-教程功能|帮助-源码图鉴|帮助-反馈|工具-下载客户端|工具-硬件助手|精选活动|手机编程Nemo|创作环境检测|关于Kitten)$/;
  function blockExternalLinks() {
    var els = document.querySelectorAll('[data-report-click]:not([data-k4ext])');
    for (var i = 0; i < els.length; i++) {
      (function (el) {
        el.setAttribute('data-k4ext', '1');
        if (!EXTERNAL_CLICKS.test(el.getAttribute('data-report-click') || '')) return;

        el.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
        }, true);
      })(els[i]);
    }

    var extra = document.querySelectorAll('.icon_container_in_code_book');
    for (var j = 0; j < extra.length; j++) extra[j].style.setProperty('display', 'none', 'important');
  }

  function hideGreenRice() {
    var els = document.querySelectorAll('[data-k4green]:not([data-k4greendone])');
    for (var i = 0; i < els.length; i++) els[i].setAttribute('data-k4greendone', '1');
    var all = document.querySelectorAll('div,span');
    for (var j = 0; j < all.length; j++) {
      var el = all[j];
      if (el.children.length) continue;
      var t = (el.textContent || '').trim();
      if (t !== '绿米' && t !== 'Aqara') continue;
      var box = el;
      for (var k = 0; k < 4 && box && box !== document.body; k++) {
        if (/item|card|widget|tab/i.test(box.className || '')) break;
        box = box.parentElement;
      }
      if (box && box !== document.body) box.style.setProperty('display', 'none', 'important');
      el.style.setProperty('display', 'none', 'important');
    }
  }

  function cleanLoginDialog() {
    var nodes = document.querySelectorAll('.loginContainer--ttjvv,iframe[title="codemao-login iframe"]');
    for (var i = 0; i < nodes.length; i++) {
      try { nodes[i].remove(); } catch (e) { nodes[i].style.setProperty('display', 'none', 'important'); }
    }
  }

  function hideSaveWrapper() {
    var btn = document.querySelector('[data-report-click="保存"]');
    if (!btn) return;
    var box = btn.closest ? btn.closest('.k4-old-btn') : null;
    if (box) box.style.setProperty('display', 'none', 'important');
    var wrap = btn.parentElement && btn.parentElement.parentElement;
    if (wrap && wrap !== box && wrap.parentElement && /header_right/.test(wrap.parentElement.className || '')) {
      wrap.style.setProperty('display', 'none', 'important');
    }
  }

  function setupGithubLink() {
    if (document.getElementById('k4-github-link')) return;
    var input = document.querySelector('.save-name-input');
    if (!input || !input.parentElement) return;
    var a = document.createElement('a');
    a.id = 'k4-github-link';
    a.setAttribute('href', GITHUB_URL);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
    a.setAttribute('data-k4-github', '1');
    a.title = 'GitHub · KITTEN4 Web Client';
    a.innerHTML = '<svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">' +
      '<path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';
    input.parentElement.insertBefore(a, input.nextSibling);
  }

  var matInst = null;
  var matLoading = 0;

  var converted = typeof WeakSet === 'function' ? new WeakSet() : null;

  function toDataURI(url) {
    if (!url || /^data:/i.test(url) || /^blob:/i.test(url)) return Promise.resolve(url);
    return fetch(url)
      .then(function (r) { return r.blob(); })
      .then(function (b) {
        return new Promise(function (res) {
          var fr = new FileReader();
          fr.onload = function () { res(fr.result); };
          fr.onerror = function () { res(url); };
          fr.readAsDataURL(b);
        });
      })
      .catch(function () { return url; });
  }

  function preconvertChosen() {
    var inst = matInst;
    if (!inst || !inst.state || !inst.state.chosen_items) return;
    var items = inst.state.chosen_items;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.resource_urls || !it.resource_urls.length) continue;
      if (converted && converted.has(it)) continue;
      if (/^data:/i.test(it.resource_urls[0])) { if (converted) converted.add(it); continue; }
      if (converted) converted.add(it);
      (function (item) {
        var urls = item.resource_urls.slice();
        Promise.all(urls.map(toDataURI)).then(function (list) {
          item.resource_urls = list;
        }).catch(function () {});
      })(it);
    }
  }

  function isDialogOpen(el) {
    var r = el.getBoundingClientRect();
    return r.width > 600 && r.height > 200;
  }

  function guardConfirmClick(dlg) {
    if (dlg.__k4Guard) return;
    dlg.__k4Guard = 1;
    dlg.addEventListener('click', function (e) {
      var node = e.target;
      var hit = null;
      while (node && node !== dlg) {
        if (node.children.length === 0 && /^确认添加/.test((node.textContent || '').trim())) { hit = node; break; }
        node = node.parentElement;
      }
      if (!hit) return;
      var inst = matInst;
      if (!inst || !inst.state || !inst.state.chosen_items) return;
      var pending = inst.state.chosen_items.filter(function (it) {
        return it && it.resource_urls && it.resource_urls.length &&
          !/^data:/i.test(it.resource_urls[0]);
      });
      if (!pending.length) return;
      e.stopPropagation();
      e.preventDefault();
      if (dlg.__k4Retry) return;
      dlg.__k4Retry = 1;
      Promise.all(pending.map(function (it) {
        return Promise.all(it.resource_urls.map(toDataURI)).then(function (l) { it.resource_urls = l; });
      })).then(function () {
        setTimeout(function () {
          dlg.__k4Retry = 0;
          var btns = dlg.querySelectorAll('*');
          for (var i = 0; i < btns.length; i++) {
            if (btns[i].children.length === 0 && /^确认添加/.test((btns[i].textContent || '').trim())) {
              btns[i].click();
              break;
            }
          }
        }, 20);
      }).catch(function () { dlg.__k4Retry = 0; });
    }, true);
  }

  function findMatInst(dlg) {
    var key = Object.keys(dlg).filter(function (k) { return k.indexOf('__react') === 0; })[0];
    if (!key) return null;
    var f = dlg[key];
    while (f && f.return) f = f.return;
    var inst = null;
    (function walk(n, d) {
      if (!n || inst || d > 120) return;
      var s = n.stateNode;
      if (s && s.state && s.state.material_items !== undefined &&
          typeof s.get_items_then_set_state === 'function') { inst = s; return; }
      walk(n.child, d + 1);
      walk(n.sibling, d);
    })(f, 0);
    return inst;
  }

  function ensureMaterialLoaded(dlg) {
    if (matInst && matInst.state && matInst.state.material_items &&
        matInst.state.material_items.length) return;
    if (matLoading) return;
    if (!matInst) matInst = findMatInst(dlg);
    if (!matInst) return;
    if (matInst.state.material_items && matInst.state.material_items.length) return;
    matLoading = 1;
    Promise.resolve()
      .then(function () { return matInst.get_items_then_set_state(); })
      .catch(function () {})
      .then(function () { matLoading = 0; });
  }

  function cleanMaterialDialog(dlg) {

    if (!dlg.__k4_gold) {
      dlg.__k4_gold = 1;
      var cands = dlg.querySelectorAll('span,div');
      for (var i = 0; i < cands.length; i++) {
        var el = cands[i];
        if (el.children.length) continue;
        var t = (el.textContent || '').trim();
        if (/^金币[:：]?\s*\d*$/.test(t) || t === '金币') {
          var box = el.parentElement;
          for (var k = 0; k < 3 && box && box !== dlg; k++) {
            if (box.textContent.trim().length <= 14) { box.style.setProperty('display', 'none', 'important'); break; }
            box = box.parentElement;
          }
        }
      }
    }

    if (!dlg.__k4_tab) {
      dlg.__k4_tab = 1;
      var tabs = dlg.querySelectorAll('[class*=tab],[class*=Tab]');
      for (var a = 0; a < tabs.length; a++) {
        if (tabs[a].children.length > 3) continue;
        if ((tabs[a].textContent || '').trim() === '素材商城') tabs[a].style.setProperty('display', 'none', 'important');
      }
      var rows = dlg.querySelectorAll('[class*=sidebar] div,[class*=sidebar] span');
      for (var b = 0; b < rows.length; b++) {
        if (rows[b].children.length) continue;
        if ((rows[b].textContent || '').trim() === '我的素材') {
          var row = rows[b].closest('[class*=item],[class*=category]') || rows[b].parentElement;
          if (row && row !== dlg) row.style.setProperty('display', 'none', 'important');
        }
      }
    }
  }

  function cleanLabDialog(dlg) {
    var header = dlg.querySelector('[class*=lab_dialog_header]');
    if (header) {
      var all = header.querySelectorAll('div,span');
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        var mark = el.getAttribute('data-report-click') || '';
        var text = (el.textContent || '').trim();
        if (text !== '硬件积木' && !/实验室-切换硬件积木/.test(mark)) continue;
        var box = el.closest ? (el.closest('[data-report-click]') || el) : el;
        box.setAttribute('data-k4lab', '1');
        box.style.setProperty('display', 'none', 'important');
      }
    }

    var forbidden = /^(虚拟手柄|虚拟手表|绿米|Aqara|WIDGET_LVMI|海龟函数|源码图鉴-海龟函数|AR|MIDI音乐|认知AI)$/;
    var nodes = dlg.querySelectorAll('div,span,li');
    for (var j = 0; j < nodes.length; j++) {
      var node = nodes[j];
      if (node.getAttribute('data-k4lab')) continue;
      if (node.children.length) continue;
      var t = (node.textContent || '').trim();
      if (!forbidden.test(t)) continue;
      var target = node.closest ? (node.closest('[class*=category_item]') || node) : node;
      if (!target || target === dlg) continue;
      target.setAttribute('data-k4lab', '1');
      target.style.setProperty('display', 'none', 'important');
    }
  }

  var REMOVED_LABEL = /^(AR|MIDI音乐|海龟函数|源码图鉴-海龟函数)$/;
  var REMOVED_MARK = /^(MIDI-添加MIDI|源码图鉴-海龟函数)$/;
  function hideRemovedExtensions() {
    var els = document.querySelectorAll('[data-report-click],[class*=category_item],[class*=extension_item],[class*=add_btn_text],[class*=wood_panel]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.getAttribute('data-k4removed')) continue;
      var cls = (el.getAttribute('class') || '');
      var mark = el.getAttribute('data-report-click') || '';
      if (/wood_panel/.test(cls) || REMOVED_MARK.test(mark)) {
        var box = el.closest ? (el.closest('[class*=category_item]') || el.closest('[class*=extension_item]') || el.closest('.k4-old-btn') || el) : el;
        el.setAttribute('data-k4removed', '1');
        box.style.setProperty('display', 'none', 'important');
        continue;
      }
      if (el.children.length) continue;
      if (el.closest && el.closest('.blocklySvg')) continue;
      var t = (el.textContent || '').trim();
      if (!REMOVED_LABEL.test(t)) continue;
      var target = el.closest ? (el.closest('[class*=category_item]') || el.closest('[class*=extension_item]') || el.closest('.k4-old-btn') || el) : el;
      el.setAttribute('data-k4removed', '1');
      target.style.setProperty('display', 'none', 'important');
    }
  }

  function cleanMasks() {
    var masks = document.querySelectorAll('[class*=tutorial_modal_container],[class*=tutorial_mask],[class*=ai-lab-mask],[class*=confirm-tips-content]');
    for (var i = 0; i < masks.length; i++) masks[i].style.display = 'none';
    var blurs = document.querySelectorAll('.blur');
    for (var j = 0; j < blurs.length; j++) blurs[j].classList.remove('blur');
  }

  var importStartedAt = 0;
  var originalLog = console.log;
  console.log = function () {
    if (String(arguments[0] || '').indexOf('加载作品成功') >= 0) {
      setTimeout(function () { setFullLoader(false); }, 120);
      importStartedAt = 0;
    }
    return originalLog.apply(this, arguments);
  };

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || t.type !== 'file' || !/\.bcm4/i.test(t.accept || '')) return;
    window.__loadErr = null;
    importStartedAt = Date.now();
    setFullLoader(true, '正在加载作品...');
  }, true);

  function getFullLoader() {
    var wrap = document.getElementById('__k4_import_loader');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = '__k4_import_loader';
      wrap.className = 'tc-loader-wrap--28Vut';
      wrap.innerHTML = '<div class="loader-container--2L2sQ">' +
        '<div class="loader-placeholder--3xXzX k4-loader-video">' +
        '<video width="300" height="160" autoplay loop muted playsinline>' +
        '<source src="/asset/loading/new_loading.mp4" type="video/mp4"></video></div>' +
        '<div class="hint-area--1TjYH">' +
        '<div class="th1-border-impt-0 progress-bar-area--JiEgW">' +
        '<div class="progress-bar--2XTlJ"><div class="th1-bg-0 progress-btns-inbox--X37RB"></div></div>' +
        '</div><div class="progress-text--3NZqQ k4-text"></div></div></div>';
      (document.body || document.documentElement).appendChild(wrap);
    }

    var dups = document.querySelectorAll('#__k4_import_loader');
    for (var i = 1; i < dups.length; i++) { try { dups[i].remove(); } catch (e) {} }
    return wrap;
  }
  function setFullLoader(show, text) {
    var wrap = getFullLoader();
    var t = wrap.querySelector('.k4-text');
    if (show && text && t) t.textContent = text;
    var fill = wrap.querySelector('.progress-btns-inbox--X37RB');
    if (show && fill) fill.style.width = '20%';
    wrap.style.transition = 'opacity .25s ease-out';
    wrap.style.display = 'flex';
    wrap.style.visibility = show ? 'visible' : 'hidden';
    wrap.style.opacity = show ? '1' : '0';
    wrap.style.pointerEvents = show ? 'auto' : 'none';
    if (show) {
      var v = wrap.querySelector('video');
      if (v && v.play) { try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
    }
  }
  function guardLoader() {
    if (importStartedAt) {
      var t = document.body.innerText || '';
      if (window.__loadErr || /无法导入|导入失败|读取失败|声音解析失败/.test(t)) {
        setFullLoader(false);
        importStartedAt = 0;
      } else if (Date.now() - importStartedAt > 60000) {
        setFullLoader(false);
        importStartedAt = 0;
      }
    }
  }

  var lastRun = 0;
  function tick() {
    try { hideByText(); } catch (e) {}
    try { blockLogo(); } catch (e) {}
    try { hideSaveWrapper(); } catch (e) {}
    try { setupGithubLink(); } catch (e) {}
    try { hideGreenRice(); } catch (e) {}
    try { blockExternalLinks(); } catch (e) {}
    try { cleanLoginDialog(); } catch (e) {}
    try { cleanMasks(); } catch (e) {}
    try { hideRemovedExtensions(); } catch (e) {}
    try { guardLoader(); } catch (e) {}
    var dlgs = document.querySelectorAll('.old-k4-dialog');
    for (var i = 0; i < dlgs.length; i++) {
      if (!isDialogOpen(dlgs[i])) continue;
      var txt = dlgs[i].innerText || '';
      if (txt.indexOf('积木实验室') >= 0) {
        try { cleanLabDialog(dlgs[i]); } catch (e) {}
        continue;
      }
      try { ensureMaterialLoaded(dlgs[i]); } catch (e) {}
      try { preconvertChosen(); } catch (e) {}
      try { guardConfirmClick(dlgs[i]); } catch (e) {}
      try { cleanMaterialDialog(dlgs[i]); } catch (e) {}
    }
  }

  function throttled() {
    var now = Date.now();
    if (now - lastRun < 250) return;
    lastRun = now;
    tick();
  }

  var n = 0;
  var timer = setInterval(function () {
    tick();
    if (++n > 120) clearInterval(timer);
  }, 400);

  document.addEventListener('DOMContentLoaded', tick);
  window.addEventListener('load', tick);
  try {
    new MutationObserver(throttled).observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });
  } catch (e) {}
})();
