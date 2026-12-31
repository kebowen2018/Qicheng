/* 通用 UI 组件：toast / 弹窗 / 抽屉 / 标签 / 空态 */
(function (w) {
  var UI = {};
  UI.esc = function (s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var esc = UI.esc;

  UI.toast = function (msg, type) {
    var box = document.getElementById('toasts');
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, type === 'err' ? 4500 : 3000);
  };

  UI.fmt = function (iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };
  UI.fmtShort = function (iso) {
    if (!iso) return '—';
    var d = new Date(iso); if (isNaN(d.getTime())) return iso;
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  var STATUS_CLS = {
    '待分诊': 'gray', '待处理': 'red', '修复中': 'blue', '待验证': 'orange', '已关闭': 'green',
    '草稿': 'gray', '待评审': 'orange', '已确认': 'blue', '实现中': 'purple', '已上线': 'green',
    '未开始': 'gray', '进行中': 'blue', '已结束': 'gray', '未发布': 'gray', '已发布': 'green', '已归档': 'gray',
    '启用': 'green', '停用': 'gray', '通过': 'green', '失败': 'red', '阻塞': 'orange', '未执行': 'gray',
    'active': 'green', 'disabled': 'gray'
  };
  UI.statusTag = function (s) {
    var cls = STATUS_CLS[s] || 'gray';
    return '<span class="tag ' + cls + '">' + esc(s || '—') + '</span>';
  };
  var SEV_IDX = { '致命': 0, '严重': 1, '一般': 2, '轻微': 3, '待评': 4 };
  UI.sevTag = function (s) {
    var i = SEV_IDX[s]; if (i === undefined) i = 4;
    return '<span class="sev s' + i + '">' + esc(s || '待评') + '</span>';
  };
  UI.prioTag = function (p) {
    var cls = p === 'P0' || p === 'P1' ? 'red' : (p === 'P2' ? 'orange' : 'gray');
    return '<span class="tag ' + cls + '">' + esc(p || 'P2') + '</span>';
  };
  UI.empty = function (text, btnHtml) {
    return '<div class="empty"><div class="ico"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg></div><div class="big">' + esc(text) + '</div>' + (btnHtml || '') + '</div>';
  };
  UI.errorBox = function (text, retryId) {
    return '<div class="errbox">' + esc(text || '加载失败') + (retryId ? ' <button class="btn btn-sm btn-sec" data-retry="' + esc(retryId) + '">重试</button>' : '') + '</div>';
  };
  UI.skelRows = function (n) {
    var s = '<div style="padding:8px 4px">';
    for (var i = 0; i < (n || 5); i++) s += '<div class="row" style="margin:12px 0"><div class="skel" style="width:' + (60 + (i % 3) * 12) + '%;height:14px"></div></div>';
    return s + '</div>';
  };

  /* 弹窗 */
  UI.modal = function (opts) {
    var layer = document.getElementById('layer');
    var mask = document.createElement('div');
    mask.className = 'mask';
    var width = opts.width || 620;
    mask.innerHTML = '<div class="modal" role="dialog" style="width:' + width + 'px">' +
      '<div class="modal-h">' + esc(opts.title || '') + '<button class="close-x" aria-label="关闭">✕</button></div>' +
      '<div class="modal-b">' + (opts.body || '') + '</div>' +
      '<div class="modal-f">' + (opts.footer !== undefined ? opts.footer :
        '<button class="btn btn-sec" data-x="cancel">' + esc(opts.cancelText || '取消') + '</button>' +
        '<button class="btn ' + (opts.danger ? 'btn-danger' : 'btn-pri') + '" data-x="ok">' + esc(opts.okText || '保存') + '</button>') + '</div></div>';
    layer.appendChild(mask);
    var modalEl = mask.querySelector('.modal');
    var done = false;
    function close() { if (done) return; done = true; if (mask.parentNode) mask.parentNode.removeChild(mask); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    mask.querySelector('.close-x').onclick = close;
    mask.addEventListener('mousedown', function (e) { if (e.target === mask && opts.maskClose !== false) close(); });
    var cancelBtn = mask.querySelector('[data-x="cancel"]');
    if (cancelBtn) cancelBtn.onclick = function () { if (opts.onCancel) opts.onCancel(); close(); };
    var okBtn = mask.querySelector('[data-x="ok"]');
    if (okBtn) okBtn.onclick = function () {
      if (!opts.onOk) { close(); return; }
      var p = opts.onOk(mask, close);
      if (p && p.then) { okBtn.disabled = true; var t = okBtn.textContent; okBtn.textContent = '保存中…'; p.then(function (r) { okBtn.disabled = false; okBtn.textContent = t; if (r !== false) close(); }, function () { okBtn.disabled = false; okBtn.textContent = t; }); }
    };
    if (opts.onOpen) opts.onOpen(mask, close);
    setTimeout(function () { var f = modalEl.querySelector('input:not([type=hidden]),textarea,select'); if (f) f.focus(); }, 30);
    return { el: modalEl, close: close, mask: mask };
  };

  /* 确认弹窗（返回 Promise） */
  UI.confirm = function (opts) {
    return new Promise(function (resolve) {
      var settled = false;
      var m = UI.modal({
        title: opts.title || '请确认', width: opts.width || 460,
        body: '<div style="font-size:13px;line-height:1.8">' + (opts.html || esc(opts.text || '')) + '</div>',
        okText: opts.okText || '确认', cancelText: opts.cancelText || '取消', danger: opts.danger,
        onOk: function () { return Promise.resolve(opts.onOk ? opts.onOk() : true).then(function () { settled = true; resolve(true); }); },
        onCancel: function () { if (!settled) { settled = true; resolve(false); } }
      });
      m.mask.addEventListener('mousedown', function (e) { if (e.target === m.mask && !settled) { settled = true; resolve(false); } });
      m.el.querySelector('.close-x').addEventListener('click', function () { if (!settled) { settled = true; resolve(false); } });
    });
  };

  /* 抽屉 */
  UI.drawer = function (opts) {
    var layer = document.getElementById('layer');
    var mask = document.createElement('div');
    mask.className = 'mask';
    mask.innerHTML = '<div class="drawer" role="dialog">' +
      '<div class="drawer-h">' + (opts.header || '') + '<button class="close-x" aria-label="关闭">✕</button></div>' +
      '<div class="drawer-b">' + (opts.body || '') + '</div>' +
      '<div class="drawer-f"' + (opts.footer ? '' : ' style="display:none"') + '>' + (opts.footer || '') + '</div></div>';
    layer.appendChild(mask);
    function close() { if (mask.parentNode) mask.parentNode.removeChild(mask); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    mask.querySelector('.close-x').onclick = close;
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    return {
      el: mask, body: mask.querySelector('.drawer-b'), header: mask.querySelector('.drawer-h'), footer: mask.querySelector('.drawer-f'), close: close,
      setBody: function (html) { this.body.innerHTML = html; },
      setHeader: function (html) { this.header.innerHTML = html + '<button class="close-x" aria-label="关闭">✕</button>'; var self = this; this.header.querySelector('.close-x').onclick = function () { self.close(); }; },
      setFooter: function (html) { if (this.footer) { this.footer.innerHTML = html; this.footer.style.display = html ? 'flex' : 'none'; } }
    };
  };

  UI.parseHash = function () {
    var h = location.hash.replace(/^#\/?/, '');
    var qi = h.indexOf('?');
    var path = qi >= 0 ? h.slice(0, qi) : h;
    var q = {};
    if (qi >= 0) h.slice(qi + 1).split('&').forEach(function (kv) { if (!kv) return; var i = kv.indexOf('='); var k = decodeURIComponent(i >= 0 ? kv.slice(0, i) : kv); q[k] = decodeURIComponent(i >= 0 ? kv.slice(i + 1) : ''); });
    return { path: path || '', query: q };
  };
  UI.setHash = function (path, query, replace) {
    var parts = [];
    Object.keys(query || {}).forEach(function (k) { if (query[k] !== undefined && query[k] !== null && query[k] !== '') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(query[k])); });
    var h = '#/' + path + (parts.length ? '?' + parts.join('&') : '');
    if (replace) { history.replaceState(null, '', h); App.onHashChange(); } else if (location.hash === h) { App.onHashChange(); } else location.hash = h;
  };
  UI.debounce = function (fn, ms) { var t; return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms || 250); }; };
  UI.copyText = function (text) {
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(function () { UI.toast('已复制到剪贴板', 'ok'); }, function () { UI.toast('复制失败，请手动选择文本复制', 'err'); }); }
    else {
      var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); UI.toast('已复制到剪贴板', 'ok'); } catch (e) { UI.toast('复制失败，请手动选择文本复制', 'err'); }
      document.body.removeChild(ta);
    }
  };
  w.UI = UI;
})(window);
