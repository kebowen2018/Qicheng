/* BUG列表 / 看板 / 详情 / 新建关闭；测试用例与执行 */
(function (w) {
  var esc = UI.esc;
  function users() { return (App.state.meta.users || []).filter(function (u) { return u.status === 'active'; }); }
  function userOpts(sel, emptyLabel) {
    return '<option value="">' + esc(emptyLabel || '未指派') + '</option>' + users().map(function (u) { return '<option value="' + u.id + '"' + (u.id === sel ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('');
  }
  function readFileB64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve({ name: file.name, size: file.size, data: r.result }); };
      r.onerror = function () { reject(new Error('读取附件失败')); };
      r.readAsDataURL(file);
    });
  }

  /* ================= BUG列表 ================= */
  var ViewBugs = { lastQuery: null };
  ViewBugs.render = function (el, q) {
    ViewBugs.lastQuery = q;
    var st = {
      status: q.status || '', severity: q.severity || '', assigneeId: q.assigneeId || '', kw: q.kw || '',
      open: q.open || '', overdue: q.overdue || '', major: q.major || '', taskId: q.taskId || '', reqId: q.reqId || '', creatorId: q.creatorId || '',
      moduleId: q.moduleId || '', tagId: q.tagId || '',
      page: Number(q.page) || 1, size: Number(q.size) || 20, sort: q.sort || 'updatedAt_desc'
    };
    var selected = {};
    var canCreate = App.can('bug.create');
    el.innerHTML = '<div class="page-head"><div class="row"><h1 class="h1">BUG</h1><span class="sub" id="bg-sub"></span></div><div class="row">' +
      '<div class="row" style="gap:0;border:1px solid var(--line);border-radius:4px;overflow:hidden"><a class="btn btn-sm btn-pri" style="border-radius:0;height:30px" href="#/bugs">列表</a><a class="btn btn-sm" style="border-radius:0;height:30px;border:0" href="#/kanban">看板</a></div>' +
      (App.can('export.data') ? '<button class="btn" id="bg-export">导出 CSV</button>' : '') + (canCreate ? '<button class="btn btn-pri" id="bg-new">＋ 新建BUG</button>' : '') + '</div></div>' +
      '<div id="bg-stats" class="statrow"></div><div id="bg-body">' + UI.skelRows(6) + '</div>';
    var body = document.getElementById('bg-body');
    function query() {
      var o = {};
      Object.keys(st).forEach(function (k) { if (st[k] !== '' && st[k] !== undefined) o[k] = st[k]; });
      return o;
    }
    function sync(resetPage) { if (resetPage) st.page = 1; UI.setHash('bugs', query(), true); }
    function filtersFromUrl() { return st; }
    function load() {
      Promise.all([API.get('/api/bugs', query()), Tax.load()]).then(function (res) { draw(res[0]); }).catch(function (e) { if (e.code !== 'UNAUTH') { body.innerHTML = UI.errorBox(e.message, 'bg-retry'); var b = document.getElementById('bg-retry'); if (b) b.onclick = load; } });
    }
    function drawStat(d) {
      var s = d.stats;
      var cards = [
        { k: 'triage', n: s.triage, l: '待分诊', on: st.status === '待分诊' && !st.open && !st.major && !st.overdue && !st.assigneeId && !st.creatorId && !st.taskId && !st.reqId },
        { k: 'open', n: s.open, l: '未关闭', on: st.open === '1' },
        { k: 'major', n: s.major, l: '严重及以上（未关闭）', on: st.major === '1' },
        { k: 'overdue', n: s.overdue, l: '逾期未关闭', on: st.overdue === '1', red: s.overdue > 0 }
      ];
      document.getElementById('bg-stats').innerHTML = cards.map(function (c) {
        return '<div class="statcard ' + (c.on ? 'on' : '') + '" data-stat="' + c.k + '"><div class="n' + (c.red ? ' red' : '') + '">' + c.n + '</div><div class="l">' + c.l + '</div></div>';
      }).join('');
      document.querySelectorAll('#bg-stats .statcard').forEach(function (el2) {
        el2.onclick = function () {
          var k = el2.getAttribute('data-stat');
          var wasOn = el2.classList.contains('on');
          st.open = ''; st.major = ''; st.overdue = ''; st.creatorId = '';
          if (k !== 'triage') st.status = '';
          if (wasOn) { if (k === 'triage') st.status = ''; }
          else {
            if (k === 'triage') st.status = '待分诊';
            if (k === 'open') st.open = '1';
            if (k === 'major') st.major = '1';
            if (k === 'overdue') st.overdue = '1';
          }
          selected = {};
          sync(true);
        };
      });
    }
    function draw(d) {
      drawStat(d);
      document.getElementById('bg-sub').textContent = '共 ' + d.stats.total + ' 条，未关闭 ' + d.stats.open + ' 条' + (d.total !== d.stats.total ? '；当前筛选 ' + d.total + ' 条' : '');
      var sts = App.state.meta.enums.bugStatus, sevs = App.state.meta.enums.bugSeverity;
      var hasFilter = st.status || st.severity || st.assigneeId || st.kw || st.open || st.overdue || st.major || st.taskId || st.reqId || st.creatorId || st.moduleId || st.tagId;
      var chkAll = d.items.length > 0 && d.items.every(function (b) { return selected[b.id]; });
      var rows = d.items.map(function (b) {
        var modName = Tax.moduleName(b.moduleId);
        var tagsHtml = Tax.tagChips(b.tagIds);
        return '<tr class="click ' + (selected[b.id] ? 'sel' : '') + '" data-id="' + b.id + '">' +
          '<td><input type="checkbox" data-ck="' + b.id + '"' + (selected[b.id] ? ' checked' : '') + '></td>' +
          '<td class="code">' + esc(b.code) + '</td>' +
          '<td><span class="ell" title="' + esc(b.title) + '" style="max-width:300px">' + esc(b.title) + '</span></td>' +
          '<td>' + UI.sevTag(b.severity) + '</td><td>' + UI.statusTag(b.status) + '</td>' +
          '<td>' + esc(b.assigneeName || '未指派') + '</td>' +
          '<td>' + (modName ? esc(modName) : '<span class="sub">—</span>') + '</td>' +
          '<td>' + (tagsHtml || '<span class="sub">—</span>') + '</td>' +
          '<td class="cell-due ' + (b.overdue ? 'overdue' : '') + '">' + (b.dueDate || '—') + '</td>' +
          '<td class="code">' + (b.reqCode || '—') + '</td>' +
          '<td class="sub">' + UI.fmtShort(b.updatedAt) + '</td></tr>';
      }).join('');
      var pages = Math.max(1, Math.ceil(d.total / d.size));
      var selCount = Object.keys(selected).filter(function (k) { return selected[k]; }).length;
      body.innerHTML = '<div class="filters">' +
        '<select id="fb-status"><option value="">全部状态</option>' + sts.map(function (s) { return '<option value="' + s + '"' + (st.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' +
        '<select id="fb-sev"><option value="">全部严重程度</option>' + sevs.map(function (s) { return '<option value="' + s + '"' + (st.severity === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' +
        '<select id="fb-ass"><option value="">全部指派给</option>' + users().map(function (u) { return '<option value="' + u.id + '"' + (st.assigneeId === u.id ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('') + '</select>' +
        '<select id="fb-mod"><option value="">全部模块</option>' + (Tax.data.modules || []).map(function (m) { return '<option value="' + esc(m.id) + '"' + (st.moduleId === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select>' +
        '<select id="fb-tag"><option value="">全部标签</option>' + (Tax.data.tags || []).map(function (t) { return '<option value="' + esc(t.id) + '"' + (st.tagId === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select>' +
        '<select id="fb-src"><option value="">全部来源</option><option value="mine"' + (st.creatorId && App.state.me && st.creatorId === App.state.me.id ? ' selected' : '') + '>我提交的</option></select>' +
        '<input type="text" id="fb-kw" placeholder="搜索编号 / 标题 / 描述" value="' + esc(st.kw) + '" style="width:180px">' +
        '<button class="btn btn-sm" id="fb-reset">重置</button>' +
        (hasFilter ? '<span class="sub">已应用筛选' + (st.taskId ? '：关联任务' : '') + (st.reqId ? '：关联需求' : '') + (st.creatorId ? '：我提交的' : '') + (st.moduleId ? '：模块' : '') + (st.tagId ? '：标签' : '') + '</span>' : '') +
        '<span class="right"></span>' +
        (selCount ? '<span class="tag blue2">已选 ' + selCount + ' 条</span>' +
          (App.can('bug.assign') ? '<button class="btn btn-sm" id="bb-accept">批量受理</button>' : '') +
          (App.can('bug.assign') ? '<button class="btn btn-sm" id="bb-assign">批量指派</button>' : '') +
          (App.can('bug.verify') ? '<button class="btn btn-sm" id="bb-close">批量关闭</button>' : '') +
          '<button class="btn btn-sm" id="bb-clear">取消选择</button>' : '') +
        '</div>' +
        '<div class="card" style="overflow:auto">' + (d.items.length ?
          '<table class="tbl"><thead><tr><th style="width:34px"><input type="checkbox" id="ck-all"' + (chkAll ? ' checked' : '') + '></th><th style="width:86px">编号</th><th>标题</th><th style="width:72px">严重</th><th style="width:80px">状态</th><th style="width:84px">指派给</th><th style="width:96px">所属模块</th><th style="width:120px">标签</th><th style="width:104px">应完成日期</th><th style="width:86px">关联需求</th><th style="width:108px">更新时间</th></tr></thead><tbody>' + rows + '</tbody></table>' +
          '<div class="pager">第 ' + d.page + ' / ' + pages + ' 页 · 共 ' + d.total + ' 条 <select id="bg-size"><option value="20"' + (d.size === 20 ? ' selected' : '') + '>20 条/页</option><option value="50"' + (d.size === 50 ? ' selected' : '') + '>50 条/页</option></select>' +
          '<button class="btn btn-sm" id="bg-prev"' + (d.page <= 1 ? ' disabled' : '') + '>上一页</button><button class="btn btn-sm" id="bg-next"' + (d.page >= pages ? ' disabled' : '') + '>下一页</button></div>'
          : (hasFilter ? UI.empty('没有符合条件的BUG', '<button class="btn btn-sm" id="fb-clear">清除筛选</button>') : UI.empty('还没有BUG记录', canCreate ? '<button class="btn btn-pri btn-sm" id="bg-new2">＋ 新建BUG</button>' : ''))) + '</div>';
      // 事件
      document.getElementById('fb-status').onchange = function () { st.status = this.value; selected = {}; sync(true); };
      document.getElementById('fb-sev').onchange = function () { st.severity = this.value; selected = {}; sync(true); };
      document.getElementById('fb-ass').onchange = function () { st.assigneeId = this.value; selected = {}; sync(true); };
      document.getElementById('fb-mod').onchange = function () { st.moduleId = this.value; selected = {}; sync(true); };
      document.getElementById('fb-tag').onchange = function () { st.tagId = this.value; selected = {}; sync(true); };
      document.getElementById('fb-src').onchange = function () { st.creatorId = this.value === 'mine' ? ((App.state.me && App.state.me.id) || '') : ''; selected = {}; sync(true); };
      var kw = document.getElementById('fb-kw'); kw.oninput = UI.debounce(function () { st.kw = kw.value.trim(); sync(true); }, 350);
      document.getElementById('fb-reset').onclick = function () { selected = {}; st = { status: '', severity: '', assigneeId: '', kw: '', open: '', overdue: '', major: '', taskId: '', reqId: '', creatorId: '', moduleId: '', tagId: '', page: 1, size: st.size, sort: st.sort }; sync(true); };
      var cl = document.getElementById('fb-clear'); if (cl) cl.onclick = function () { document.getElementById('fb-reset').click(); };
      var n2 = document.getElementById('bg-new2'); if (n2) n2.onclick = function () { App.openBugCreate(); };
      body.querySelectorAll('tbody tr[data-id]').forEach(function (tr) {
        tr.onclick = function (e) { if (e.target.getAttribute && e.target.getAttribute('data-ck')) return; App.openBugDetail(tr.getAttribute('data-id')); };
      });
      body.querySelectorAll('[data-ck]').forEach(function (cb) {
        cb.onclick = function (e) { e.stopPropagation(); var id = cb.getAttribute('data-ck'); if (cb.checked) selected[id] = true; else delete selected[id]; draw(d); };
      });
      var ca = document.getElementById('ck-all'); if (ca) ca.onchange = function () { if (ca.checked) d.items.forEach(function (b) { selected[b.id] = true; }); else selected = {}; draw(d); };
      var pv = document.getElementById('bg-prev'); if (pv) pv.onclick = function () { st.page--; sync(); };
      var nx = document.getElementById('bg-next'); if (nx) nx.onclick = function () { st.page++; sync(); };
      var sz = document.getElementById('bg-size'); if (sz) sz.onchange = function () { st.size = Number(sz.value); st.page = 1; sync(); };
      var bbA = document.getElementById('bb-accept'); if (bbA) bbA.onclick = function () { batchAccept(d); };
      var bbAs = document.getElementById('bb-assign'); if (bbAs) bbAs.onclick = function () { batchAssign(d); };
      var bbC = document.getElementById('bb-close'); if (bbC) bbC.onclick = function () { batchClose(d); };
      var bbCl = document.getElementById('bb-clear'); if (bbCl) bbCl.onclick = function () { selected = {}; draw(d); };
    }
    function selIds() { return Object.keys(selected).filter(function (k) { return selected[k]; }); }
    function batchPreview(action, extra) {
      var payload = { ids: selIds(), action: action, dryRun: true };
      Object.keys(extra || {}).forEach(function (k) { if (extra[k] !== undefined && extra[k] !== '') payload[k] = extra[k]; });
      return API.post('/api/bugs/batch', payload);
    }
    function showPreview(el, r, word) {
      if (!el) return;
      el.style.display = '';
      el.className = 'banner' + (r.affected ? '' : ' warn');
      el.innerHTML = '将' + word + ' <b>' + r.affected + '</b> 条' + (r.skipped ? '，跳过 ' + r.skipped + ' 条（状态不符或负责人未变化等）' : '') + (r.affected ? '' : '：当前勾选的BUG里没有符合条件的记录');
    }
    function previewHint(el, text) { el.className = 'banner'; el.textContent = text; }
    function batchAccept(d) {
      var ids = selIds();
      UI.modal({
        title: '批量受理并指派（已选 ' + ids.length + ' 条）', width: 460, okText: '确认受理',
        body: '<div class="banner">只有「待分诊」的BUG会被受理，其余状态自动跳过。</div><div class="field"><label><i>*</i>指派给</label><select id="ba-user">' + userOpts('', '请选择负责人') + '</select></div>' +
          '<div class="field"><label>应完成日期（可选，应用到全部）</label><input type="date" id="ba-due"></div>' +
          '<div class="banner" id="ba-prev">选择负责人后显示将受理的条数。</div>',
        onOpen: function (m) {
          var sel = m.querySelector('#ba-user'), due = m.querySelector('#ba-due'), prv = m.querySelector('#ba-prev');
          function upd() {
            if (!sel.value) { previewHint(prv, '选择负责人后显示将受理的条数。'); return; }
            batchPreview('accept', { assigneeId: sel.value, dueDate: due.value }).then(function (r) { showPreview(prv, r, '受理'); }, function () {});
          }
          sel.onchange = upd; due.onchange = upd;
        },
        onOk: function (m) {
          var uid = m.querySelector('#ba-user').value;
          if (!uid) { UI.toast('请选择负责人', 'err'); return false; }
          var payload = { ids: ids, action: 'accept', assigneeId: uid };
          var due = m.querySelector('#ba-due').value;
          if (due) payload.dueDate = due;
          return API.post('/api/bugs/batch', payload).then(function (r) {
            UI.toast('已受理 ' + r.affected + ' 条' + (r.skipped ? '，跳过 ' + r.skipped + ' 条' : ''), 'ok');
            selected = {}; load();
          }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    function batchAssign(d) {
      var ids = selIds();
      UI.modal({
        title: '批量指派（已选 ' + ids.length + ' 条）', width: 460, okText: '确认指派',
        body: '<div class="banner">仅「待处理 / 修复中 / 待验证」的BUG会被重新指派，其余状态或负责人未变化的自动跳过。</div>' +
          '<div class="field"><label><i>*</i>指派给</label><select id="bs-user">' + userOpts('', '请选择负责人') + '</select></div>' +
          '<div class="banner" id="bs-prev">选择负责人后显示将指派的条数。</div>',
        onOpen: function (m) {
          var sel = m.querySelector('#bs-user'), prv = m.querySelector('#bs-prev');
          sel.onchange = function () {
            if (!sel.value) { previewHint(prv, '选择负责人后显示将指派的条数。'); return; }
            batchPreview('assign', { assigneeId: sel.value }).then(function (r) { showPreview(prv, r, '指派'); }, function () {});
          };
        },
        onOk: function (m) {
          var uid = m.querySelector('#bs-user').value;
          if (!uid) { UI.toast('请选择负责人', 'err'); return false; }
          return API.post('/api/bugs/batch', { ids: ids, action: 'assign', assigneeId: uid }).then(function (r) {
            UI.toast('已指派 ' + r.affected + ' 条' + (r.skipped ? '，跳过 ' + r.skipped + ' 条' : ''), 'ok');
            selected = {}; load();
          }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    function batchClose(d) {
      var ids = selIds();
      var items = d.items.filter(function (b) { return selected[b.id]; });
      var hasTriage = items.some(function (b) { return b.status === '待分诊'; });
      UI.modal({
        title: '批量关闭（已选 ' + ids.length + ' 条）', width: 460, okText: '确认关闭', danger: true,
        body: '<div class="banner warn">影响 ' + ids.length + ' 条BUG；仅「待分诊 / 待处理 / 待验证」状态可关闭，其余将跳过。</div>' +
          '<div class="field"><label><i>*</i>解决结果</label><select id="bc-res">' + (hasTriage ? ['重复', '不采纳', '无法重现'].concat(items.every(function (b) { return b.status === '待分诊'; }) ? [] : ['已修复', '已解决', '设计如此']) : ['已修复', '已解决', '重复', '不采纳', '无法重现', '设计如此']).map(function (x) { return '<option>' + x + '</option>'; }).join('') + '</select></div>' +
          (hasTriage && !items.every(function (b) { return b.status === '待分诊'; }) ? '<div class="sub" style="margin-bottom:8px">包含待分诊BUG：选择「已修复 / 已解决 / 设计如此」时，待分诊的会被跳过。</div>' : '') +
          '<div class="field"><label><i>*</i>关闭说明</label><textarea id="bc-note" rows="2" placeholder="说明关闭原因或验证情况"></textarea></div>' +
          '<div class="banner" id="bc-prev">填写关闭说明后显示将关闭的条数。</div>',
        onOpen: function (m) {
          var res = m.querySelector('#bc-res'), note = m.querySelector('#bc-note'), prv = m.querySelector('#bc-prev');
          function upd() {
            if (!note.value.trim()) { previewHint(prv, '填写关闭说明后显示将关闭的条数。'); return; }
            batchPreview('close', { resolution: res.value, note: note.value.trim() }).then(function (r) { showPreview(prv, r, '关闭'); }, function () {});
          }
          res.onchange = upd; note.oninput = UI.debounce(upd, 400);
        },
        onOk: function (m) {
          var note = m.querySelector('#bc-note').value.trim();
          if (!note) { UI.toast('请填写关闭说明', 'err'); return false; }
          return API.post('/api/bugs/batch', { ids: ids, action: 'close', resolution: m.querySelector('#bc-res').value, note: note }).then(function (r) {
            UI.toast('已关闭 ' + r.affected + ' 条' + (r.skipped ? '，跳过 ' + r.skipped + ' 条' : ''), 'ok');
            selected = {}; load();
          }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    document.getElementById('bg-export').onclick = function () { API.download('/api/export/bugs', query()); };
    document.getElementById('bg-new').onclick = function () { App.openBugCreate(); };
    load();
  };

  /* ================= BUG看板 ================= */
  var ViewKanban = {};
  var KCOLS = ['待处理', '修复中', '待验证', '已关闭'];
  ViewKanban.render = function (el, q) {
    el.innerHTML = '<div class="page-head"><div class="row"><h1 class="h1">BUG看板</h1><span class="sub" id="kb-sub"></span></div><div class="row">' +
      '<div class="row" style="gap:0;border:1px solid var(--line);border-radius:4px;overflow:hidden"><a class="btn btn-sm" style="border-radius:0;height:30px;border:0" href="#/bugs">列表</a><a class="btn btn-sm btn-pri" style="border-radius:0;height:30px" href="#/kanban">看板</a></div>' +
      (App.can('bug.create') ? '<button class="btn btn-pri" id="kb-new">＋ 新建BUG</button>' : '') + '</div></div>' +
      '<div id="kb-triage" class="banner"></div><div id="kb-body">' + UI.skelRows(6) + '</div>';
    var body = document.getElementById('kb-body');
    document.getElementById('kb-new') && (document.getElementById('kb-new').onclick = function () { App.openBugCreate(); });
    function load() {
      API.get('/api/bugs', { size: 200, sort: 'dueDate_asc' }).then(function (d) {
        draw(d);
      }).catch(function (e) { if (e.code !== 'UNAUTH') body.innerHTML = UI.errorBox(e.message, 'kb-retry'); var b = document.getElementById('kb-retry'); if (b) b.onclick = load; });
    }
    function canMove(b, to) {
      if (to === b.status) return '';
      var from = b.status, perm = App.state.perms;
      if (from === '待处理' && to === '修复中') return perm.indexOf('bug.edit') >= 0 ? '' : '没有编辑BUG的权限，不能开始修复';
      if (from === '修复中' && to === '待验证') return (perm.indexOf('bug.edit') >= 0) ? '' : '没有编辑BUG的权限，不能提交修复';
      if (from === '待验证' && to === '已关闭') return perm.indexOf('bug.verify') >= 0 ? '' : '仅测试、项目经理或管理员可验证并关闭';
      if (from === '已关闭' && to === '待处理') return perm.indexOf('bug.reopen') >= 0 ? '' : '仅测试、项目经理或管理员可重新打开';
      if (from === '待处理' && to === '已关闭') return perm.indexOf('bug.verify') >= 0 ? '' : '仅测试、项目经理或管理员可关闭';
      if (from === '待验证' && to === '修复中') return perm.indexOf('bug.verify') >= 0 ? '' : '仅测试、项目经理或管理员可验证不通过';
      return '不支持的流转：' + from + ' → ' + to + '（状态单向流转，不允许跨状态）';
    }
    function draw(d) {
      var bugs = d.items.filter(function (b) { return b.status !== '待分诊'; });
      var triage = d.stats.triage;
      document.getElementById('kb-sub').textContent = '共 ' + d.stats.total + ' 条，未关闭 ' + d.stats.open + ' 条';
      document.getElementById('kb-triage').innerHTML = '待分诊 <b>' + triage + '</b> 条（待分诊不进看板，需先受理并指派）<a class="right" href="#/bugs?status=' + encodeURIComponent('待分诊') + '">待分诊 ' + triage + ' 条 →</a>';
      body.innerHTML = '<div class="kb">' + KCOLS.map(function (col) {
        var list = bugs.filter(function (b) { return b.status === col; });
        var cards = list.length ? list.map(function (b) {
          return '<div class="kb-card" draggable="true" data-bid="' + b.id + '">' +
            '<div class="row">' + UI.sevTag(b.severity) + '<span class="code">' + esc(b.code) + '</span></div>' +
            '<div class="t">' + esc(b.title) + '</div>' +
            '<div class="m"><span>' + esc(b.assigneeName || '未指派') + '</span><span class="' + (b.overdue ? 'cell-due overdue' : '') + '">' + (b.dueDate || '—') + '</span></div></div>';
        }).join('') : '<div class="kb-empty">空列 · 暂无BUG</div>';
        return '<div class="kb-col" data-col="' + col + '"><div class="kb-colh"><span>' + col + '</span><span class="sub">' + list.length + '</span></div>' + cards + '</div>';
      }).join('') + '</div>';
      body.querySelectorAll('.kb-card').forEach(function (card) {
        card.onclick = function () { App.openBugDetail(card.getAttribute('data-bid')); };
        card.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', card.getAttribute('data-bid')); e.dataTransfer.effectAllowed = 'move'; card.classList.add('drag'); });
        card.addEventListener('dragend', function () { card.classList.remove('drag'); body.querySelectorAll('.kb-col').forEach(function (c) { c.classList.remove('over', 'reject'); }); });
      });
      body.querySelectorAll('.kb-col').forEach(function (col) {
        var to = col.getAttribute('data-col');
        col.addEventListener('dragover', function (e) { e.preventDefault(); var id = e.dataTransfer.types.length ? null : null; });
        col.addEventListener('dragenter', function (e) {
          e.preventDefault();
          // 用当前拖拽卡片 id（全局变量）判断是否允许
          var id = w.__dragBugId; var b = bugs.filter(function (x) { return x.id === id; })[0];
          if (!b) return;
          var reason = canMove(b, to);
          if (reason) col.classList.add('reject'); else col.classList.add('over');
        });
        col.addEventListener('dragleave', function () { col.classList.remove('over', 'reject'); });
        col.addEventListener('drop', function (e) {
          e.preventDefault(); col.classList.remove('over', 'reject');
          var id = e.dataTransfer.getData('text/plain');
          var b = bugs.filter(function (x) { return x.id === id; })[0];
          if (!b) return;
          var reason = canMove(b, to);
          if (reason) { UI.toast(reason, 'err'); return; }
          perform(b, to);
        });
      });
      body.querySelectorAll('.kb-card').forEach(function (card) {
        card.addEventListener('dragstart', function (e) { w.__dragBugId = card.getAttribute('data-bid'); });
        card.addEventListener('dragend', function () { w.__dragBugId = null; });
      });
    }
    function perform(b, to) {
      var from = b.status;
      if (from === '待处理' && to === '修复中') {
        API.post('/api/bugs/' + b.id + '/action', { action: 'start' }).then(function () { UI.toast(b.code + ' 已开始修复', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); });
      } else if (from === '修复中' && to === '待验证') {
        UI.modal({
          title: '提交修复 · ' + b.code, width: 460, okText: '提交修复',
          body: '<div class="field"><label><i>*</i>修复说明</label><textarea id="kf-note" rows="3" placeholder="说明改了什么、如何自测"></textarea></div>',
          onOk: function (m) { var n = m.querySelector('#kf-note').value.trim(); if (!n) { UI.toast('请填写修复说明', 'err'); return false; } return API.post('/api/bugs/' + b.id + '/action', { action: 'submitFix', note: n }).then(function () { UI.toast(b.code + ' 已提交修复，待验证', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); return false; }); }
        });
      } else if (from === '待验证' && to === '已关闭') {
        UI.modal({
          title: '验证通过并关闭 · ' + b.code, width: 460, okText: '验证通过并关闭',
          body: '<div class="field"><label>解决结果</label><select id="kv-res"><option>已修复</option><option>已解决</option><option>设计如此</option></select></div><div class="field"><label>关闭说明（可选）</label><textarea id="kv-note" rows="2"></textarea></div>',
          onOk: function (m) { return API.post('/api/bugs/' + b.id + '/action', { action: 'verifyPass', resolution: m.querySelector('#kv-res').value, note: m.querySelector('#kv-note').value.trim() }).then(function () { UI.toast(b.code + ' 验证通过并关闭', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); return false; }); }
        });
      } else if (from === '待验证' && to === '修复中') {
        UI.modal({
          title: '验证不通过 · ' + b.code, width: 460, okText: '退回修复中',
          body: '<div class="field"><label><i>*</i>不通过原因</label><textarea id="kv-reason" rows="3" placeholder="说明复现情况与未达标之处"></textarea></div>',
          onOk: function (m) { var r = m.querySelector('#kv-reason').value.trim(); if (!r) { UI.toast('请填写不通过原因', 'err'); return false; } return API.post('/api/bugs/' + b.id + '/action', { action: 'verifyFail', note: r }).then(function () { UI.toast(b.code + ' 已退回修复中', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); return false; }); }
        });
      } else if (from === '已关闭' && to === '待处理') {
        UI.modal({
          title: '重新打开 · ' + b.code, width: 460, okText: '重新打开',
          body: '<div class="field"><label><i>*</i>重新打开原因</label><textarea id="kr-reason" rows="3" placeholder="说明为什么需要重新处理"></textarea></div>',
          onOk: function (m) { var r = m.querySelector('#kr-reason').value.trim(); if (!r) { UI.toast('请填写重新打开原因', 'err'); return false; } return API.post('/api/bugs/' + b.id + '/action', { action: 'reopen', note: r }).then(function () { UI.toast(b.code + ' 已重新打开', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); return false; }); }
        });
      } else if (from === '待处理' && to === '已关闭') {
        App.openCloseBugModal(b, function () { load(); });
      } else UI.toast('不支持的流转', 'err');
    }
    load();
  };

  /* ================= 关闭确认弹窗（列表/详情共用） ================= */
  App.openCloseBugModal = function (b, onDone) {
    var resList = b.status === '待分诊' ? ['重复', '不采纳', '无法重现'] : ['已修复', '已解决', '重复', '不采纳', '无法重现', '设计如此'];
    UI.modal({
      title: '关闭BUG · ' + b.code, width: 460, okText: '确认关闭', danger: true,
      body: '<div class="banner warn">关闭必须选择解决结果并填写说明。关闭后 8 秒内可撤销。</div>' +
        '<div class="field"><label><i>*</i>解决结果</label><select id="cl-res">' + resList.map(function (x) { return '<option>' + x + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label><i>*</i>关闭说明</label><textarea id="cl-note" rows="3" placeholder="说明原因或验证情况"></textarea></div>',
      onOk: function (m) {
        var note = m.querySelector('#cl-note').value.trim();
        if (!note) { UI.toast('关闭BUG必须填写说明', 'err'); return false; }
        return API.post('/api/bugs/' + b.id + '/action', { action: 'close', resolution: m.querySelector('#cl-res').value, note: note }).then(function (nd) {
          UI.toast(b.code + ' 已关闭（' + nd.bug.resolution + '）', 'ok');
          if (onDone) onDone(nd.bug);
        }, function (e) { UI.toast(e.message, 'err'); return false; });
      }
    });
  };
  /* 可撤销提示条 */
  App.showUndoClose = function (bug, onUndo) {
    var bar = document.createElement('div');
    bar.className = 'toast ok';
    bar.style.cssText = 'display:flex;align-items:center;gap:10px;position:fixed;bottom:22px;left:50%;transform:translateX(-50%);z-index:99';
    bar.innerHTML = '<span>' + esc(bug.code) + ' 已关闭，8 秒内可撤销</span><button class="btn-link" style="color:#fff;text-decoration:underline">撤销关闭</button>';
    document.body.appendChild(bar);
    var t = setTimeout(function () { if (bar.parentNode) bar.parentNode.removeChild(bar); }, 8000);
    bar.querySelector('button').onclick = function () {
      clearTimeout(t); bar.parentNode.removeChild(bar);
      API.post('/api/bugs/' + bug.id + '/undo-close').then(function (d) { UI.toast('已撤销关闭', 'ok'); if (onUndo) onUndo(d.bug); else App.onHashChange(); }, function (e) { UI.toast(e.message, 'err'); });
    };
  };

  /* ================= 新建BUG ================= */
  App.openBugCreate = function (prefill, afterCreate) {
    if (!App.can('bug.create')) return;
    prefill = prefill || {};
    var canAccept = App.can('bug.assign');
    var canViewReq = App.can('req.view'), canViewTask = App.can('project.view');
    Promise.all([canViewReq ? API.get('/api/requirements', {}) : Promise.resolve({ items: [] }), API.get('/api/tasks').catch(function () { return { items: [] }; }), Tax.load().catch(function () { return Tax.data; })]).then(function (res) {
      var reqs = res[0].items || [], tasks = res[1].items || [];
      var m = UI.modal({
        title: '新建BUG', width: 620, okText: '提交BUG',
        onOpen: function (mask) { Tax.bindModuleField(mask); Tax.bindTagField(mask); },
        body: (prefill.caseCode ? '<div class="banner">由用例 <b>' + esc(prefill.caseCode) + '</b> 失败转入，已带入标题、步骤与关联需求。</div>' : '') +
          '<div class="field"><label><i>*</i>标题</label><input type="text" id="nb-title" maxlength="120" placeholder="一句话说清什么情况下出了什么问题" value="' + esc(prefill.title || '') + '"><div class="errmsg" id="nb-title-e"></div></div>' +
          '<div class="field"><label>描述</label><textarea id="nb-desc" rows="2" placeholder="现象、期望与影响范围">' + esc(prefill.desc || '') + '</textarea></div>' +
          '<div class="field"><label>重现步骤</label><textarea id="nb-steps" rows="3" placeholder="1. 打开……&#10;2. 点击……&#10;3. 出现……">' + esc(prefill.steps || '') + '</textarea></div>' +
          '<div class="grid2"><div class="field"><label>严重程度</label><select id="nb-sev">' + ['待评', '致命', '严重', '一般', '轻微'].map(function (s) { return '<option' + ((prefill.severity || '待评') === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>优先级</label><select id="nb-prio">' + ['P1', 'P2', 'P3', 'P4'].map(function (s) { return '<option' + (s === 'P3' ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div></div>' +
          (canAccept ? '<div class="grid2"><div class="field"><label>指派给</label><select id="nb-ass">' + userOpts('', '暂不指派（进入待分诊）') + '</select></div>' :
            '<div class="grid2"><div class="field"><label>指派给</label><input type="text" value="提交后由测试或项目经理受理并指派" disabled></div>') +
          '<div class="field"><label>应完成日期（可选）</label><input type="date" id="nb-due"></div></div>' +
          (canAccept ? '<div class="field"><label class="row" style="gap:6px"><input type="checkbox" id="nb-accept"> 提交后直接受理并指派（需要选择指派给）</label></div>' : '') +
          '<div class="field"><label>更多字段（关联）</label><div class="grid2"><select id="nb-req"><option value="">不关联需求</option>' + reqs.map(function (r) { return '<option value="' + r.id + '"' + (prefill.reqId === r.id ? ' selected' : '') + '>' + esc(r.code + ' ' + r.title) + '</option>'; }).join('') + '</select>' +
          '<select id="nb-task"><option value="">不关联任务</option>' + tasks.map(function (t) { return '<option value="' + t.id + '">' + esc(t.title) + '</option>'; }).join('') + '</select></div></div>' +
          '<div class="grid2"><div class="field"><label>所属模块</label>' + Tax.moduleField(null) + '</div>' +
          '<div class="field"><label>标签（可多选，可现场新建）</label>' + Tax.tagField([]) + '</div></div>' +
          '<div class="field"><label>附件（单个 ≤ 10MB，最多 5 个）</label><div class="row"><input type="file" id="nb-files" multiple style="height:auto;padding:4px"><span class="sub" id="nb-files-e"></span></div></div>',
        onOk: function (mask) {
          var title = mask.querySelector('#nb-title').value.trim();
          if (!title) { UI.toast('请填写BUG标题', 'err'); mask.querySelector('#nb-title').focus(); return false; }
          var acceptBox = mask.querySelector('#nb-accept');
          var acceptNow = !!(acceptBox && acceptBox.checked);
          var assigneeId = mask.querySelector('#nb-ass').value;
          if (acceptNow && !assigneeId) { UI.toast('勾选「直接受理并指派」时必须选择指派给', 'err'); return false; }
          var files = mask.querySelector('#nb-files').files;
          if (files.length > 5) { UI.toast('附件最多 5 个', 'err'); return false; }
          var arr = []; for (var i = 0; i < files.length; i++) arr.push(files[i]);
          for (var j = 0; j < arr.length; j++) if (arr[j].size > 10 * 1024 * 1024) { UI.toast('附件「' + arr[j].name + '」超过 10MB，未上传。请压缩后重试。', 'err'); return false; }
          return Promise.all(arr.map(readFileB64)).then(function (atts) {
            var payload = {
              title: title, desc: mask.querySelector('#nb-desc').value, steps: mask.querySelector('#nb-steps').value,
              severity: mask.querySelector('#nb-sev').value, priority: mask.querySelector('#nb-prio').value,
              assigneeId: assigneeId || null, dueDate: mask.querySelector('#nb-due').value || '',
              acceptNow: acceptNow, reqId: mask.querySelector('#nb-req').value || null, taskId: mask.querySelector('#nb-task').value || null,
              moduleId: Tax.selectedModuleId(mask), tagIds: Tax.selectedTagIds(mask),
              caseId: prefill.caseId || null, attachments: atts
            };
            return API.post('/api/bugs', payload).then(function (d) {
              UI.toast('已提交 ' + d.bug.code, 'ok');
              if (afterCreate) afterCreate(d.bug); else App.onHashChange();
              return true;
            }, function (e) { UI.toast(e.message, 'err'); return false; });
          });
        }
      });
      var acceptBox = m.el.querySelector('#nb-accept');
      if (acceptBox) acceptBox.onchange = function () {
        var sel = m.el.querySelector('#nb-ass');
        if (acceptBox.checked && !sel.value) sel.focus();
      };
    });
  };

  /* ================= BUG详情抽屉 ================= */
  var currentDrawer = null;
  App.openBugDetail = function (id, silent) {
    if (!App.can('bug.view')) return;
    if (currentDrawer) { currentDrawer.close(); currentDrawer = null; }
    var d = UI.drawer({ header: '<span class="sub">加载中…</span>' });
    currentDrawer = d;
    function render(bug) {
      var canEdit = App.can('bug.edit') && (App.state.role.scope === 'all' || bug.assigneeId === App.state.me.id || bug.createdBy === App.state.me.id);
      d.setHeader('<span class="code" style="font-family:Consolas,monospace;color:var(--pri);font-weight:600">' + esc(bug.code) + '</span>' + UI.sevTag(bug.severity) + UI.statusTag(bug.status) + UI.prioTag(bug.priority));
      var atts = (bug.attachments || []).map(function (a) {
        var base = '/api/bugs/' + bug.id + '/attachments/' + a.id;
        return '<a target="_blank" href="' + base + '" title="预览">' + esc(a.name) + '</a> <a class="sub" href="' + base + '?download=1">下载</a> <span class="sub">' + (a.size > 1024 ? (a.size / 1024).toFixed(1) + ' KB' : a.size + ' B') + '</span>';
      }).join('<br>');
      var hist = (bug.history || []).slice().reverse().map(function (h) {
        return '<li><b>' + esc(h.by) + '</b> ' + esc(h.op) + (h.from && h.from !== h.to ? '（' + esc(h.from) + ' → ' + esc(h.to) + '）' : (h.to ? '（' + esc(h.to) + '）' : '')) + (h.resolution ? ' · 解决结果：' + esc(h.resolution) : '') + (h.note ? '：' + esc(h.note) : '') + '<span class="at">' + UI.fmt(h.at) + '</span></li>';
      }).join('');
      var comments = (bug.comments || []).map(function (c) { return '<div class="comment"><span class="who">' + esc(c.byName) + '</span><span class="at">' + UI.fmt(c.at) + '</span><div>' + esc(c.text) + '</div></div>'; }).join('');
      var bodyHtml = '<h3 style="margin:2px 0 12px;font-size:15px;line-height:1.5">' + esc(bug.title) + (bug.overdue ? ' <span class="tag red">已逾期</span>' : '') + '</h3>' +
        '<div class="card pad" style="background:#F7F9FC;border-color:#E7ECF4;margin-bottom:12px"><div class="kv">' +
        '<div class="k">创建人</div><div>' + esc(bug.createdByName || '—') + ' <span class="sub">' + UI.fmt(bug.createdAt) + '</span></div>' +
        '<div class="k">指派给</div><div>' + (bug.assigneeName ? esc(bug.assigneeName) : '<span class="sub">未指派</span>') + '</div>' +
        '<div class="k">所属模块</div><div>' + (Tax.moduleName(bug.moduleId) ? esc(Tax.moduleName(bug.moduleId)) : '<span class="sub">未分类</span>') + '</div>' +
        '<div class="k">标签</div><div>' + (Tax.tagChips(bug.tagIds) || '<span class="sub">无</span>') + '</div>' +
        '<div class="k">应完成日期</div><div class="' + (bug.overdue ? 'cell-due overdue' : '') + '">' + (bug.dueDate || '未设置') + (bug.overdue ? '（已逾期）' : '') + '</div>' +
        '<div class="k">关联需求</div><div>' + (bug.reqCode || '暂无') + '</div>' +
        '<div class="k">关联任务</div><div>' + (bug.taskTitle ? esc(bug.taskTitle) : '暂无') + '</div>' +
        '<div class="k">来源用例</div><div>' + (bug.caseCode || '暂无') + '</div>' +
        (bug.resolution || bug.closedAt ? '<div class="k">解决结果</div><div>' + esc(bug.resolution || '—') + (bug.closedAt ? ' <span class="sub">' + UI.fmt(bug.closedAt) + '</span>' : '') + '</div>' : '') +
        '</div></div>' +
        '<div class="sec-title">BUG描述</div><div style="white-space:pre-wrap;line-height:1.7;margin-bottom:6px">' + (esc(bug.desc) || '<span class="sub">暂无描述</span>') + '</div>' +
        '<div class="sec-title">重现步骤</div><div style="white-space:pre-wrap;line-height:1.7;margin-bottom:6px">' + (esc(bug.steps) || '<span class="sub">暂无步骤</span>') + '</div>' +
        (atts ? '<div class="sec-title">附件</div><div style="margin-bottom:6px">' + atts + '</div>' : '') +
        '<div class="sec-title">处理记录</div>' + (hist ? '<ul class="hist">' + hist + '</ul>' : '<div class="sub">暂无记录</div>') +
        '<div class="sec-title">评论</div><div id="b-comments">' + (comments || '<div class="sub" style="margin-bottom:8px">暂无评论</div>') + '</div>' +
        '<div class="row" style="margin-top:8px"><textarea id="b-comment" rows="2" placeholder="补充说明或回复（所有能查看BUG的成员可评论）" style="flex:1"></textarea><button class="btn" id="b-send">发送</button></div>';
      d.setBody(bodyHtml);
      var footer = '';
      (bug.actions || []).forEach(function (a) { footer += '<button class="btn ' + (a.kind === 'primary' ? 'btn-pri' : '') + '" data-op="' + a.key + '">' + esc(a.label) + '</button>'; });
      if (canEdit) footer += '<button class="btn" id="b-edit">编辑</button>';
      if (App.can('bug.delete')) footer += '<button class="btn btn-danger" id="b-del">删除</button>';
      if (!(bug.actions || []).length && !canEdit && !App.can('bug.delete')) footer = '<span class="sub">你当前只能查看（只读角色隐藏操作条）</span>';
      else if (bug.status === '已关闭' && !(bug.actions || []).length) footer = '<span class="sub">' + (App.can('bug.reopen') ? '当前暂无可执行操作' : '你当前只能查看') + '</span>';
      d.setFooter(footer);
      // 事件绑定
      d.footer.querySelectorAll('[data-op]').forEach(function (btn) {
        btn.onclick = function () { doAction(bug, btn.getAttribute('data-op')); };
      });
      var ed = d.footer.querySelector('#b-edit'); if (ed) ed.onclick = function () { openBugEdit(bug); };
      var dl = d.footer.querySelector('#b-del'); if (dl) dl.onclick = function () {
        UI.modal({ title: '删除BUG ' + bug.code, width: 460, okText: '永久删除', danger: true, body: '<div class="banner err">删除后不可恢复，处理记录、评论与附件一并删除。</div><div class="field"><label>请输入BUG编号「' + esc(bug.code) + '」确认</label><input type="text" id="bd-code" autocomplete="off"></div>', onOk: function (mm) { return API.del('/api/bugs/' + bug.id, { confirmCode: mm.querySelector('#bd-code').value.trim() }).then(function () { UI.toast('已删除 ' + bug.code, 'ok'); d.close(); currentDrawer = null; App.onHashChange(); }, function (e) { UI.toast(e.message, 'err'); return false; }); } });
      };
      var send = d.body.querySelector('#b-send'); if (send) send.onclick = function () {
        var ta = d.body.querySelector('#b-comment'); var text = ta.value.trim(); if (!text) { UI.toast('请填写评论内容', 'err'); return; }
        API.post('/api/bugs/' + bug.id + '/comments', { text: text }).then(function (nd) { UI.toast('评论已发送', 'ok'); render(nd.bug); if (!silent) App.onHashChange(); }, function (e) { UI.toast(e.message, 'err'); });
      };
    }
    function doAction(bug, op) {
      function done(nd, msg) { UI.toast(msg, 'ok'); render(nd.bug); App.onHashChange(); if (op === 'close' || op === 'verifyPass') { App.showUndoClose(nd.bug, function (nb) { render(nb); App.onHashChange(); }); } }
      if (op === 'start') { API.post('/api/bugs/' + bug.id + '/action', { action: 'start' }).then(function (nd) { done(nd, bug.code + ' 已开始修复'); }, function (e) { UI.toast(e.message, 'err'); }); }
      else if (op === 'accept') {
        UI.modal({
          title: (bug.status === '待分诊' ? '受理并指派 · ' : '指派 · ') + bug.code, width: 460, okText: bug.status === '待分诊' ? '受理并指派' : '保存指派',
          body: '<div class="field"><label><i>*</i>指派给</label><select id="ac-user">' + userOpts(bug.assigneeId || '', '请选择负责人') + '</select></div>' +
            '<div class="field"><label>应完成日期（非必填，未填不参与逾期统计）</label><input type="date" id="ac-due" value="' + esc(bug.dueDate || '') + '"></div>',
          onOk: function (m) {
            var uid = m.querySelector('#ac-user').value; if (!uid) { UI.toast('受理与指派必须选择负责人', 'err'); return false; }
            return API.post('/api/bugs/' + bug.id + '/action', { action: 'accept', assigneeId: uid, dueDate: m.querySelector('#ac-due').value }).then(function (nd) { done(nd, bug.status === '待分诊' ? bug.code + ' 已受理并指派' : bug.code + ' 已重新指派'); }, function (e) { UI.toast(e.message, 'err'); return false; });
          }
        });
      } else if (op === 'submitFix') {
        UI.modal({
          title: '提交修复 · ' + bug.code, width: 460, okText: '提交修复',
          body: '<div class="field"><label><i>*</i>修复说明</label><textarea id="sf-note" rows="3" placeholder="说明改了什么、如何自测"></textarea></div>',
          onOk: function (m) { var n = m.querySelector('#sf-note').value.trim(); if (!n) { UI.toast('请填写修复说明', 'err'); return false; } return API.post('/api/bugs/' + bug.id + '/action', { action: 'submitFix', note: n }).then(function (nd) { done(nd, bug.code + ' 已提交修复，待验证'); }, function (e) { UI.toast(e.message, 'err'); return false; }); }
        });
      } else if (op === 'verifyPass') {
        UI.modal({
          title: '验证通过 · ' + bug.code, width: 460, okText: '验证通过并关闭',
          body: '<div class="field"><label>解决结果</label><select id="vp-res"><option>已修复</option><option>已解决</option><option>设计如此</option></select></div><div class="field"><label>关闭说明（可选）</label><textarea id="vp-note" rows="2"></textarea></div>',
          onOk: function (m) { return API.post('/api/bugs/' + bug.id + '/action', { action: 'verifyPass', resolution: m.querySelector('#vp-res').value, note: m.querySelector('#vp-note').value.trim() }).then(function (nd) { done(nd, bug.code + ' 验证通过并关闭'); }, function (e) { UI.toast(e.message, 'err'); return false; }); }
        });
      } else if (op === 'verifyFail') {
        UI.modal({
          title: '验证不通过 · ' + bug.code, width: 460, okText: '退回修复中',
          body: '<div class="field"><label><i>*</i>不通过原因</label><textarea id="vf-reason" rows="3" placeholder="说明复现情况与未达标之处"></textarea></div>',
          onOk: function (m) { var r = m.querySelector('#vf-reason').value.trim(); if (!r) { UI.toast('请填写不通过原因', 'err'); return false; } return API.post('/api/bugs/' + bug.id + '/action', { action: 'verifyFail', note: r }).then(function (nd) { done(nd, bug.code + ' 已退回修复中'); }, function (e) { UI.toast(e.message, 'err'); return false; }); }
        });
      } else if (op === 'close') {
        App.openCloseBugModal(bug, function (nb) { render(nb); App.onHashChange(); App.showUndoClose(nb, function (x) { render(x); App.onHashChange(); }); });
      } else if (op === 'reopen') {
        UI.modal({
          title: '重新打开 · ' + bug.code, width: 460, okText: '重新打开',
          body: '<div class="field"><label><i>*</i>重新打开原因</label><textarea id="ro-reason" rows="3" placeholder="说明为什么需要重新处理"></textarea></div>',
          onOk: function (m) { var r = m.querySelector('#ro-reason').value.trim(); if (!r) { UI.toast('请填写重新打开原因', 'err'); return false; } return API.post('/api/bugs/' + bug.id + '/action', { action: 'reopen', note: r }).then(function (nd) { done(nd, bug.code + ' 已重新打开'); }, function (e) { UI.toast(e.message, 'err'); return false; }); }
        });
      }
    }
    function openBugEdit(bug) {
      function show() {
        UI.modal({
          title: '编辑BUG ' + bug.code, width: 620, okText: '保存',
          onOpen: function (m) { Tax.bindModuleField(m); Tax.bindTagField(m); },
          body: '<div class="field"><label><i>*</i>标题</label><input type="text" id="eb-title" maxlength="120" value="' + esc(bug.title) + '"></div>' +
            '<div class="field"><label>描述</label><textarea id="eb-desc" rows="2">' + esc(bug.desc) + '</textarea></div>' +
            '<div class="field"><label>重现步骤</label><textarea id="eb-steps" rows="3">' + esc(bug.steps) + '</textarea></div>' +
            '<div class="grid2"><div class="field"><label>严重程度</label><select id="eb-sev">' + ['致命', '严重', '一般', '轻微', '待评'].map(function (s) { return '<option' + (bug.severity === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div>' +
            '<div class="field"><label>优先级</label><select id="eb-prio">' + ['P1', 'P2', 'P3', 'P4'].map(function (s) { return '<option' + (bug.priority === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></div></div>' +
            '<div class="grid2"><div class="field"><label>所属模块</label>' + Tax.moduleField(bug.moduleId) + '</div>' +
            '<div class="field"><label>标签（可多选，可现场新建）</label>' + Tax.tagField(bug.tagIds || []) + '</div></div>' +
            '<div class="field"><label>应完成日期</label><input type="date" id="eb-due" value="' + esc(bug.dueDate || '') + '"></div>',
          onOk: function (m) {
            var title = m.querySelector('#eb-title').value.trim(); if (!title) { UI.toast('请填写BUG标题', 'err'); return false; }
            return API.put('/api/bugs/' + bug.id, { title: title, desc: m.querySelector('#eb-desc').value, steps: m.querySelector('#eb-steps').value, severity: m.querySelector('#eb-sev').value, priority: m.querySelector('#eb-prio').value, dueDate: m.querySelector('#eb-due').value, moduleId: Tax.selectedModuleId(m), tagIds: Tax.selectedTagIds(m) }).then(function (nd) { UI.toast('已保存', 'ok'); render(nd.bug); App.onHashChange(); }, function (e) { UI.toast(e.message, 'err'); return false; });
          }
        });
      }
      if (!Tax.loaded) Tax.load().then(show, show); else show();
    }
    API.get('/api/bugs/' + id).then(function (r) {
      if (!Tax.loaded) Tax.load().then(function () { render(r.bug); }, function () { render(r.bug); });
      else render(r.bug);
    }).catch(function (e) {
      if (e.code === 'UNAUTH') return;
      d.setBody(UI.errorBox(e.message === 'BUG不存在' ? 'BUG不存在或已删除' : '加载失败'));
    });
  };

  /* ================= 测试用例与执行 ================= */
  var ViewCases = {};
  ViewCases.render = function (el, q) {
    var st = { moduleId: q.moduleId || '', tagId: q.tagId || '', result: q.result || '', kw: q.kw || '' };
    var canManage = App.can('test.manage'), canRun = App.can('test.execute');
    el.innerHTML = '<div class="page-head"><div class="row"><h1 class="h1">测试用例与执行</h1><span class="sub" id="cs-sub"></span></div><div class="row">' +
      (App.can('export.data') ? '<button class="btn" id="cs-export">导出 CSV</button>' : '') +
      (canManage ? '<button class="btn" id="cs-import">导入用例</button>' : '') +
      (canRun ? '<button class="btn" id="cs-run">开始执行</button>' : '') +
      (canManage ? '<button class="btn btn-pri" id="cs-new">＋ 新建用例</button>' : '') + '</div></div><div id="cs-body">' + UI.skelRows(6) + '</div>';
    var body = document.getElementById('cs-body');
    var lastData = null;
    function query() {
      var o = {};
      Object.keys(st).forEach(function (k) { if (st[k] !== '' && st[k] !== undefined && st[k] !== null) o[k] = st[k]; });
      return o;
    }
    function load() {
      Promise.all([API.get('/api/cases', query()), Tax.load().catch(function () { return Tax.data; })]).then(function (res) { lastData = res[0]; draw(res[0]); }).catch(function (e) { if (e.code !== 'UNAUTH') { body.innerHTML = UI.errorBox(e.message, 'cs-retry'); var b = document.getElementById('cs-retry'); if (b) b.onclick = load; } });
    }
    function modName(id, mods) {
      var n = Tax.moduleName(id);
      if (n) return n;
      var m = (mods || []).filter(function (x) { return x.id === id; })[0];
      return m ? m.name : '';
    }
    function draw(d) {
      document.getElementById('cs-sub').textContent = '共 ' + d.total + ' 条 · 已执行 ' + d.progress.executed + ' 条 · 通过率 ' + d.progress.passRate + '%（未执行不计入分母，停用用例不计）';
      var mods = d.modules || [];
      var left = '<div class="roles" style="width:200px"><div class="role-item ' + (!st.moduleId ? 'on' : '') + '" data-mod=""><div class="rn">全部用例</div><div class="rm">' + d.total + ' 条</div></div>' +
        mods.map(function (m) {
          var n = d.items.filter(function (c) { return c.moduleId === m.id; }).length;
          return '<div class="role-item ' + (st.moduleId === m.id ? 'on' : '') + '" data-mod="' + m.id + '"><div class="rn">' + esc(m.name) + '</div><div class="rm">' + n + ' 条</div></div>';
        }).join('') + '</div>';
      var rows = d.items.map(function (c) {
        var mn = modName(c.moduleId, mods);
        return '<tr class="click" data-id="' + c.id + '"><td class="code">' + esc(c.code) + '</td><td><span class="ell" title="' + esc(c.title) + '">' + esc(c.title) + '</span></td>' +
          '<td>' + UI.prioTag(c.priority) + '</td><td>' + (mn ? esc(mn) : '<span class="sub">—</span>') + '</td><td>' + (Tax.tagChips(c.tagIds) || '<span class="sub">—</span>') + '</td><td>' + UI.statusTag(c.lastResult || '未执行') + (c.status === '停用' ? ' <span class="tag gray">停用</span>' : '') + '</td><td class="code">' + esc(c.reqCode || '—') + '</td></tr>';
      }).join('');
      var tags = Tax.data.tags || [];
      var filtered = st.moduleId || st.result || st.kw || st.tagId;
      body.innerHTML = '<div class="two"><div>' + left + '</div><div style="flex:1;min-width:0">' +
        '<div class="filters"><select id="fc-result"><option value="">全部结果</option>' + ['通过', '失败', '阻塞', '未执行'].map(function (x) { return '<option value="' + x + '"' + (st.result === x ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' +
        '<select id="fc-tag"><option value="">全部标签</option>' + tags.map(function (t) { return '<option value="' + esc(t.id) + '"' + (st.tagId === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select>' +
        '<input type="text" id="fc-kw" placeholder="搜索编号 / 标题" value="' + esc(st.kw) + '" style="width:180px"><button class="btn btn-sm" id="fc-reset">重置</button>' +
        '<span class="right sub">执行进度 ' + d.progress.executed + ' / ' + d.progress.total + '</span></div>' +
        '<div class="progbar" style="margin-bottom:10px"><i style="width:' + (d.progress.total ? Math.round(d.progress.executed / d.progress.total * 100) : 0) + '%"></i></div>' +
        '<div class="card" style="overflow:auto">' + (d.items.length ? '<table class="tbl"><thead><tr><th style="width:86px">编号</th><th>标题</th><th style="width:64px">优先级</th><th style="width:100px">所属模块</th><th style="width:120px">标签</th><th style="width:110px">最近结果</th><th style="width:88px">关联需求</th></tr></thead><tbody>' + rows + '</tbody></table>'
          : (filtered ? UI.empty('没有符合条件的用例', '<button class="btn btn-sm" id="fc-clear">清除筛选</button>') : UI.empty('还没有测试用例', canManage ? '<button class="btn btn-pri btn-sm" id="cs-new2">＋ 新建用例</button>' : ''))) + '</div></div></div>';
      body.querySelectorAll('[data-mod]').forEach(function (x) { x.onclick = function () { st.moduleId = x.getAttribute('data-mod'); load(); }; });
      document.getElementById('fc-result').onchange = function () { st.result = this.value; load(); };
      document.getElementById('fc-tag').onchange = function () { st.tagId = this.value; load(); };
      var kw = document.getElementById('fc-kw'); kw.oninput = UI.debounce(function () { st.kw = kw.value.trim(); load(); }, 350);
      document.getElementById('fc-reset').onclick = function () { st = { moduleId: '', tagId: '', result: '', kw: '' }; load(); };
      var cl = document.getElementById('fc-clear'); if (cl) cl.onclick = function () { st = { moduleId: '', tagId: '', result: '', kw: '' }; load(); };
      var n2 = document.getElementById('cs-new2'); if (n2) n2.onclick = function () { openCaseModal(null, d.modules); };
      body.querySelectorAll('tr[data-id]').forEach(function (tr) { tr.onclick = function () { openCaseDrawer(tr.getAttribute('data-id'), d.modules); }; });
    }
    function openCaseModal(c, modules) {
      Promise.all([Tax.load().catch(function () { return Tax.data; }), API.get('/api/requirements', {}).catch(function () { return { items: [] }; })]).then(function (res) {
        var reqs = res[1].items || [];
        UI.modal({
          title: c ? '编辑用例 ' + c.code : '新建用例', width: 640, okText: c ? '保存' : '创建用例',
          body: '<div class="field"><label><i>*</i>标题</label><input type="text" id="cm-title" maxlength="120" value="' + esc(c ? c.title : '') + '"></div>' +
            '<div class="grid2"><div class="field"><label>所属模块</label>' + Tax.moduleField(c ? c.moduleId : null) + '</div>' +
            '<div class="field"><label>优先级</label><select id="cm-prio">' + ['P0', 'P1', 'P2', 'P3'].map(function (p) { return '<option' + ((c ? c.priority : 'P2') === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') + '</select></div></div>' +
            '<div class="grid2"><div class="field"><label>关联需求（可选）</label><select id="cm-req"><option value="">不关联需求</option>' + reqs.map(function (r) { return '<option value="' + r.id + '"' + (c && c.reqId === r.id ? ' selected' : '') + '>' + esc(r.code + ' ' + r.title) + '</option>'; }).join('') + '</select></div>' +
            '<div class="field"><label>标签（可多选，可现场新建）</label>' + Tax.tagField(c ? (c.tagIds || []) : []) + '</div></div>' +
            '<div class="field"><label>前置条件</label><textarea id="cm-pre" rows="2">' + esc(c ? c.precondition || '' : '') + '</textarea></div>' +
            '<div class="field"><label>步骤（操作 → 预期）</label><div id="cm-steps"></div><button type="button" class="btn btn-sm" id="cm-add">＋ 添加步骤</button></div>',
          onOpen: function (m) {
            Tax.bindModuleField(m); Tax.bindTagField(m);
            var steps = c && c.steps && c.steps.length ? c.steps.slice() : [{ op: '', exp: '' }];
            var box = m.querySelector('#cm-steps');
            function drawSteps() {
              box.innerHTML = '<table class="steps-tbl"><thead><tr><th style="width:22px">#</th><th>操作步骤</th><th>预期结果</th><th style="width:28px"></th></tr></thead><tbody>' + steps.map(function (s, i) {
                return '<tr><td>' + (i + 1) + '</td><td><textarea rows="1" data-op="' + i + '" style="border:0;padding:2px 4px">' + esc(s.op) + '</textarea></td><td><textarea rows="1" data-exp="' + i + '" style="border:0;padding:2px 4px">' + esc(s.exp) + '</textarea></td><td><button type="button" class="btn-link" data-rm="' + i + '" style="color:var(--red)">删</button></td></tr>';
              }).join('') + '</tbody></table>';
              box.querySelectorAll('[data-op]').forEach(function (t) { t.oninput = function () { steps[+t.getAttribute('data-op')].op = t.value; }; });
              box.querySelectorAll('[data-exp]').forEach(function (t) { t.oninput = function () { steps[+t.getAttribute('data-exp')].exp = t.value; }; });
              box.querySelectorAll('[data-rm]').forEach(function (b) { b.onclick = function () { if (steps.length <= 1) { UI.toast('至少保留一条步骤', 'err'); return; } steps.splice(+b.getAttribute('data-rm'), 1); drawSteps(); }; });
            }
            drawSteps();
            m.querySelector('#cm-add').onclick = function () { steps.push({ op: '', exp: '' }); drawSteps(); };
          },
          onOk: function (m) {
            var title = m.querySelector('#cm-title').value.trim(); if (!title) { UI.toast('请填写用例标题', 'err'); return false; }
            var steps = []; m.querySelectorAll('[data-op]').forEach(function (t, i) { var exp = m.querySelector('[data-exp="' + i + '"]'); steps.push({ op: t.value, exp: exp ? exp.value : '' }); });
            var payload = { title: title, moduleId: Tax.selectedModuleId(m), priority: m.querySelector('#cm-prio').value, precondition: m.querySelector('#cm-pre').value, steps: steps, reqId: m.querySelector('#cm-req').value || null, tagIds: Tax.selectedTagIds(m) };
            var p = c ? API.put('/api/cases/' + c.id, payload) : API.post('/api/cases', payload);
            return p.then(function (r) { UI.toast(c ? '用例已保存' : '用例 ' + r['case'].code + ' 已创建', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); return false; });
          }
        });
      });
    }
    function openCaseDrawer(id, modules) {
      API.get('/api/cases', {}).then(function (all) {
        var c = all.items.filter(function (x) { return x.id === id; })[0];
        if (!c) { UI.toast('用例不存在或已删除', 'err'); return; }
        var d = UI.drawer({ header: '<span class="code" style="font-family:Consolas,monospace;color:var(--muted)">' + esc(c.code) + '</span>' + UI.statusTag(c.status) + UI.statusTag(c.lastResult || '未执行') });
        d.setBody('<div class="loading">加载中…</div>');
        function render(runs) {
          var steps = (c.steps || []).map(function (s, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(s.op) + '</td><td>' + esc(s.exp) + '</td></tr>'; }).join('');
          var mod = (all.modules || []).filter(function (m) { return m.id === c.moduleId; })[0];
          var runsHtml = runs.slice(0, 8).map(function (r) { return '<li><b>' + esc(r.byName) + '</b> 执行结果：' + UI.statusTag(r.result) + (r.actual ? '，实际：' + esc(r.actual) : '') + '<span class="at">' + UI.fmt(r.at) + '</span></li>'; }).join('');
          d.setBody('<h3 style="margin:2px 0 10px;font-size:15px">' + esc(c.title) + '</h3>' +
            '<div class="card pad" style="background:#F7F9FC;border-color:#E7ECF4;margin-bottom:10px"><div class="kv"><div class="k">所属模块</div><div>' + esc(mod ? mod.name : '未分类') + '</div><div class="k">标签</div><div>' + (Tax.tagChips(c.tagIds) || '<span class="sub">无</span>') + '</div><div class="k">优先级</div><div>' + esc(c.priority) + '</div><div class="k">最近执行</div><div>' + (c.lastRunAt ? UI.fmt(c.lastRunAt) + ' · ' + esc(c.lastRunBy || '') : '尚未执行') + '</div></div></div>' +
            '<div class="sec-title">前置条件</div><div style="white-space:pre-wrap;margin-bottom:6px">' + (esc(c.precondition) || '<span class="sub">无</span>') + '</div>' +
            '<div class="sec-title">步骤</div>' + (steps ? '<table class="steps-tbl"><thead><tr><th style="width:24px">#</th><th>操作步骤</th><th>预期结果</th></tr></thead><tbody>' + steps + '</tbody></table>' : '<div class="sub">暂无步骤</div>') +
            '<div class="sec-title">执行面板</div>' +
            (canRun && c.status === '启用' ?
              '<div class="card pad"><div class="field"><label>实际结果 / 备注</label><textarea id="ex-actual" rows="2" placeholder="记录实际观察到的现象"></textarea></div>' +
              '<div class="row"><button class="btn" data-res="通过">通过</button><button class="btn" data-res="失败">失败</button><button class="btn" data-res="阻塞">阻塞</button></div>' +
              '<div class="row" style="margin-top:8px"><span class="sub">选择结果后即写入执行记录；失败后可一键转BUG。</span></div>' +
              (c.lastResult === '失败' ? '<div class="row" style="margin-top:8px"><button class="btn btn-pri btn-sm" id="ex-tobug">失败 → 转BUG（带入用例编号与步骤）</button></div>' : '') + '</div>'
              : '<div class="banner">' + (c.status === '停用' ? '该用例已停用，不能执行。' : '你没有「执行与打标」权限，执行面板只读。') + '</div>') +
            '<div class="sec-title">执行历史</div>' + (runsHtml ? '<ul class="hist">' + runsHtml + '</ul>' : '<div class="sub">暂无执行记录</div>'));
          d.body.querySelectorAll('[data-res]').forEach(function (b) {
            b.onclick = function () {
              var res = b.getAttribute('data-res'), actual = d.body.querySelector('#ex-actual').value.trim();
              if (res !== '通过' && !actual) { UI.toast('选择「' + res + '」时请填写实际结果，便于定位问题', 'err'); return; }
              API.post('/api/cases/' + c.id + '/run', { result: res, actual: actual }).then(function (nd) {
                UI.toast(c.code + ' 执行结果：' + res, res === '失败' ? 'warn' : 'ok');
                c = nd['case'];
                API.get('/api/cases/' + c.id + '/runs').then(function (r) { render(r.runs); load(); });
              }, function (e) { UI.toast(e.message, 'err'); });
            };
          });
          var tb = d.body.querySelector('#ex-tobug'); if (tb) tb.onclick = function () {
            var actual = d.body.querySelector('#ex-actual') ? d.body.querySelector('#ex-actual').value.trim() : '';
            var stepsText = (c.steps || []).map(function (s, i) { return (i + 1) + '. ' + s.op + '（预期：' + s.exp + '）'; }).join('\n');
            App.openBugCreate({ title: '[' + c.code + '] ' + c.title + ' 执行失败', desc: (c.precondition ? '前置条件：' + c.precondition + '\n' : '') + (actual ? '实际结果：' + actual : ''), steps: stepsText, caseId: c.id, caseCode: c.code, reqId: c.reqId || null }, function (nb) { API.get('/api/cases/' + c.id + '/runs').then(function (r) { render(r.runs); }); load(); });
            d.close();
          };
          var footer = '';
          if (canManage) footer += '<button class="btn" id="c-edit">编辑</button><button class="btn" id="c-toggle">' + (c.status === '启用' ? '停用用例' : '启用用例') + '</button>';
          d.setFooter(footer || '<span class="sub">你当前只能查看</span>');
          var ce = d.footer.querySelector('#c-edit'); if (ce) ce.onclick = function () { d.close(); openCaseModal(c, all.modules); };
          var ct = d.footer.querySelector('#c-toggle'); if (ct) ct.onclick = function () {
            API.post('/api/cases/' + c.id + '/toggle').then(function (nd) { UI.toast('已' + (nd['case'].status === '启用' ? '启用' : '停用') + '用例', 'ok'); c = nd['case']; render(runs); load(); }, function (e) { UI.toast(e.message, 'err'); });
          };
        }
        API.get('/api/cases/' + c.id + '/runs').then(function (r) { render(r.runs); }, function () { render([]); });
      });
    }
    /* ---------- 导入用例（CSV → 预览 → 确认） ---------- */
    function openImport() {
      var preview = null;
      UI.modal({
        title: '导入用例（CSV）', width: 700, okText: '确认导入',
        body: '<div class="banner" style="display:block">CSV 列顺序：<b>标题*、所属模块、优先级(P0-P3)、前置条件、操作步骤、预期结果</b>。<br>标题留空的行视为上一条用例的下一步骤；首行表头会自动跳过。可粘贴文本或选择 .csv 文件（UTF-8）。</div>' +
          '<div class="field"><label>CSV 文件（可选）</label><input type="file" id="im-file" accept=".csv,text/csv" style="height:auto;padding:4px"></div>' +
          '<div class="field"><label>CSV 内容</label><textarea id="im-csv" rows="8" placeholder="标题,所属模块,优先级,前置条件,操作步骤,预期结果&#10;登录成功,账号,P0,已注册账号,输入正确的账号密码并提交,进入工作台"></textarea></div>' +
          '<div class="row" style="margin-bottom:8px"><button type="button" class="btn btn-sm" id="im-preview">校验并预览</button><span class="sub" id="im-hint">先点「校验并预览」，确认可导入条数后再点「确认导入」</span></div>' +
          '<div id="im-result"></div>',
        onOpen: function (m) {
          var ta = m.querySelector('#im-csv'), res = m.querySelector('#im-result');
          m.querySelector('#im-file').onchange = function () {
            var f = this.files && this.files[0]; if (!f) return;
            var r = new FileReader();
            r.onload = function () { ta.value = String(r.result || ''); preview = null; res.innerHTML = ''; };
            r.onerror = function () { UI.toast('读取文件失败', 'err'); };
            r.readAsText(f, 'utf-8');
          };
          m.querySelector('#im-preview').onclick = function () {
            var csv = ta.value;
            if (!csv.replace(/\s/g, '')) { UI.toast('请粘贴 CSV 内容或选择文件', 'err'); return; }
            API.post('/api/cases/import/preview', { csv: csv }).then(function (d) {
              preview = d;
              var rows = d.items.map(function (it) {
                return '<tr><td>' + it.line + '</td><td>' + esc(it.title || '（空）') + '</td><td>' + esc(it.moduleName || '—') + (it.moduleNew ? ' <span class="tag orange">新建</span>' : '') + '</td><td>' + esc(it.priority) + '</td><td>' + it.stepCount + '</td><td>' + (it.ok ? '<span class="tag green">可导入</span>' : '<span class="tag red">跳过</span> <span class="sub">' + esc(it.reason || '') + '</span>') + '</td></tr>';
              }).join('');
              res.innerHTML = '<div class="banner' + (d.addCount ? '' : ' warn') + '" style="display:block">可导入 <b>' + d.addCount + '</b> 条，跳过 <b>' + d.skipCount + '</b> 条' +
                (d.newModules && d.newModules.length ? '；将新建模块：' + d.newModules.map(function (x) { return esc(x); }).join('、') + (d.canCreateModule ? '' : '（你没有「维护标签与模块」权限，这些新模块名会被忽略）') : '') + '</div>' +
                '<div class="card" style="overflow:auto;max-height:230px"><table class="tbl"><thead><tr><th style="width:40px">行</th><th>标题</th><th style="width:110px">模块</th><th style="width:52px">优先级</th><th style="width:48px">步骤</th><th style="width:150px">校验</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
            }, function (e) { UI.toast(e.message, 'err'); });
          };
        },
        onOk: function () {
          if (!preview) { UI.toast('请先点「校验并预览」', 'err'); return false; }
          if (!preview.addCount) { UI.toast('没有可导入的用例，请检查 CSV 内容', 'err'); return false; }
          return API.post('/api/cases/import/commit', { items: preview.items }).then(function (r) {
            UI.toast('已导入 ' + r.created + ' 条' + (r.skipped && r.skipped.length ? '，跳过 ' + r.skipped.length + ' 条' : ''), 'ok');
            load();
          }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    /* ---------- 逐条执行 ---------- */
    function startExec(d) {
      var list = (d.items || []).filter(function (c) { return c.status === '启用'; });
      if (!list.length) { UI.toast('当前筛选结果里没有可执行的用例（停用用例不参与执行）', 'err'); return; }
      var queue = list.filter(function (c) { return (c.lastResult || '未执行') === '未执行'; }).concat(list.filter(function (c) { return (c.lastResult || '未执行') !== '未执行'; }));
      var idx = 0, stats = { pass: 0, fail: 0, block: 0 }, failed = [];
      UI.modal({
        title: '逐条执行用例', width: 720, maskClose: false,
        footer: '<span class="sub" id="ex-tip" style="margin-right:auto">执行结果即时保存</span><button class="btn" data-x="cancel">结束执行</button>',
        body: '<div id="ex-box"></div>',
        onCancel: function () { load(); },
        onOpen: function (m, close) { drawExec(m, close); }
      });
      function drawExec(m, close) {
        var box = m.querySelector('#ex-box');
        var tip = m.querySelector('#ex-tip');
        if (tip) tip.textContent = '已执行 ' + (stats.pass + stats.fail + stats.block) + ' / ' + queue.length + ' · 通过 ' + stats.pass + ' · 失败 ' + stats.fail + ' · 阻塞 ' + stats.block;
        if (idx >= queue.length) {
          box.innerHTML = '<div class="banner" style="display:block">本轮执行完成：共 ' + queue.length + ' 条，通过 <b>' + stats.pass + '</b> 条，失败 <b>' + stats.fail + '</b> 条，阻塞 <b>' + stats.block + '</b> 条。</div>' +
            (failed.length ? '<div class="sec-title">失败用例（可一键转BUG）</div>' + failed.map(function (f) {
              return '<div class="row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--line)"><span><span class="code">' + esc(f.code) + '</span> ' + esc(f.title) + '</span><button class="btn btn-sm" data-tobug="' + esc(f.id) + '">转BUG</button></div>';
            }).join('') : '<div class="sub" style="margin-top:8px">本轮没有失败用例。</div>');
          box.querySelectorAll('[data-tobug]').forEach(function (b) {
            b.onclick = function () {
              var fid = b.getAttribute('data-tobug');
              var f = failed.filter(function (x) { return x.id === fid; })[0];
              if (!f) return;
              close(); load();
              var stepsText = (f.steps || []).map(function (s, i) { return (i + 1) + '. ' + s.op + '（预期：' + s.exp + '）'; }).join('\n');
              App.openBugCreate({ title: '[' + f.code + '] ' + f.title + ' 执行失败', desc: (f.precondition ? '前置条件：' + f.precondition + '\n' : '') + (f.actual ? '实际结果：' + f.actual : ''), steps: stepsText, caseId: f.id, caseCode: f.code, reqId: f.reqId || null }, function () { load(); });
            };
          });
          return;
        }
        var c = queue[idx];
        var pct = Math.round(idx / queue.length * 100);
        var steps = (c.steps || []).map(function (s, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(s.op) + '</td><td>' + esc(s.exp) + '</td></tr>'; }).join('');
        var mn = Tax.moduleName(c.moduleId);
        box.innerHTML = '<div class="progbar" style="margin-bottom:8px"><i style="width:' + pct + '%"></i></div>' +
          '<div class="row" style="justify-content:space-between;margin-bottom:8px"><span class="sub">第 ' + (idx + 1) + ' / ' + queue.length + ' 条</span><span class="sub">' + (c.lastResult && c.lastResult !== '未执行' ? '上次结果：' + esc(c.lastResult) : '尚未执行') + '</span></div>' +
          '<div class="card pad" style="margin-bottom:10px"><div class="row" style="justify-content:space-between"><b><span class="code">' + esc(c.code) + '</span> ' + esc(c.title) + '</b>' + UI.prioTag(c.priority) + '</div>' +
          '<div class="sub" style="margin-top:4px">所属模块：' + esc(mn || '未分类') + (c.tagIds && c.tagIds.length ? ' · 标签：' + Tax.tagChips(c.tagIds) : '') + (c.reqCode ? ' · 关联需求：' + esc(c.reqCode) : '') + '</div></div>' +
          (c.precondition ? '<div class="sec-title">前置条件</div><div style="white-space:pre-wrap;margin-bottom:8px">' + esc(c.precondition) + '</div>' : '') +
          '<div class="sec-title">步骤</div>' + (steps ? '<table class="steps-tbl" style="margin-bottom:10px"><thead><tr><th style="width:24px">#</th><th>操作步骤</th><th>预期结果</th></tr></thead><tbody>' + steps + '</tbody></table>' : '<div class="sub" style="margin-bottom:10px">暂无可执行步骤</div>') +
          '<div class="field" id="ex-actual-wrap"><label>实际结果 <span class="sub">（选择「失败 / 阻塞」时必填）</span></label><textarea id="ex-actual" rows="2" placeholder="记录实际观察到的现象"></textarea></div>' +
          '<div class="row"><button class="btn btn-pri" data-res="通过">通过</button><button class="btn" data-res="失败">失败</button><button class="btn" data-res="阻塞">阻塞</button><button class="btn-link" id="ex-skip" style="margin-left:auto">跳过此条</button></div>';
        var wrap = box.querySelector('#ex-actual-wrap'), ta = box.querySelector('#ex-actual');
        ta.oninput = function () { wrap.classList.remove('need-actual'); };
        box.querySelectorAll('[data-res]').forEach(function (btn) {
          btn.onclick = function () {
            var res = btn.getAttribute('data-res');
            var actual = ta.value.trim();
            if (res !== '通过' && !actual) {
              // 失败 / 阻塞时自动展开并聚焦实际结果输入
              wrap.classList.add('need-actual');
              ta.rows = 3; ta.focus();
              UI.toast('选择「' + res + '」时请填写实际结果，便于定位问题', 'err');
              return;
            }
            btn.disabled = true;
            API.post('/api/cases/' + c.id + '/run', { result: res, actual: actual }).then(function (nd) {
              c.lastResult = nd['case'].lastResult;
              if (res === '通过') stats.pass++;
              else if (res === '失败') { stats.fail++; failed.push({ id: c.id, code: c.code, title: c.title, steps: c.steps || [], reqId: c.reqId || null, precondition: c.precondition || '', actual: actual }); }
              else stats.block++;
              idx++;
              drawExec(m, close);
              load();
            }, function (e) { btn.disabled = false; UI.toast(e.message, 'err'); });
          };
        });
        var sk = box.querySelector('#ex-skip');
        if (sk) sk.onclick = function () { idx++; drawExec(m, close); };
      }
    }
    document.getElementById('cs-export').onclick = function () { API.download('/api/export/cases', query()); };
    document.getElementById('cs-import').onclick = function () { openImport(); };
    document.getElementById('cs-run').onclick = function () {
      if (!lastData) { UI.toast('数据加载中，请稍候', 'err'); return; }
      startExec(lastData);
    };
    document.getElementById('cs-new').onclick = function () { openCaseModal(null, lastData ? lastData.modules : []); };
    load();
  };

  w.ViewBugs = ViewBugs; w.ViewKanban = ViewKanban; w.ViewCases = ViewCases;
})(window);
