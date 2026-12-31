/* 设置域：用户管理 / 角色与权限 / 字段与流程 / 数据与备份 / 操作日志 */
(function (w) {
  var esc = UI.esc;
  var ViewSettings = {};
  var TABS = [
    { key: 'users', label: '用户管理', perm: 'set.users' },
    { key: 'roles', label: '角色与权限', perm: 'set.roles' },
    { key: 'fields', label: '字段与流程', perm: 'set.fields' },
    { key: 'backup', label: '数据与备份', perm: 'set.backup' },
    { key: 'audit', label: '操作日志', perm: 'set.audit' }
  ];
  ViewSettings.render = function (el, q) {
    var tabs = TABS.filter(function (t) { return App.can(t.perm); });
    var cur = q.tab || tabs[0].key;
    if (!tabs.some(function (t) { return t.key === cur; })) cur = tabs[0].key;
    el.innerHTML = '<div class="page-head"><h1 class="h1">设置</h1></div>' +
      '<div class="tabs2">' + tabs.map(function (t) { return '<a class="' + (t.key === cur ? 'on' : '') + '" href="#/settings?tab=' + t.key + '">' + t.label + '</a>'; }).join('') + '</div>' +
      '<div id="set-body"></div>';
    var body = document.getElementById('set-body');
    if (cur === 'users') renderUsers(body);
    else if (cur === 'roles') renderRoles(body);
    else if (cur === 'fields') renderFields(body);
    else if (cur === 'backup') renderBackup(body);
    else if (cur === 'audit') renderAudit(body);
  };

  function opts(list, val) {
    return list.map(function (o) { return '<option value="' + esc(o.v) + '"' + (String(o.v) === String(val) ? ' selected' : '') + '>' + esc(o.t) + '</option>'; }).join('');
  }

  /* ================= 用户管理 ================= */
  function renderUsers(box) {
    var state = { users: [], roles: [], fRole: '', fStatus: '', kw: '' };
    box.innerHTML = '<div class="toolbar"><span class="sub">账号由管理员创建，成员首次登录必须修改初始密码</span><span class="right"></span></div><div id="usr-tbl">' + UI.skelRows(5) + '</div>';
    var tblBox = document.getElementById('usr-tbl');
    function load() {
      box.querySelector('.right').innerHTML = '<button class="btn" id="btn-imp">导入用户（CSV）</button><button class="btn btn-pri" id="btn-new">＋ 新建用户</button>';
      box.querySelector('#btn-new').onclick = openCreate;
      box.querySelector('#btn-imp').onclick = openImport;
      API.get('/api/users').then(function (d) {
        state.users = d.users; state.roles = d.roles;
        draw();
      }).catch(function (e) { if (e.code !== 'UNAUTH') tblBox.innerHTML = UI.errorBox(e.message, 'usr-retry'); bindRetry(); });
    }
    function bindRetry() { var b = tblBox.querySelector('[data-retry]'); if (b) b.onclick = function () { tblBox.innerHTML = UI.skelRows(5); load(); }; }
    function draw() {
      var list = state.users.filter(function (u) {
        if (state.fRole && u.roleKey !== state.fRole) return false;
        if (state.fStatus && u.status !== state.fStatus) return false;
        if (state.kw && (u.name + u.account + (u.email || '')).toLowerCase().indexOf(state.kw.toLowerCase()) < 0) return false;
        return true;
      });
      var activeAdmin = state.users.filter(function (u) { return u.status === 'active' && u.roleKey === 'admin'; }).length;
      var rows = list.map(function (u) {
        var isSelf = u.id === App.state.me.id;
        var lastAdmin = u.roleKey === 'admin' && u.status === 'active' && activeAdmin <= 1;
        var disToggle = isSelf || (lastAdmin && u.status === 'active');
        var tip = isSelf ? '不能停用自己' : (lastAdmin ? '系统必须保留至少一个启用中的管理员' : '');
        return '<tr>' +
          '<td><b>' + esc(u.name) + '</b>' + (u.email ? '<div class="sub">' + esc(u.email) + '</div>' : '') + '</td>' +
          '<td><span class="code">' + esc(u.account) + '</span></td>' +
          '<td>' + esc(u.roleLabel) + '</td>' +
          '<td>' + UI.statusTag(u.status === 'active' ? '启用' : '停用') + '</td>' +
          '<td class="sub">' + (u.lastLogin ? UI.fmt(u.lastLogin) + (u.lastIp ? ' · ' + esc(u.lastIp) : '') : '从未登录') + '</td>' +
          '<td class="acts">' +
          '<button class="btn-link" data-act="edit" data-id="' + u.id + '">编辑</button>' +
          '<button class="btn-link" data-act="reset" data-id="' + u.id + '">重置密码</button>' +
          '<button class="btn-link" data-act="toggle" data-id="' + u.id + '"' + (disToggle ? ' disabled style="opacity:.4;cursor:not-allowed" title="' + esc(tip) + '"' : '') + '>' + (u.status === 'active' ? '停用' : '启用') + '</button>' +
          '<button class="btn-link" data-act="del" data-id="' + u.id + '"' + (isSelf || lastAdmin ? ' disabled style="opacity:.4;cursor:not-allowed" title="' + esc(isSelf ? '不能删除自己' : '不能删除最后一个管理员') + '"' : '') + '>删除</button>' +
          '</td></tr>';
      }).join('');
      tblBox.innerHTML =
        '<div class="filters">' +
        '<select id="fu-role">' + opts([{ v: '', t: '全部角色' }].concat(state.roles.map(function (r) { return { v: r.key, t: r.label }; })), state.fRole) + '</select>' +
        '<select id="fu-status">' + opts([{ v: '', t: '全部状态' }, { v: 'active', t: '启用' }, { v: 'disabled', t: '停用' }], state.fStatus) + '</select>' +
        '<input type="text" id="fu-kw" placeholder="按姓名 / 账号 / 邮箱搜索" value="' + esc(state.kw) + '" style="width:220px">' +
        '<button class="btn btn-sm" id="fu-reset">重置</button><span class="sub right">共 ' + list.length + ' 个账号（全部 ' + state.users.length + '）</span></div>' +
        '<div class="card" style="overflow:auto">' +
        (list.length ? '<table class="tbl"><thead><tr><th>姓名</th><th>账号</th><th>角色</th><th>状态</th><th>最后登录</th><th style="width:230px">操作</th></tr></thead><tbody>' + rows + '</tbody></table>'
          : (state.users.length ? UI.empty('没有符合条件的用户', '<button class="btn btn-sm" id="fu-clear">清除筛选</button>') : UI.empty('还没有用户'))) +
        '</div>';
      var fs = function (id, fn) { var e = document.getElementById(id); if (e) e.onchange = fn; };
      fs('fu-role', function () { state.fRole = this.value; draw(); });
      fs('fu-status', function () { state.fStatus = this.value; draw(); });
      var kw = document.getElementById('fu-kw');
      if (kw) kw.oninput = UI.debounce(function () { state.kw = this.value.trim(); draw(); var k = document.getElementById('fu-kw'); if (k) { k.focus(); k.setSelectionRange(k.value.length, k.value.length); } }, 300);
      document.getElementById('fu-reset').onclick = function () { state.fRole = ''; state.fStatus = ''; state.kw = ''; draw(); };
      var cl = document.getElementById('fu-clear'); if (cl) cl.onclick = function () { state.fRole = ''; state.fStatus = ''; state.kw = ''; draw(); };
      tblBox.querySelectorAll('[data-act]').forEach(function (b) {
        b.onclick = function () {
          if (b.disabled) return;
          var u = state.users.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
          var act = b.getAttribute('data-act');
          if (act === 'edit') openEdit(u);
          if (act === 'reset') doReset(u);
          if (act === 'toggle') doToggle(u);
          if (act === 'del') doDelete(u);
        };
      });
    }
    function roleOptions(sel) { return state.roles.map(function (r) { return { v: r.key, t: r.label }; }); }
    function showPasswordModal(user, pw, title) {
      UI.modal({
        title: title || '创建成功 · 初始密码只显示一次', width: 520, okText: '我已保存，完成', cancelText: '关闭',
        body: '<div class="banner warn">初始密码只在此处显示一次，请复制后线下告知本人。系统不保存明文，关闭后无法再次查看。</div>' +
          '<div class="kv" style="margin-bottom:8px"><div class="k">姓名</div><div>' + esc(user.name) + '</div><div class="k">账号</div><div><b>' + esc(user.account) + '</b></div><div class="k">角色</div><div>' + esc(user.roleLabel || '') + '</div></div>' +
          '<div class="pw-show"><div class="sub">初始密码</div><div class="pw" id="pw-val">' + esc(pw) + '</div></div>' +
          '<div class="row" style="justify-content:center;gap:8px"><button class="btn btn-sm" id="pw-copy">复制账号与密码</button></div>' +
          '<div class="sub" style="margin-top:10px">首次登录必须修改密码；该密码不写入操作日志。</div>',
        onOk: function () { return true; },
        onOpen: function (m) {
          m.querySelector('#pw-copy').onclick = function () { UI.copyText('账号：' + user.account + '  初始密码：' + pw); };
        }
      });
    }
    function openCreate() {
      var m = UI.modal({
        title: '新建用户', width: 520, okText: '创建用户',
        body: '<div class="field"><label><i>*</i>姓名</label><input type="text" id="nu-name" maxlength="30" placeholder="界面显示名"></div>' +
          '<div class="grid2"><div class="field"><label><i>*</i>账号</label><input type="text" id="nu-acc" maxlength="20" placeholder="2–20 位字母开头字母数字，如 zhangsan"><div class="errmsg" id="nu-acc-e"></div></div>' +
          '<div class="field"><label><i>*</i>角色</label><select id="nu-role">' + opts(roleOptions(), 'member') + '</select></div></div>' +
          '<div class="field"><label>邮箱（可选）</label><input type="email" id="nu-email" maxlength="80" placeholder="仅作记录，不发邮件"></div>' +
          '<div class="field"><label class="row" style="gap:6px"><input type="checkbox" id="nu-must" checked> 要求首次登录后修改密码（推荐）</label></div>' +
          '<div class="banner">创建后系统生成 12 位随机初始密码，只在创建完成页显示一次。</div>',
        onOk: function (mask) {
          var name = mask.querySelector('#nu-name').value.trim(), acc = mask.querySelector('#nu-acc').value.trim(), role = mask.querySelector('#nu-role').value, email = mask.querySelector('#nu-email').value.trim();
          if (!name) { UI.toast('请填写姓名', 'err'); return false; }
          return API.post('/api/users', { name: name, account: acc, roleKey: role, email: email, mustChange: mask.querySelector('#nu-must').checked }).then(function (d) {
            UI.toast('用户已创建', 'ok');
            load();
            setTimeout(function () { showPasswordModal({ name: d.user.name, account: d.user.account, roleLabel: (state.roles.filter(function (r) { return r.key === d.user.roleKey; })[0] || {}).label }, d.initialPassword); }, 50);
          }, function (err) { UI.toast(err.message, 'err'); return false; });
        }
      });
      void m;
    }
    function openEdit(u) {
      var isSelf = u.id === App.state.me.id;
      UI.modal({
        title: '编辑用户', width: 520, okText: '保存',
        body: '<div class="field"><label>账号</label><input type="text" value="' + esc(u.account) + '" disabled><div class="sub" style="margin-top:3px">账号创建后不可修改</div></div>' +
          '<div class="field"><label><i>*</i>姓名</label><input type="text" id="eu-name" maxlength="30" value="' + esc(u.name) + '"></div>' +
          '<div class="grid2"><div class="field"><label><i>*</i>角色</label><select id="eu-role"' + (isSelf ? ' disabled title="不能修改自己的角色"' : '') + '>' + opts(roleOptions(), u.roleKey) + '</select>' + (isSelf ? '<div class="sub">不能修改自己的角色</div>' : '') + '</div>' +
          '<div class="field"><label>邮箱</label><input type="email" id="eu-email" maxlength="80" value="' + esc(u.email || '') + '"></div></div>',
        onOk: function (mask) {
          return API.put('/api/users/' + u.id, { name: mask.querySelector('#eu-name').value.trim(), email: mask.querySelector('#eu-email').value.trim(), roleKey: mask.querySelector('#eu-role').value }).then(function () {
            UI.toast('已保存', 'ok'); load();
          }, function (err) { UI.toast(err.message, 'err'); return false; });
        }
      });
    }
    function doReset(u) {
      UI.confirm({
        title: '重置密码', okText: '重置密码', danger: true,
        html: '将为 <b>' + esc(u.name) + '（' + esc(u.account) + '）</b> 生成新的初始密码。<br>该账号将<b>立即退出登录</b>，下次登录必须修改密码。<br>新密码只显示一次，请复制后线下告知。',
        onOk: function () {
          return API.post('/api/users/' + u.id + '/reset-password').then(function (d) {
            UI.toast('密码已重置', 'ok'); load();
            setTimeout(function () { showPasswordModal({ name: d.user.name, account: d.user.account, roleLabel: (state.roles.filter(function (r) { return r.key === d.user.roleKey; })[0] || {}).label }, d.initialPassword, '密码已重置 · 新密码只显示一次'); }, 50);
          });
        }
      });
    }
    function doToggle(u) {
      var disable = u.status === 'active';
      UI.confirm({
        title: disable ? '停用用户' : '启用用户', okText: disable ? '停用账号' : '启用账号', danger: disable,
        html: disable ? '停用后 <b>' + esc(u.name) + '（' + esc(u.account) + '）</b> 不能登录，<b>已有会话立即失效</b>，不再出现在「指派给」候选中；历史记录保留，可随时启用。'
          : '启用后 <b>' + esc(u.name) + '</b> 可以重新登录，角色仍为「' + esc(u.roleLabel) + '」。',
        onOk: function () { return API.post('/api/users/' + u.id + '/toggle').then(function () { UI.toast(disable ? '已停用' : '已启用', 'ok'); load(); }); }
      });
    }
    function doDelete(u) {
      UI.confirm({
        title: '删除用户', okText: '删除账号', danger: true,
        html: '将删除账号 <b>' + esc(u.name) + '（' + esc(u.account) + '）</b>，删除后不可恢复。<br>仅从未创建或修改过任何业务数据的账号可以删除；其他账号只能停用。',
        onOk: function () { return API.del('/api/users/' + u.id).then(function () { UI.toast('已删除', 'ok'); load(); }); }
      });
    }
    function openImport() {
      var m = UI.modal({
        title: '导入用户（CSV）', width: 620, okText: '校验并预览',
        body: '<div class="sub" style="margin-bottom:6px">每行一个用户，列顺序：姓名,账号,角色,邮箱（可选）。角色可写角色名或代号。不覆盖已有账号。</div>' +
          '<textarea id="imp-csv" rows="6" placeholder="张三,zhangsan,成员,zhangsan@example.com&#10;李四,lisi,测试"></textarea>' +
          '<div id="imp-prev" style="margin-top:10px"></div>',
        onOk: function (mask) {
          var csv = mask.querySelector('#imp-csv').value;
          if (!csv.trim()) { UI.toast('请粘贴 CSV 内容', 'err'); return false; }
          return API.post('/api/users/import/preview', { csv: csv }).then(function (d) {
            var rowsHtml = d.rows.map(function (r) {
              return '<tr><td>' + r.line + '</td><td>' + esc(r.name) + '</td><td>' + esc(r.account) + '</td><td>' + esc(r.roleLabel) + '</td><td>' + (r.ok ? '<span class="tag green">新增</span>' : '<span class="tag red">跳过</span> <span class="sub">' + esc(r.reason) + '</span>') + '</td></tr>';
            }).join('');
            mask.querySelector('#imp-prev').innerHTML = '<div class="banner">将新增 <b>' + d.addCount + '</b> 个，跳过 <b>' + d.skipCount + '</b> 个</div>' +
              '<table class="tbl"><thead><tr><th>行</th><th>姓名</th><th>账号</th><th>角色</th><th>结果</th></tr></thead><tbody>' + rowsHtml + '</tbody></table>';
            var okBtn = mask.querySelector('[data-x="ok"]');
            if (d.addCount > 0) {
              okBtn.textContent = '确认导入 ' + d.addCount + ' 个';
              okBtn.onclick = function () {
                okBtn.disabled = true;
                API.post('/api/users/import/commit', { rows: d.rows }).then(function (res) {
                  UI.toast('已导入 ' + res.created.length + ' 个账号', 'ok');
                  mask.querySelector('.modal-b').innerHTML = '<div class="banner">已导入 ' + res.created.length + ' 个，跳过 ' + res.failed.length + ' 个。初始密码只显示一次，请复制后逐个线下告知。</div>' +
                    '<table class="tbl"><thead><tr><th>姓名</th><th>账号</th><th>角色</th><th>初始密码</th></tr></thead><tbody>' + res.created.map(function (c) { return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.account) + '</td><td>' + esc(c.roleLabel) + '</td><td><b style="font-family:Consolas,monospace">' + esc(c.initialPassword) + '</b></td></tr>'; }).join('') + '</tbody></table>' +
                    '<div class="row" style="margin-top:8px"><button class="btn btn-sm" id="imp-copy">复制全部账号与初始密码</button></div>';
                  mask.querySelector('#imp-copy').onclick = function () { UI.copyText(res.created.map(function (c) { return c.name + ' ' + c.account + ' ' + c.initialPassword; }).join('\n')); };
                  okBtn.textContent = '完成'; okBtn.disabled = false; okBtn.onclick = function () { mask.querySelector('.close-x').click(); load(); };
                }, function (err) { UI.toast(err.message, 'err'); okBtn.disabled = false; });
              };
            } else { okBtn.disabled = true; }
            return false;
          }, function (err) { UI.toast(err.message, 'err'); return false; });
        }
      });
      void m;
    }
    load();
  }

  /* ================= 角色与权限 ================= */
  function renderRoles(box) {
    var st = { roles: [], perms: [], scopes: [], sel: 'manager', draft: null, saving: false };
    box.innerHTML = UI.skelRows(6);
    API.get('/api/roles').then(function (d) {
      st.roles = d.roles; st.perms = d.perms; st.scopes = d.scopes; st.maxCustom = d.maxCustom; st.customCount = d.customCount;
      if (!st.roles.some(function (r) { return r.key === st.sel; })) st.sel = st.roles[0].key;
      draw();
    }).catch(function (e) { if (e.code !== 'UNAUTH') box.innerHTML = UI.errorBox(e.message); });
    function current() { return st.roles.filter(function (r) { return r.key === st.sel; })[0]; }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    function dirty(r) {
      if (!st.draft) return false;
      if (st.draft.scope !== r.scope) return true;
      var a = st.draft.perms.slice().sort(), b = r.perms.slice().sort();
      return a.join(',') !== b.join(',');
    }
    function draw() {
      var r = current();
      if (!st.draft || st.draft.key !== r.key) st.draft = { key: r.key, perms: r.perms.slice(), scope: r.scope };
      var custom = st.roles.filter(function (x) { return x.custom; });
      var isDirty = dirty(r);
      var left = '<div class="roles"><div class="sub" style="margin-bottom:6px">角色（' + st.roles.length + '）</div>' +
        st.roles.map(function (x) {
          return '<div class="role-item ' + (x.key === st.sel ? 'on' : '') + '" data-r="' + x.key + '"><div class="rn">' + esc(x.label) +
            (x.fixed ? '<span class="tag gray">内置·固定</span>' : (x.custom ? '<span class="tag blue">自定义</span>' : '<span class="tag blue2">内置</span>')) +
            (x.adjusted ? '<span class="tag orange">已调整</span>' : '') + '</div><div class="rm">' + x.userCount + ' 人 · ' + x.perms.length + '/24 权限点</div></div>';
        }).join('') +
        '<button class="btn" id="btn-new-role" style="width:100%;justify-content:center"' + (st.customCount >= st.maxCustom ? ' disabled title="自定义角色最多 10 个"' : '') + '>＋ 新建自定义角色</button>' +
        '<div class="sub" style="margin-top:6px">自定义角色 ' + st.customCount + ' / ' + st.maxCustom + '</div></div>';
      var mods = [];
      st.perms.forEach(function (p) { if (mods.indexOf(p.module) < 0) mods.push(p.module); });
      var rows = '';
      mods.forEach(function (mod) {
        rows += '<tr><td class="mod" colspan="3">' + esc(mod) + '</td></tr>';
        st.perms.filter(function (p) { return p.module === mod; }).forEach(function (p) {
          var checked = st.draft.perms.indexOf(p.key) >= 0;
          rows += '<tr><td style="width:34px"><input type="checkbox" data-p="' + p.key + '"' + (checked ? ' checked' : '') + (r.fixed ? ' disabled' : '') + '></td><td style="width:170px">' + esc(p.name) + '</td><td class="sub">' + esc(p.desc) + '</td></tr>';
        });
      });
      var scopeSel = '<select id="role-scope"' + (r.fixed ? ' disabled' : '') + '>' + st.scopes.map(function (s) { return '<option value="' + s.key + '"' + (s.key === st.draft.scope ? ' selected' : '') + '>' + esc(s.label) + ' — ' + esc(s.desc) + '</option>'; }).join('') + '</select>';
      var right = '<div class="card" style="flex:1;min-width:0">' +
        '<div class="pad" style="border-bottom:1px solid var(--line)">' +
        '<div class="row"><b style="font-size:15px;color:var(--pri)">' + esc(r.label) + '</b>' +
        (r.fixed ? '<span class="tag gray">内置 · 权限固定</span>' : (r.custom ? '<span class="tag blue">自定义</span>' : '<span class="tag blue2">内置</span>')) +
        (r.adjusted ? '<span class="tag orange">已调整</span>' : '') +
        '<span class="right sub">已选权限点 <b id="perm-count">' + st.draft.perms.length + '</b> / ' + st.perms.length + '</span></div>' +
        '<div class="row" style="margin-top:8px"><span class="sub" style="width:64px">数据范围</span>' + scopeSel + '<span class="sub">' + esc(r.desc || '') + '</span></div>' +
        (r.fixed ? '<div class="banner" style="margin:10px 0 0">管理员角色权限固定，不可修改、不可删除、不可复制；用于管理用户与角色。</div>' : '') +
        '</div>' +
        '<div style="max-height:calc(100vh - 330px);overflow:auto;padding:0 4px 4px"><table class="ptbl"><thead><tr><th></th><th>权限点</th><th>说明</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        (r.fixed ? '' : '<div class="pad" style="border-top:1px solid var(--line);display:flex;gap:8px;align-items:center">' +
          (r.custom ? '<button class="btn btn-danger btn-sm" id="btn-del-role">删除角色</button>' : '<button class="btn btn-sm" id="btn-reset-role">恢复默认</button>') +
          '<span class="right"></span><button class="btn" id="btn-save-role" disabled>保存权限</button></div>') +
        '</div>';
      var savebar = isDirty ? '<div class="savebar" style="border-radius:0 0 8px 8px">有未保存的改动：<b>' + (st.draft.perms.length - r.perms.length >= 0 ? '+' : '') + (st.draft.perms.length - r.perms.length) + '</b> 个权限点，数据范围「' + esc((st.scopes.filter(function (s) { return s.key === st.draft.scope; })[0] || {}).label) + '」<span class="right"></span><button class="btn btn-sm" id="btn-discard">放弃改动</button><button class="btn btn-pri btn-sm" id="btn-save-role2">保存权限</button></div>' : '';
      box.innerHTML = '<div class="two">' + left + '<div class="rpwrap" style="flex:1;min-width:0">' + right + savebar + '</div></div>';
      box.querySelectorAll('.role-item').forEach(function (el) {
        el.onclick = function () {
          var key = el.getAttribute('data-r');
          if (key === st.sel) return;
          if (dirty(current())) { UI.confirm({ title: '放弃未保存的改动？', text: '当前角色有未保存的权限改动，切换后将丢失。', okText: '放弃并切换', danger: true, onOk: function () { st.sel = key; st.draft = null; draw(); } }); return; }
          st.sel = key; st.draft = null; draw();
        };
      });
      var nr = box.querySelector('#btn-new-role'); if (nr && !nr.disabled) nr.onclick = openNewRole;
      box.querySelectorAll('input[data-p]').forEach(function (cb) {
        cb.onchange = function () {
          var k = cb.getAttribute('data-p');
          if (cb.checked) { if (st.draft.perms.indexOf(k) < 0) st.draft.perms.push(k); }
          else st.draft.perms = st.draft.perms.filter(function (x) { return x !== k; });
          var keepScroll = box.querySelector('.ptbl').parentNode.scrollTop;
          draw();
          box.querySelector('.ptbl').parentNode.scrollTop = keepScroll;
        };
      });
      var sc = box.querySelector('#role-scope'); if (sc) sc.onchange = function () { st.draft.scope = sc.value; draw(); };
      var reset = box.querySelector('#btn-reset-role');
      if (reset) reset.onclick = function () {
        UI.confirm({ title: '恢复默认权限', text: '将把「' + r.label + '」的权限点与数据范围恢复为系统默认配置。已登录成员下一次请求即按默认权限判断。', okText: '恢复默认', danger: true, onOk: function () { return API.post('/api/roles/' + r.key + '/reset').then(function () { UI.toast('已恢复默认', 'ok'); reload(); }); } });
      };
      var del = box.querySelector('#btn-del-role');
      if (del) del.onclick = function () {
        if (r.userCount > 0) { UI.toast('该角色还有 ' + r.userCount + ' 名成员在用，不能删除', 'err'); return; }
        UI.confirm({ title: '删除自定义角色', text: '将删除角色「' + r.label + '」，删除后不可恢复。', okText: '删除角色', danger: true, onOk: function () { return API.del('/api/roles/' + r.key).then(function () { UI.toast('已删除', 'ok'); st.sel = 'manager'; reload(); }); } });
      };
      var discard = box.querySelector('#btn-discard'); if (discard) discard.onclick = function () { st.draft = null; draw(); };
      var save = function () {
        if (st.saving) return;
        st.saving = true;
        var btns = box.querySelectorAll('#btn-save-role,#btn-save-role2');
        btns.forEach(function (b) { b.disabled = true; b.textContent = '保存中…'; });
        API.put('/api/roles/' + r.key, { perms: st.draft.perms, scope: st.draft.scope }).then(function (d) {
          st.saving = false; UI.toast('权限已保存，下一次请求即生效', 'ok');
          var idx = st.roles.map(function (x) { return x.key; }).indexOf(r.key);
          st.roles[idx] = d.role; st.draft = null; draw();
        }).catch(function (e) { st.saving = false; UI.toast(e.message, 'err'); draw(); });
      };
      var s1 = box.querySelector('#btn-save-role'); if (s1) { if (isDirty) s1.disabled = false; s1.onclick = save; }
      var s2 = box.querySelector('#btn-save-role2'); if (s2) s2.onclick = save;
    }
    function reload() {
      API.get('/api/roles').then(function (d) { st.roles = d.roles; st.perms = d.perms; st.scopes = d.scopes; st.customCount = d.customCount; st.draft = null; draw(); });
    }
    function openNewRole() {
      UI.modal({
        title: '新建自定义角色', width: 520, okText: '创建角色',
        body: '<div class="field"><label><i>*</i>角色名称</label><input type="text" id="nr-name" maxlength="12" placeholder="最长 12 个字，创建后不可改名"><div class="errmsg" id="nr-name-e"></div></div>' +
          '<div class="field"><label>初始权限</label><select id="nr-from">' + opts([{ v: '', t: '从空白开始' }].concat(st.roles.filter(function (r) { return r.key !== 'admin'; }).map(function (r) { return { v: r.key, t: '复制「' + r.label + '」（' + r.perms.length + ' 个权限点）' }; })), '') + '</select></div>' +
          '<div class="field"><label>数据范围</label><select id="nr-scope">' + st.scopes.map(function (s) { return '<option value="' + s.key + '">' + esc(s.label) + ' — ' + esc(s.desc) + '</option>'; }).join('') + '</select></div>' +
          '<div class="banner">自定义角色最多 10 个；创建后不可改名，有成员在用时不能删除。</div>',
        onOk: function (mask) {
          var label = mask.querySelector('#nr-name').value.trim();
          if (!label) { UI.toast('请填写角色名称', 'err'); return false; }
          return API.post('/api/roles', { label: label, copyFrom: mask.querySelector('#nr-from').value, scope: mask.querySelector('#nr-scope').value }).then(function (d) {
            UI.toast('角色已创建，可继续勾选权限点', 'ok');
            st.sel = d.role.key; st.draft = null;
            API.get('/api/roles').then(function (x) { st.roles = x.roles; st.customCount = x.customCount; draw(); });
          }, function (err) { UI.toast(err.message, 'err'); return false; });
        }
      });
    }
  }

  /* ================= 字段与流程（只读） ================= */
  function renderFields(box) {
    box.innerHTML = UI.skelRows(4);
    API.get('/api/fields').then(function (d) {
      var flowTbl = function (rows, head) {
        return '<table class="tbl"><thead><tr><th>当前状态</th><th>操作</th><th>结果状态</th><th>谁可操作</th>' + (head ? '<th>必填</th>' : '') + '</tr></thead><tbody>' +
          rows.map(function (f) { return '<tr><td>' + UI.statusTag(f.from) + '</td><td>' + esc(f.op) + '</td><td>' + UI.statusTag(f.to) + '</td><td>' + esc(f.who) + '</td>' + (head ? '<td class="sub">' + esc(f.required || '—') + '</td>' : '') + '</tr>'; }).join('') + '</tbody></table>';
      };
      box.innerHTML = '<div class="banner"><span class="tag blue2">只读</span> 字段与流程在本版为只读说明，界面上不提供任何编辑入口；如需调整请联系研发评估。</div>' +
        '<div class="card" style="margin-bottom:12px"><div class="pad" style="border-bottom:1px solid var(--line);font-weight:600;color:var(--pri)">BUG状态流转 <span class="sub" style="font-weight:400">（5 个状态，单向流转；关闭必须带解决结果）</span></div>' + flowTbl(d.bugFlows, true) + '</div>' +
        '<div class="card" style="margin-bottom:12px"><div class="pad" style="border-bottom:1px solid var(--line);font-weight:600;color:var(--pri)">需求状态流转 <span class="sub" style="font-weight:400">（草稿 / 待评审 / 已确认 / 实现中 / 已上线 + 已关闭）</span></div>' +
        '<table class="tbl"><thead><tr><th>当前状态</th><th>操作</th><th>结果状态</th><th>谁可操作</th></tr></thead><tbody>' + d.reqFlows.map(function (f) { return '<tr><td>' + esc(f.from) + '</td><td>' + esc(f.op) + '</td><td>' + esc(f.to) + '</td><td>' + esc(f.who) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
        '<div class="two"><div class="card" style="flex:1"><div class="pad" style="border-bottom:1px solid var(--line);font-weight:600;color:var(--pri)">关闭结果选项</div><div class="pad">' +
        '<div class="sub" style="margin-bottom:6px">关闭 / 验证通过可选</div><div class="row">' + d.resolutions.map(function (x) { return '<span class="tag blue2">' + esc(x) + '</span>'; }).join('') + '</div>' +
        '<div class="sub" style="margin:10px 0 6px">待分诊直接关闭仅可选</div><div class="row">' + d.directCloseResolutions.map(function (x) { return '<span class="tag gray">' + esc(x) + '</span>'; }).join('') + '</div></div></div>' +
        '<div class="card" style="flex:1"><div class="pad" style="border-bottom:1px solid var(--line);font-weight:600;color:var(--pri)">自定义字段 <span class="tag gray right">本版不开放</span></div><div class="pad sub">' + esc(d.customFields) + '</div></div></div>';
    }).catch(function (e) { if (e.code !== 'UNAUTH') box.innerHTML = UI.errorBox(e.message); });
  }

  /* ================= 数据与备份 ================= */
  function renderBackup(box) {
    function load() {
      box.innerHTML = UI.skelRows(4);
      API.get('/api/backups').then(function (d) { draw(d.backups); }).catch(function (e) { if (e.code !== 'UNAUTH') box.innerHTML = UI.errorBox(e.message); });
    }
    function sizeFmt(n) { return n > 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n > 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B'); }
    function draw(backups) {
      box.innerHTML = '<div class="toolbar"><span class="sub">备份保存在部署机 data/backups/ 目录，为 ZIP 归档（内含 bundle.json 与 attachments/ 附件），包含账号、角色、全部项目数据、审计日志与附件</span><span class="right"></span>' +
        '<button class="btn" id="bk-export">导出全部数据（ZIP）</button><button class="btn btn-pri" id="bk-new">立即备份</button></div>' +
        '<div class="card">' + (backups.length ? '<table class="tbl"><thead><tr><th>文件</th><th>大小</th><th>时间</th><th>操作人</th><th style="width:140px">操作</th></tr></thead><tbody>' +
          backups.map(function (b) {
            return '<tr><td><b>' + esc(b.file) + '</b>' + (b.note ? '<div class="sub">' + esc(b.note) + '</div>' : '') + (b.attachments ? '<div class="sub">含附件 ' + b.attachments + ' 个</div>' : '') + '</td><td>' + sizeFmt(b.size) + '</td><td>' + UI.fmt(b.at) + '</td><td>' + esc(b.by || '') + '</td>' +
              '<td class="acts"><button class="btn-link" data-dl="' + esc(b.id) + '">下载</button><button class="btn-link" data-restore="' + esc(b.id) + '" style="color:var(--red)">恢复</button></td></tr>';
          }).join('') + '</tbody></table>' : UI.empty('还没有备份，立即备份', '<button class="btn btn-pri btn-sm" id="bk-new2">立即备份</button>')) + '</div>';
      var bn = document.getElementById('bk-new') || document.getElementById('bk-new2');
      if (bn) bn.onclick = function () {
        bn.disabled = true; bn.textContent = '备份中…';
        API.post('/api/backups', {}).then(function () { UI.toast('备份已创建', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); load(); });
      };
      document.getElementById('bk-export').onclick = function () { API.download('/api/export/all'); };
      box.querySelectorAll('[data-dl]').forEach(function (b) { b.onclick = function () { API.download('/api/backups/' + b.getAttribute('data-dl') + '/download'); }; });
      box.querySelectorAll('[data-restore]').forEach(function (b) {
        b.onclick = function () {
          var bk = backups.filter(function (x) { return x.id === b.getAttribute('data-restore'); })[0];
          UI.modal({
            title: '恢复数据备份', width: 520, okText: '恢复备份', danger: true,
            body: '<div class="banner err">恢复会用备份内容覆盖当前全部数据（账号、角色、需求、BUG、任务、用例、日志与附件）。建议先执行一次「立即备份」。</div>' +
              '<div class="kv"><div class="k">备份文件</div><div>' + esc(bk.file) + '</div><div class="k">备份时间</div><div>' + UI.fmt(bk.at) + '</div><div class="k">操作人</div><div>' + esc(bk.by) + '</div></div>' +
              '<div class="field" style="margin-top:12px"><label><i>*</i>请输入「恢复」二字确认</label><input type="text" id="rs-confirm" placeholder="恢复" autocomplete="off"></div>',
            onOk: function (mask) {
              if (mask.querySelector('#rs-confirm').value.trim() !== '恢复') { UI.toast('请输入「恢复」二字确认', 'err'); return false; }
              return API.post('/api/backups/' + bk.id + '/restore', { confirm: '恢复' }).then(function () {
                UI.toast('已恢复到 ' + UI.fmt(bk.at) + ' 的数据', 'ok');
                setTimeout(function () { location.reload(); }, 800);
              }, function (e) { UI.toast(e.message + '（已中止，数据未改动）', 'err'); return false; });
            }
          });
        };
      });
    }
    load();
  }

  /* ================= 操作日志 ================= */
  function renderAudit(box) {
    var st = { type: '', from: '', to: '', kw: '', page: 1, size: 20 };
    function load() {
      box.innerHTML = '<div class="card"><div class="pad">' + UI.skelRows(6) + '</div></div>';
      API.get('/api/audit', st).then(draw).catch(function (e) { if (e.code !== 'UNAUTH') box.innerHTML = UI.errorBox(e.message, 'au-retry'); var b = box.querySelector('[data-retry]'); if (b) b.onclick = load; });
    }
    function draw(d) {
      var typeLabel = { auth: '登录', perm: '权限变更', data: '数据变更', setting: '设置' };
      var pages = Math.max(1, Math.ceil(d.total / d.size));
      box.innerHTML = '<div class="filters">' +
        '<select id="au-type">' + opts([{ v: '', t: '全部类型' }, { v: 'auth', t: '登录' }, { v: 'perm', t: '权限变更' }, { v: 'data', t: '数据变更' }, { v: 'setting', t: '设置' }], st.type) + '</select>' +
        '<input type="date" id="au-from" value="' + esc(st.from) + '"> <span class="sub">至</span> <input type="date" id="au-to" value="' + esc(st.to) + '">' +
        '<input type="text" id="au-kw" placeholder="按操作人 / 内容搜索" value="' + esc(st.kw) + '" style="width:200px">' +
        '<button class="btn btn-sm" id="au-search">查询</button><button class="btn btn-sm" id="au-reset">重置</button><button class="btn btn-sm" id="au-export">导出 CSV</button><span class="sub right">共 ' + d.total + ' 条，不可编辑删除，保留 ≥ 180 天</span></div>' +
        '<div class="card">' + (d.items.length ? '<table class="tbl"><thead><tr><th style="width:140px">时间</th><th style="width:110px">操作人</th><th style="width:90px">类型</th><th>内容</th><th style="width:120px">IP</th></tr></thead><tbody>' +
          d.items.map(function (l) {
            return '<tr><td class="sub">' + UI.fmt(l.at) + '</td><td>' + esc(l.actorName || '系统') + '</td><td><span class="tag ' + (l.type === 'auth' ? 'blue' : l.type === 'perm' ? 'orange' : l.type === 'setting' ? 'purple' : 'gray') + '">' + (typeLabel[l.type] || l.type) + '</span></td>' +
              '<td>' + esc(l.action) + (l.detail ? ' <span class="sub">· ' + esc(l.detail) + '</span>' : '') + '</td><td class="sub">' + esc(l.ip || '—') + '</td></tr>';
          }).join('') + '</tbody></table>' + '<div class="pager">第 ' + d.page + ' / ' + pages + ' 页 · 共 ' + d.total + ' 条 <button class="btn btn-sm" id="au-prev"' + (d.page <= 1 ? ' disabled' : '') + '>上一页</button><button class="btn btn-sm" id="au-next"' + (d.page >= pages ? ' disabled' : '') + '>下一页</button></div>'
          : UI.empty('暂无操作记录')) + '</div>';
      document.getElementById('au-type').onchange = function () { st.type = this.value; st.page = 1; load(); };
      document.getElementById('au-from').onchange = function () { st.from = this.value; st.page = 1; load(); };
      document.getElementById('au-to').onchange = function () { st.to = this.value; st.page = 1; load(); };
      var auKw = document.getElementById('au-kw');
      var auSearch = function () { st.kw = auKw.value.trim(); st.page = 1; load(); };
      auKw.onkeydown = function (e) { if (e.key === 'Enter') auSearch(); };
      document.getElementById('au-search').onclick = auSearch;
      document.getElementById('au-reset').onclick = function () { st = { type: '', from: '', to: '', kw: '', page: 1, size: 20 }; load(); };
      document.getElementById('au-export').onclick = function () { API.download('/api/audit/export', { type: st.type, from: st.from, to: st.to, kw: st.kw }); };
      var pv = document.getElementById('au-prev'), nx = document.getElementById('au-next');
      if (pv) pv.onclick = function () { st.page--; load(); };
      if (nx) nx.onclick = function () { st.page++; load(); };
    }
    load();
  }

  w.ViewSettings = ViewSettings;
})(window);
