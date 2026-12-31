/* 启程 · 前端入口：登录 / 改密 / 顶栏 / 路由 / 通知 / 搜索 */
(function (w) {
  var App = {
    state: { me: null, role: null, perms: [], meta: null, projectId: 'p_default', notifUnread: 0, current: '' }
  };
  var esc = UI.esc;

  App.can = function (p) { return App.state.perms.indexOf(p) >= 0; };
  App.canAny = function (list) { return list.some(function (p) { return App.can(p); }); };
  App.userName = function (id) {
    if (!id) return '';
    var u = (App.state.meta && App.state.meta.users || []).filter(function (x) { return x.id === id; })[0];
    return u ? u.name : '';
  };

  var TABS = [
    { key: 'gantt', label: '项目甘特', perm: 'project.view' },
    { key: 'requirements', label: '需求', perm: 'req.view' },
    { key: 'bugs', label: 'BUG', perm: 'bug.view' },
    { key: 'kanban', label: '看板', perm: 'bug.view' },
    { key: 'cases', label: '测试用例', perm: 'test.view' },
    { key: 'iterations', label: '迭代与版本', perm: 'project.view' },
    { key: 'me', label: '成员视角', perm: null },
    { key: 'settings', label: '设置', perm: '@settings' }
  ];
  function tabAllowed(t) {
    if (t.perm === '@settings') return App.canAny(['set.users', 'set.roles', 'set.fields', 'set.backup', 'set.audit']);
    if (!t.perm) return true;
    return App.can(t.perm);
  }
  App.defaultTab = function () {
    var first = TABS.filter(tabAllowed)[0];
    return first ? first.key : 'me';
  };

  /* ---------- 登录 ---------- */
  var sse = null;
  App.stopSse = function () { if (sse) { try { sse.close(); } catch (e) {} sse = null; } };
  App.startSse = function () {
    App.stopSse();
    if (!w.EventSource) return;
    try {
      sse = new EventSource('/api/events');
      sse.addEventListener('notify', function (ev) {
        var n = null; try { n = JSON.parse(ev.data); } catch (e) {}
        App.refreshNotif();
        if (n && n.text) UI.toast(n.text);
      });
      sse.addEventListener('data', function () { App.onRemoteData(); });
    } catch (e) { sse = null; }
  };
  App.onRemoteData = function () {
    if (!App.state.me) return;
    if (document.querySelector('#layer .mask')) return;
    var ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return;
    if (!App.state.current) return;
    App.route();
  };
  function viewLogin(notice) {
    App.state.me = null;
    App.state.forced = false;
    clearNotifTimer();
    App.stopSse();
    if (w.Tax) Tax.loaded = false;
    var app = document.getElementById('app');
    app.innerHTML = '<div class="login-wrap"><div class="login-card">' +
      '<div class="login-left"><h1>启程</h1><p>一体化研发协同平台</p><ul>' +
      '<li>项目甘特、需求、BUG、用例、迭代与版本，一个数据源</li>' +
      '<li>BUG五态流转，关闭必须带解决结果</li>' +
      '<li>角色与权限按角色配置，改动即时生效</li></ul>' +
      '<div class="ver">版本 v1.0.0 · 内网部署</div></div>' +
      '<div class="login-right"><h2>登录</h2>' +
      '<div id="login-err" class="login-err hidden"></div>' +
      (notice ? '<div class="banner">' + esc(notice) + '</div>' : '') +
      '<form id="login-form" autocomplete="off">' +
      '<div class="field"><label>账号</label><input type="text" id="lg-acc" placeholder="请输入账号" autofocus maxlength="40"></div>' +
      '<div class="field"><label>密码</label><div class="row"><input type="password" id="lg-pw" placeholder="请输入密码" maxlength="64" style="flex:1"><button type="button" class="btn btn-sm" id="lg-eye">显示</button></div></div>' +
      '<div class="row" style="margin:6px 0 14px"><label class="row" style="gap:5px;font-size:12.5px;color:#3B4A5E"><input type="checkbox" id="lg-keep"> 保持登录 7 天</label>' +
      '<a class="right" id="lg-forgot" style="cursor:pointer;font-size:12.5px">忘记密码？</a></div>' +
      '<button type="submit" class="btn btn-pri" id="lg-btn" style="width:100%;height:36px;justify-content:center">登录</button>' +
      '</form>' +
      '<div id="lg-forgot-box" class="login-hint hidden">忘记密码请<b>联系管理员在「设置 → 用户管理」重置</b>；管理员忘记密码时在部署机运行 <code>reset-admin.bat</code>，重置后首次登录必须改密。</div>' +
      '<div class="login-hint">首次部署：管理员账号 <b>admin</b>，初始密码见部署窗口与 <code>初始密码.txt</code>，首次登录必须修改密码。</div>' +
      '<div class="sub" style="text-align:center;margin-top:14px">启程 v1.0.0</div>' +
      '</div></div></div>';
    var form = document.getElementById('login-form');
    var errBox = document.getElementById('login-err');
    var btn = document.getElementById('lg-btn');
    var timer = null;
    function showErr(msg) { errBox.textContent = msg; errBox.classList.remove('hidden'); }
    function lockUntil(until) {
      btn.disabled = true; btn.classList.add('dis');
      clearInterval(timer);
      function tick() {
        var left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
        if (left <= 0) { clearInterval(timer); btn.disabled = false; btn.classList.remove('dis'); btn.textContent = '登录'; errBox.classList.add('hidden'); return; }
        var m = Math.floor(left / 60), s = left % 60;
        btn.textContent = '已锁定 ' + m + ':' + (s < 10 ? '0' + s : s);
        showErr('账号已锁定，请 ' + m + ' 分 ' + (s < 10 ? '0' + s : s) + ' 秒后再试，或联系管理员解锁');
      }
      tick(); timer = setInterval(tick, 1000);
    }
    document.getElementById('lg-eye').onclick = function () {
      var pw = document.getElementById('lg-pw');
      if (pw.type === 'password') { pw.type = 'text'; this.textContent = '隐藏'; } else { pw.type = 'password'; this.textContent = '显示'; }
    };
    document.getElementById('lg-forgot').onclick = function () { document.getElementById('lg-forgot-box').classList.toggle('hidden'); };
    form.onsubmit = function (e) {
      e.preventDefault();
      var acc = document.getElementById('lg-acc').value.trim(), pw = document.getElementById('lg-pw').value;
      if (!acc) { showErr('请输入账号'); return; }
      if (!pw) { showErr('请输入密码'); return; }
      btn.disabled = true; btn.classList.add('dis'); btn.textContent = '登录中…';
      API.post('/api/auth/login', { account: acc, password: pw, keep: document.getElementById('lg-keep').checked }).then(function (data) {
        if (data && data.mustChange) {
          App.state.pendingLogin = true;
          viewChangePw(true);
          return;
        }
        App.boot();
      }).catch(function (err) {
        btn.disabled = false; btn.classList.remove('dis'); btn.textContent = '登录';
        if (err.data && err.data.locked) lockUntil(err.data.until);
        else showErr(err.message || '登录失败');
      });
    };
  }

  /* ---------- 修改密码（首次登录强制） ---------- */
  function viewChangePw(forced) {
    clearNotifTimer();
    var app = document.getElementById('app');
    app.innerHTML = '<div class="login-wrap"><div class="login-card" style="width:720px">' +
      '<div class="login-left"><h1>启程</h1><p>' + (forced ? '首次登录 / 密码已重置，请先修改密码' : '修改密码') + '</p><ul>' +
      '<li>密码至少 8 位，需同时包含字母与数字</li><li>不能与账号相同</li><li>修改后其他已登录设备需重新登录</li></ul>' +
      '<div class="ver">版本 v1.0.0</div></div>' +
      '<div class="login-right"><h2>' + (forced ? '修改初始密码' : '修改密码') + '</h2>' +
      '<div id="cp-err" class="login-err hidden"></div>' +
      (forced ? '<div class="banner">为了账号安全，首次登录必须修改密码后才能进入系统。</div>' : '') +
      '<form id="cp-form">' +
      '<div class="field"><label><i>*</i>当前密码</label><input type="password" id="cp-old" placeholder="初始密码 / 当前密码" autocomplete="off"></div>' +
      '<div class="field"><label><i>*</i>新密码</label><input type="password" id="cp-new" placeholder="至少 8 位，含字母与数字"></div>' +
      '<div class="field"><label><i>*</i>确认新密码</label><input type="password" id="cp-new2" placeholder="再次输入新密码"></div>' +
      '<button type="submit" class="btn btn-pri" id="cp-btn" style="width:100%;height:36px;justify-content:center">保存新密码并进入系统</button>' +
      (forced ? '' : '<div style="text-align:center;margin-top:10px"><a id="cp-back" style="cursor:pointer">返回</a></div>') +
      '</form></div></div></div>';
    document.getElementById('cp-back') && (document.getElementById('cp-back').onclick = function () { App.boot(); });
    var errBox = document.getElementById('cp-err');
    document.getElementById('cp-form').onsubmit = function (e) {
      e.preventDefault();
      var oldPw = document.getElementById('cp-old').value, n1 = document.getElementById('cp-new').value, n2 = document.getElementById('cp-new2').value;
      function bad(m) { errBox.textContent = m; errBox.classList.remove('hidden'); }
      errBox.classList.add('hidden');
      if (!oldPw) return bad('请输入当前密码');
      if (!n1) return bad('请输入新密码');
      if (n1.length < 8) return bad('密码至少 8 位');
      if (!/[A-Za-z]/.test(n1) || !/\d/.test(n1)) return bad('密码需同时包含字母与数字');
      if (n1 !== n2) return bad('两次输入的新密码不一致');
      var btn = document.getElementById('cp-btn'); btn.disabled = true; btn.textContent = '保存中…';
      API.post('/api/auth/change-password', { oldPassword: oldPw, newPassword: n1 }).then(function () {
        UI.toast('密码已修改', 'ok');
        App.boot();
      }).catch(function (err) { btn.disabled = false; btn.textContent = '保存新密码并进入系统'; bad(err.message); });
    };
  }

  /* ---------- 外壳 ---------- */
  function renderShell() {
    var st = App.state;
    var tabsHtml = TABS.filter(tabAllowed).map(function (t) {
      return '<a href="#/' + t.key + '" data-tab="' + t.key + '">' + esc(t.label) + '</a>';
    }).join('');
    var projOpts = (st.meta.projects || []).map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === st.projectId ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
    var app = document.getElementById('app');
    app.innerHTML = '<div class="topbar">' +
      '<div class="brand"><i></i>启程</div>' +
      ((st.meta.projects || []).length > 1 ? '<select class="projsel" id="proj-sel">' + projOpts + '</select>' : '') +
      '<nav class="tabs">' + tabsHtml + '</nav>' +
      '<div class="tb-right">' +
      '<button class="iconbtn" id="btn-search" title="全局搜索 Ctrl+K" aria-label="全局搜索">⌕</button>' +
      '<button class="iconbtn" id="btn-bell" title="通知" aria-label="通知中心">🔔<span id="notif-dot" class="badge-dot hidden"></span></button>' +
      '<span class="avatar" id="btn-avatar"><b>' + esc((st.me.name || '?').slice(0, 1)) + '</b>' + esc(st.me.name) + ' <span style="opacity:.75">▾</span></span>' +
      '</div></div>' +
      '<div id="view" class="view"></div>';
    document.getElementById('proj-sel') && (document.getElementById('proj-sel').onchange = function () {
      App.state.projectId = this.value;
      try { localStorage.setItem('qc_pid', this.value); } catch (e) {}
      if (w.Tax) { Tax.loaded = false; Tax.load(true).catch(function () {}); }
      App.onHashChange();
    });
    document.getElementById('btn-search').onclick = App.openSearch;
    document.getElementById('btn-bell').onclick = App.openNotif;
    document.getElementById('btn-avatar').onclick = function (e) {
      e.stopPropagation();
      closeMenus();
      var d = document.createElement('div'); d.className = 'menu'; d.id = 'avatar-menu';
      d.innerHTML = '<div style="padding:8px 14px;font-size:12px;color:#6B7789">' + esc(App.state.me.account) + ' · ' + esc(App.state.role ? App.state.role.label : '') + '</div><div style="border-top:1px solid #EDF0F5;margin:4px 0"></div>' +
        '<a data-m="pw">修改密码</a><a data-m="logout">退出登录</a>';
      var rect = document.getElementById('btn-avatar').getBoundingClientRect();
      d.style.top = '46px'; d.style.right = Math.max(12, (window.innerWidth - rect.right)) + 'px';
      document.body.appendChild(d);
      d.onclick = function (ev) {
        var m = ev.target.getAttribute('data-m'); if (!m) return;
        closeMenus();
        if (m === 'pw') viewChangePw(false);
        if (m === 'logout') App.logout();
      };
      document.addEventListener('mousedown', outsideClose);
    };
    App.refreshNotif();
    App.startSse();
  }
  function outsideClose(e) { if (!e.target.closest || (!e.target.closest('.menu') && !e.target.closest('.pop') && !e.target.closest('.searchpop') && !e.target.closest('#btn-avatar') && !e.target.closest('#btn-bell') && !e.target.closest('#btn-search'))) closeMenus(); }
  function closeMenus() {
    ['avatar-menu'].forEach(function (id) { var el = document.getElementById(id); if (el) el.parentNode.removeChild(el); });
    var pop = document.getElementById('notif-pop'); if (pop) pop.parentNode.removeChild(pop);
    var sp = document.getElementById('search-pop'); if (sp) sp.parentNode.removeChild(sp);
    document.removeEventListener('mousedown', outsideClose);
  }

  /* 通知 */
  App.refreshNotif = function () {
    API.get('/api/notifications').then(function (d) {
      App.state.notifUnread = d.unread;
      var dot = document.getElementById('notif-dot');
      if (dot) { if (d.unread > 0) { dot.textContent = d.unread > 99 ? '99+' : d.unread; dot.classList.remove('hidden'); } else dot.classList.add('hidden'); }
    }).catch(function () {});
  };
  App.openNotif = function (e) {
    if (e) e.stopPropagation();
    var old = document.getElementById('notif-pop');
    if (old) { old.parentNode.removeChild(old); return; }
    API.get('/api/notifications').then(function (d) {
      var pop = document.createElement('div'); pop.className = 'pop'; pop.id = 'notif-pop';
      var body = d.items.length ? d.items.map(function (n) {
        return '<div class="ntf ' + (n.read ? 'read' : '') + '" data-id="' + esc(n.id) + '" data-link="' + esc(n.link || '') + '"><span class="dot"></span><div class="txt">' + esc(n.text) + '<div class="at">' + UI.fmt(n.at) + '</div></div></div>';
      }).join('') : '<div class="empty">没有新通知</div>';
      pop.innerHTML = '<div class="pop-h">通知 <span class="sub" style="margin-left:6px">未读 ' + d.unread + '</span><button class="btn-link right" id="ntf-all">全部已读</button></div><div class="pop-b">' + body + '</div>';
      document.body.appendChild(pop);
      pop.querySelector('#ntf-all').onclick = function () { API.post('/api/notifications/read', { all: true }).then(function () { pop.parentNode.removeChild(pop); App.refreshNotif(); }); };
      pop.querySelectorAll('.ntf').forEach(function (el) {
        el.onclick = function () {
          var id = el.getAttribute('data-id'), link = el.getAttribute('data-link');
          API.post('/api/notifications/read', { id: id }).then(function () { App.refreshNotif(); });
          pop.parentNode.removeChild(pop);
          if (link) { if (link.indexOf('#/bugs?id=') === 0) { App.openBugDetail(link.slice('#/bugs?id='.length)); } else location.hash = link; }
        };
      });
    });
  };

  /* 全局搜索 */
  App.openSearch = function () {
    closeMenus();
    var sp = document.createElement('div'); sp.className = 'searchpop'; sp.id = 'search-pop';
    sp.innerHTML = '<input type="text" id="gs-input" placeholder="搜索需求 / BUG / 任务 / 用例（Ctrl+K）" autocomplete="off"><div class="res" id="gs-res"></div>';
    document.body.appendChild(sp);
    var input = document.getElementById('gs-input');
    var res = document.getElementById('gs-res');
    var flat = [];
    function render() {
      var html = '';
      flat = [];
      if (!d_requirements.length && !d_bugs.length && !d_tasks.length && !d_cases.length) {
        res.innerHTML = '<div class="empty">没有找到相关内容，换关键词试试</div>';
        return;
      }
      function group(title, arr, fmt, go) {
        if (!arr.length) return;
        html += '<div class="sgroup">' + title + '</div>';
        arr.forEach(function (x) { flat.push({ go: function () { closeMenus(); go(x); } }); html += '<div class="sitem" data-i="' + (flat.length - 1) + '">' + fmt(x) + '</div>'; });
      }
      group('需求', d_requirements, function (x) { return '<span class="code">' + esc(x.code) + '</span><span>' + esc(x.title) + '</span>' + UI.statusTag(x.status); }, function (x) { location.hash = '#/requirements?id=' + x.id; });
      group('BUG', d_bugs, function (x) { return '<span class="code">' + esc(x.code) + '</span><span>' + esc(x.title) + '</span>' + UI.sevTag(x.severity) + UI.statusTag(x.status); }, function (x) { App.openBugDetail(x.id); });
      group('任务', d_tasks, function (x) { return '<span>' + esc(x.title) + '</span><span class="sub">' + esc(x.start) + ' ~ ' + esc(x.end) + '</span>'; }, function (x) { location.hash = '#/gantt?task=' + x.id; });
      group('用例', d_cases, function (x) { return '<span class="code">' + esc(x.code) + '</span><span>' + esc(x.title) + '</span>' + UI.statusTag(x.status); }, function (x) { location.hash = '#/cases?id=' + x.id; });
      html += '<div class="sgroup">快捷动作</div>';
      [{ t: '新建BUG', p: 'bug.create', go: function () { App.openBugCreate(); } }, { t: '进入我的视角', p: null, go: function () { location.hash = '#/me'; } }, { t: '打开设置', p: '@settings', go: function () { if (App.canAny(['set.users', 'set.roles', 'set.fields', 'set.backup', 'set.audit'])) location.hash = '#/settings/users'; } }].forEach(function (a) {
        if (a.p === '@settings' && !App.canAny(['set.users', 'set.roles', 'set.fields', 'set.backup', 'set.audit'])) return;
        if (a.p && a.p !== '@settings' && !App.can(a.p)) return;
        flat.push({ go: a.go });
        html += '<div class="sitem" data-i="' + (flat.length - 1) + '">' + esc(a.t) + '</div>';
      });
      res.innerHTML = html;
      res.querySelectorAll('.sitem').forEach(function (el) { el.onclick = function () { flat[+el.getAttribute('data-i')].go(); }; });
    }
    var d_requirements = [], d_bugs = [], d_tasks = [], d_cases = [];
    var doSearch = UI.debounce(function () {
      var q = input.value.trim();
      if (!q) { res.innerHTML = ''; return; }
      API.get('/api/search', { q: q }).then(function (d) {
        d_requirements = d.requirements; d_bugs = d.bugs; d_tasks = d.tasks; d_cases = d.cases;
        render();
      }).catch(function () {});
    }, 200);
    input.oninput = doSearch;
    input.focus();
    sp.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeMenus();
      if (e.key === 'Enter') { if (flat[0]) flat[0].go(); }
    });
    document.addEventListener('mousedown', function (ev) { if (!ev.target.closest || !ev.target.closest('.searchpop')) closeMenus(); });
  };
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (App.state.me) App.openSearch(); }
  });

  /* ---------- 路由 ---------- */
  var VIEWS = {
    gantt: 'ViewGantt', requirements: 'ViewReq', bugs: 'ViewBugs', kanban: 'ViewKanban', cases: 'ViewCases',
    iterations: 'ViewIter', me: 'ViewMe', settings: 'ViewSettings'
  };
  App.route = function () {
    if (!App.state.me) return;
    var p = UI.parseHash();
    var key = p.path.split('/')[0] || App.defaultTab();
    var tab = TABS.filter(function (t) { return t.key === key; })[0];
    if (!tab || !tabAllowed(tab)) {
      if (key !== 'me') { UI.setHash(App.defaultTab(), {}, true); return; }
    }
    App.state.current = key;
    document.querySelectorAll('.tabs a').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-tab') === key); });
    var viewEl = document.getElementById('view');
    if (!viewEl) return;
    var viewName = VIEWS[key];
    var v = w[viewName];
    if (!v) { viewEl.innerHTML = UI.empty('页面不存在'); return; }
    viewEl.innerHTML = '<div class="loading">加载中…</div>';
    function paint() {
      if (App.state.current !== key) return;
      try { v.render(viewEl, p.query); } catch (e) { console.error(e); viewEl.innerHTML = UI.errorBox('页面加载失败，请重试'); }
    }
    if (w.Tax && !Tax.loaded) Tax.load(true).then(paint, paint); else paint();
  };
  App.onHashChange = function () { if (App.state.me) App.route(); };
  window.addEventListener('hashchange', App.onHashChange);
  w.addEventListener('resize', function () {
    if (App.state.current === 'gantt' && w.ViewGantt && ViewGantt.relayout) ViewGantt.relayout();
  });

  /* ---------- 会话事件 ---------- */
  App.onUnauth = function () {
    if (!App.state.me) return;
    App.state.me = null;
    var saved = location.hash;
    if (saved && saved !== '#/login') App.state.returnHash = saved;
    viewLogin('登录已失效，请重新登录');
  };
  App.onMustChange = function () { if (App.state.me) viewChangePw(true); };
  function clearNotifTimer() {}
  App.logout = function () {
    API.post('/api/auth/logout').then(function () { viewLogin('已退出登录'); }, function () { viewLogin('已退出登录'); });
  };

  /* ---------- 启动 ---------- */
  App.boot = function () {
    return API.get('/api/auth/me').then(function (d) {
      if (d.mustChange) { App.state.pendingLogin = true; viewChangePw(true); return; }
      App.state.me = d.user; App.state.role = d.role; App.state.perms = d.perms || [];
      return API.get('/api/meta').then(function (meta) {
        App.state.meta = meta;
        try { var saved = localStorage.getItem('qc_pid'); if (saved && meta.projects.some(function (p) { return p.id === saved; })) App.state.projectId = saved; } catch (e) {}
        renderShell();
        if (App.state.returnHash) { var h = App.state.returnHash; App.state.returnHash = null; location.hash = h; }
        else if (!location.hash || location.hash === '#/login' || location.hash === '#/') location.hash = '#/' + App.defaultTab();
        if (!location.hash) location.hash = '#/' + App.defaultTab();
        App.route();
      });
    }).catch(function (err) {
      if (err.code === 'UNAUTH') { viewLogin(); return; }
      if (err.code === 'MUST_CHANGE') return;
      viewLogin('无法连接服务：' + err.message);
    });
  };

  w.App = App;
  window.addEventListener('DOMContentLoaded', function () { App.boot(); });
})(window);
