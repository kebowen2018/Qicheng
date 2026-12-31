/* 项目甘特 / 需求 / 迭代与版本 */
(function (w) {
  var esc = UI.esc;
  function users() { return (App.state.meta.users || []).filter(function (u) { return u.status === 'active'; }); }
  function userOpts(sel, emptyLabel) {
    return '<option value="">' + esc(emptyLabel || '未指派') + '</option>' + users().map(function (u) { return '<option value="' + u.id + '"' + (u.id === sel ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('');
  }
  function d2(s) { var a = String(s).split('-'); return Date.UTC(+a[0], +a[1] - 1, +a[2]); }
  function addDays(s, n) { var t = d2(s) + n * 86400000; var d = new Date(t); var p = function (x) { return x < 10 ? '0' + x : '' + x; }; return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()); }
  function diffDays(a, b) { return Math.round((d2(b) - d2(a)) / 86400000); }

  /* ================= 项目甘特 ================= */
  var ViewGantt = { st: { tasks: [], bugs: {}, reqs: [], depMap: {}, onlyCritical: false, gran: 'day', zoom: 1 } };
  ViewGantt.relayout = function () { if (ViewGantt.st.tasks.length) ViewGantt.paint(); };
  ViewGantt.render = function (el, q) {
    var canEdit = App.can('project.edit');
    el.innerHTML = '<div class="page-head"><div class="row"><h1 class="h1">项目甘特</h1><span class="sub" id="gt-sub">加载中…</span></div>' +
      '<div class="row">' +
      (App.can('export.data') ? '<button class="btn" id="gt-export">导出 CSV</button><button class="btn" id="gt-export-img">导出图片</button>' : '') +
      (App.can('tag.manage') ? '<button class="btn" id="gt-tax">维护标签与模块</button>' : '') +
      (canEdit ? '<button class="btn btn-pri" id="gt-new">＋ 新建任务</button>' : '') + '</div></div>' +
      '<div class="filters">' +
      '<label class="row" style="gap:5px;font-size:12.5px"><input type="checkbox" id="gt-crit"> 仅看关键路径</label>' +
      '<span class="right"></span>' +
      '<select id="gt-gran"><option value="day">时间粒度：日</option><option value="week">时间粒度：周</option></select>' +
      '<button class="btn btn-sm" id="gt-zoom-out" title="缩小">－</button><button class="btn btn-sm" id="gt-zoom-in" title="放大">＋</button>' +
      '<button class="btn btn-sm" id="gt-today">回到今天</button></div>' +
      '<div id="gt-body">' + UI.skelRows(6) + '</div>' +
      '<div class="legend"><span><i style="background:var(--pri2)"></i>进行中任务</span><span><i style="background:var(--green)"></i>已完成</span><span><i style="background:var(--red)"></i>已逾期</span><span><i style="background:var(--purple)"></i>里程碑</span>' +
      '<span><b style="color:var(--red);font-size:11px;border:1px solid var(--red);border-radius:8px;padding:0 5px;margin-right:4px">3</b>任务未关闭BUG数（不可点击，数字为 0 不显示，≥10 显示 9+）</span></div>';
    var body = document.getElementById('gt-body');
    function load() {
      Promise.all([API.get('/api/tasks'), API.get('/api/bugs', { open: '1', size: 200 })]).then(function (res) {
        var t = res[0];
        ViewGantt.st.tasks = t.items || [];
        ViewGantt.st.reqs = t.requirements || [];
        ViewGantt.st.tax = t;
        var counts = {};
        (res[1].items || []).forEach(function (b) { if (b.taskId) counts[b.taskId] = (counts[b.taskId] || 0) + 1; });
        ViewGantt.st.bugs = counts;
        document.getElementById('gt-sub').textContent = '共 ' + ViewGantt.st.tasks.length + ' 个任务 · 今天 ' + App.state.meta.today;
        ViewGantt.paint();
      }).catch(function (e) { if (e.code !== 'UNAUTH') body.innerHTML = UI.errorBox(e.message, 'gt-retry'); var b = document.getElementById('gt-retry'); });
    }
    document.getElementById('gt-gran').onchange = function () { ViewGantt.st.gran = this.value; ViewGantt.paint(); };
    document.getElementById('gt-crit').onchange = function () { ViewGantt.st.onlyCritical = this.checked; ViewGantt.paint(); };
    document.getElementById('gt-zoom-in').onclick = function () { ViewGantt.st.zoom = Math.min(2, ViewGantt.st.zoom + 0.25); ViewGantt.paint(); };
    document.getElementById('gt-zoom-out').onclick = function () { ViewGantt.st.zoom = Math.max(0.5, ViewGantt.st.zoom - 0.25); ViewGantt.paint(); };
    document.getElementById('gt-today').onclick = function () { var g = document.getElementById('gantt-scroll'); var td = document.getElementById('g-today-line'); if (g && td) g.scrollLeft = Math.max(0, td.offsetLeft - 300); };
    document.getElementById('gt-new') && (document.getElementById('gt-new').onclick = function () { openTaskModal(null); });
    var ex = document.getElementById('gt-export'); if (ex) ex.onclick = function () { API.download('/api/export/tasks', { critical: ViewGantt.st.onlyCritical ? '1' : '' }); };
    var exi = document.getElementById('gt-export-img'); if (exi) exi.onclick = function () { exportGanttImage(); };
    var taxBtn = document.getElementById('gt-tax'); if (taxBtn) taxBtn.onclick = function () { if (w.Tax) Tax.openManage(); };
    load();
    if (q.task) {
      var t0 = setInterval(function () { if (ViewGantt.st.tasks.length) { clearInterval(t0); var t = ViewGantt.st.tasks.filter(function (x) { return x.id === q.task; })[0]; if (t) openTaskDrawer(t); } }, 200);
      setTimeout(function () { clearInterval(t0); }, 5000);
    }
  };
  /* 关键路径：基于依赖与工期做前向/后向计算，返回在最长链上的任务 id 集合 */
  function criticalSet(tasks) {
    var map = {}; tasks.forEach(function (t) { map[t.id] = t; });
    var memo = {};
    function ef(t) {
      if (memo[t.id] !== undefined) return memo[t.id];
      memo[t.id] = -1;
      var maxDep = 0;
      (t.depIds || []).forEach(function (d) { var x = map[d]; if (x && memo[x.id] !== -1) maxDep = Math.max(maxDep, ef(x)); });
      var dur = diffDays(t.start, t.end) + 1;
      memo[t.id] = maxDep + Math.max(1, dur);
      return memo[t.id];
    }
    var total = 0; tasks.forEach(function (t) { total = Math.max(total, ef(t)); });
    var set = {}; var cur = total;
    tasks.forEach(function (t) { if (ef(t) === cur) set[t.id] = true; });
    return set;
  }
  /* 导出当前甘特视图为 PNG（纯 Canvas 绘制，不引入任何前端依赖） */
  function exportGanttImage() {
    var st = ViewGantt.st;
    if (!st.tasks || !st.tasks.length) { UI.toast('还没有任务，无法导出图片', 'warn'); return; }
    var today = App.state.meta.today;
    var crit = criticalSet(st.tasks);
    var list = st.tasks.slice();
    if (st.onlyCritical) list = list.filter(function (t) { return crit[t.id]; });
    var min = today, max = today;
    st.tasks.forEach(function (t) { if (t.start < min) min = t.start; if (t.end > max) max = t.end; });
    var start = addDays(min, -2), end = addDays(max, 6);
    var totalDays = diffDays(start, end) + 1;
    var dayW = 20, leftW = 330, rowH = 28, headH = 64, titleH = 46;
    var gridTop = titleH + headH;
    var W = leftW + totalDays * dayW + 16;
    var H = gridTop + list.length * rowH + 52;
    var scale = 2;
    var cv = document.createElement('canvas');
    cv.width = W * scale; cv.height = H * scale;
    var c = cv.getContext('2d');
    c.scale(scale, scale);
    c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#2F5597'; c.font = 'bold 16px "Microsoft YaHei", Arial, sans-serif';
    c.fillText('项目甘特 · 启程', 16, 28);
    c.fillStyle = '#6B7789'; c.font = '11px "Microsoft YaHei", Arial, sans-serif';
    c.fillText('导出日期 ' + today + ' · 任务 ' + list.length + ' 项' + (st.onlyCritical ? ' · 仅关键路径' : ''), 140, 28);
    c.fillStyle = '#EEF3FB'; c.fillRect(0, titleH, W, headH);
    c.strokeStyle = '#D6DCE5'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, titleH + 0.5); c.lineTo(W, titleH + 0.5); c.moveTo(0, gridTop - 0.5); c.lineTo(W, gridTop - 0.5); c.stroke();
    c.fillStyle = '#2F5597'; c.font = 'bold 12px "Microsoft YaHei", Arial, sans-serif';
    c.fillText('任务', 10, titleH + 24);
    c.fillText('负责人', leftW - 118, titleH + 24);
    c.font = '11px "Microsoft YaHei", Arial, sans-serif';
    var prevYm = '';
    for (var i = 0; i < totalDays; i++) {
      var ds = addDays(start, i);
      var x = leftW + i * dayW;
      c.strokeStyle = (ds === today) ? '#C00000' : '#EDF0F5';
      c.beginPath(); c.moveTo(x + 0.5, titleH + 22); c.lineTo(x + 0.5, gridTop + list.length * rowH); c.stroke();
      var ym = ds.slice(0, 7);
      if (ym !== prevYm) {
        prevYm = ym;
        c.fillStyle = '#2F5597'; c.fillText(ym, x + 4, titleH + 16);
        if (i > 0) { c.strokeStyle = '#D6DCE5'; c.beginPath(); c.moveTo(x + 0.5, titleH); c.lineTo(x + 0.5, titleH + 22); c.stroke(); }
      }
      c.fillStyle = ds === today ? '#C00000' : '#6B7789';
      c.fillText(String(+ds.slice(8, 10)), x + 4, titleH + 36);
    }
    c.strokeStyle = '#D6DCE5'; c.beginPath(); c.moveTo(W - 0.5, titleH); c.lineTo(W - 0.5, gridTop + list.length * rowH); c.stroke();
    list.forEach(function (t, idx) {
      var y = gridTop + idx * rowH;
      if (idx % 2 === 1) { c.fillStyle = '#FAFBFD'; c.fillRect(0, y, W, rowH); }
      c.strokeStyle = '#EDF0F5'; c.beginPath(); c.moveTo(0, y + rowH - 0.5); c.lineTo(W, y + rowH - 0.5); c.stroke();
      c.fillStyle = '#233142'; c.font = '12px "Microsoft YaHei", Arial, sans-serif';
      var title = String(t.title || '');
      while (title.length > 1 && c.measureText(title).width > 192) title = title.slice(0, -1);
      if (title !== t.title) title = title.slice(0, -1) + '…';
      c.fillText(title, 10, y + 18);
      c.fillStyle = '#6B7789'; c.font = '11px "Microsoft YaHei", Arial, sans-serif';
      c.fillText(String(App.userName(t.ownerId) || '—'), leftW - 118, y + 18);
      c.fillText(t.start.slice(5) + '~' + t.end.slice(5), leftW - 56, y + 18);
      var bx = leftW + Math.max(0, diffDays(start, t.start)) * dayW;
      var bw = Math.max(dayW, (diffDays(t.start, t.end) + 1) * dayW) - 2;
      var color = t.milestone ? '#7030A0' : (t.progress >= 100 ? '#2E7D32' : (t.end < today ? '#C00000' : '#4472C4'));
      if (t.milestone) {
        c.fillStyle = color;
        var cx = bx + bw / 2, cy = y + rowH / 2, r = 6;
        c.beginPath(); c.moveTo(cx, cy - r); c.lineTo(cx + r, cy); c.lineTo(cx, cy + r); c.lineTo(cx - r, cy); c.closePath(); c.fill();
      } else {
        c.fillStyle = color; c.fillRect(bx, y + 6, bw, rowH - 12);
        if ((t.progress || 0) > 0 && (t.progress || 0) < 100) {
          c.fillStyle = 'rgba(255,255,255,.45)'; c.fillRect(bx, y + 6, bw * (t.progress || 0) / 100, rowH - 12);
        }
        if (st.onlyCritical) { c.strokeStyle = '#C00000'; c.lineWidth = 1.5; c.strokeRect(bx - 1, y + 5, bw + 2, rowH - 10); c.lineWidth = 1; }
        var bc = st.bugs[t.id] || 0;
        if (bc > 0) { c.fillStyle = '#C00000'; c.font = 'bold 10px Arial'; c.fillText(bc >= 10 ? '9+' : String(bc), bx + bw + 2, y + 17); c.font = '11px "Microsoft YaHei", Arial, sans-serif'; }
      }
    });
    var ly = gridTop + list.length * rowH + 22, lx = 12;
    c.font = '11px "Microsoft YaHei", Arial, sans-serif';
    [['#4472C4', '进行中任务'], ['#2E7D32', '已完成'], ['#C00000', '已逾期'], ['#7030A0', '里程碑']].forEach(function (it) {
      c.fillStyle = it[0]; c.fillRect(lx, ly - 8, 10, 10);
      c.fillStyle = '#6B7789'; c.fillText(it[1], lx + 14, ly);
      lx += 14 + c.measureText(it[1]).width + 18;
    });
    c.fillStyle = '#C00000'; c.fillText('红字 = 任务未关闭BUG数（≥10 显示 9+）', lx, ly);
    var a = document.createElement('a');
    a.download = '启程-项目甘特-' + today + '.png';
    a.href = cv.toDataURL('image/png');
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    UI.toast('已导出甘特图片', 'ok');
  }
  ViewGantt.paint = function () {
    var st = ViewGantt.st, body = document.getElementById('gt-body');
    if (!body || !st.tasks) return;
    if (!st.tasks.length) { body.innerHTML = '<div class="card">' + UI.empty('还没有任务，新建第一个任务', App.can('project.edit') ? '<button class="btn btn-pri btn-sm" id="gt-new2">＋ 新建任务</button>' : '') + '</div>'; var b2 = document.getElementById('gt-new2'); if (b2) b2.onclick = function () { openTaskModal(null); }; return; }
    var today = App.state.meta.today;
    var min = today, max = today;
    st.tasks.forEach(function (t) { if (t.start < min) min = t.start; if (t.end > max) max = t.end; });
    // 周粒度按周一补齐起点
    var start = addDays(min, -2), end = addDays(max, 6);
    var totalDays = diffDays(start, end) + 1;
    var dayW = (st.gran === 'week' ? 14 : 28) * st.zoom;
    if (st.gran === 'week') start = addDays(start, -(new Date(d2(start)).getUTCDay() || 7) + 1);
    totalDays = diffDays(start, end) + 1;
    var crit = criticalSet(st.tasks);
    var list = st.tasks.slice();
    if (st.onlyCritical) list = list.filter(function (t) { return crit[t.id]; });
    // 表头
    var months = [], dayCols = [], curM = '';
    for (var i = 0; i < totalDays; i++) {
      var ds = addDays(start, i);
      var ym = ds.slice(0, 7);
      if (ym !== curM) { months.push({ ym: ym, n: 0 }); curM = ym; }
      months[months.length - 1].n++;
      if (st.gran === 'day') dayCols.push('<span class="' + (ds === today ? 'today' : '') + '" style="width:' + dayW + 'px">' + (+ds.slice(8, 10)) + '</span>');
    }
    if (st.gran === 'week') {
      dayCols = [];
      for (var j = 0; j < totalDays; j += 7) dayCols.push('<span style="width:' + (7 * dayW) + 'px">' + addDays(start, j).slice(5) + '</span>');
    }
    var head = '<div class="g-month">' + months.map(function (m) { return '<span style="width:' + (m.n * dayW) + 'px">' + m.ym + '</span>'; }).join('') + '</div>' +
      '<div class="g-day">' + dayCols.join('') + '</div>';
    var rowsLeft = '', rowsRight = '';
    list.forEach(function (t) {
      var own = App.userName(t.ownerId);
      rowsLeft += '<div class="grow-row ' + (t.milestone ? 'ms' : '') + '" data-id="' + t.id + '"><span class="tname" title="' + esc(t.title) + '">' + esc(t.title) + '</span><span class="own">' + esc(own) + '</span></div>';
      var left = Math.max(0, diffDays(start, t.start)) * dayW;
      var w = Math.max(dayW, (diffDays(t.start, t.end) + 1) * dayW);
      var cls = 'bar' + (t.milestone ? ' ms' : (t.progress >= 100 ? ' done' : (t.end < today ? ' overdue' : '')));
      var bc = st.bugs[t.id] || 0;
      var badge = '';
      if (bc > 0) badge = dayW < 20 ? '<span class="bugdot" title="未关闭BUG ' + bc + '"></span>' : '<span class="bugbadge" data-bugbadge="' + t.id + '" title="未关闭BUG ' + bc + ' 个，点击查看">' + (bc >= 10 ? '9+' : bc) + '</span>';
      var dep = (t.depIds || []).length ? '<span class="dep" title="依赖前置任务"></span>' : '';
      var label = w > 60 ? esc(t.title) : '';
      rowsRight += '<div class="g-row" data-id="' + t.id + '"><div class="bar ' + cls.replace('bar ', '') + '" data-bar="' + t.id + '" draggable="false" style="left:' + left + 'px;width:' + w + 'px;' + (st.onlyCritical ? 'box-shadow:0 0 0 2px rgba(192,0,0,.55);' : '') + '">' +
        '<span class="prog" style="width:' + (t.progress || 0) + '%"></span>' + dep + '<span style="position:relative">' + label + '</span>' + badge + '</div></div>';
    });
    body.innerHTML = '<div class="gantt-wrap" id="gantt-scroll"><div class="gantt-left"><div class="gantt-head">任务<span class="right sub">' + list.length + ' 项</span></div><div id="gt-left">' + rowsLeft + '</div></div>' +
      '<div class="gantt-right" id="gt-right"><div style="width:' + (totalDays * dayW) + 'px;position:relative"><div class="gantt-head" style="display:block;padding:0;height:40px">' + head + '</div>' +
      '<div class="g-grid" style="width:' + (totalDays * dayW) + 'px;background-size:' + dayW + 'px 100%">' +
      '<div class="g-today" id="g-today-line" style="left:' + (diffDays(start, today) * dayW + dayW / 2) + 'px"></div>' + rowsRight + '</div></div></div></div>';
    // 事件
    body.querySelectorAll('.grow-row,.g-row').forEach(function (r) {
      r.onclick = function (e) {
        if (w.__dragMovedAt && Date.now() - w.__dragMovedAt < 250) return;
        var id = r.getAttribute('data-id');
        var badge = e.target.closest ? e.target.closest('[data-bugbadge]') : null;
        if (badge) { e.stopPropagation(); location.hash = '#/bugs?taskId=' + id + '&open=1'; return; }
        var t = st.tasks.filter(function (x) { return x.id === id; })[0];
        if (t) openTaskDrawer(t);
      };
    });
    // 拖动改期（有权限与数据范围）
    if (App.can('project.edit')) {
      body.querySelectorAll('[data-bar]').forEach(function (bar) {
        bar.addEventListener('mousedown', function (ev) {
          if (ev.target.closest && ev.target.closest('[data-bugbadge]')) return;
          var id = bar.getAttribute('data-bar');
          var t = st.tasks.filter(function (x) { return x.id === id; })[0];
          if (!t) return;
          if (App.state.role.scope !== 'all' && t.ownerId !== App.state.me.id && t.createdBy !== App.state.me.id) { UI.toast('只能调整指派给自己的任务', 'warn'); return; }
          ev.preventDefault();
          var startX = ev.clientX, origStart = t.start, origEnd = t.end, moved = 0;
          function mm(e2) { moved = Math.round((e2.clientX - startX) / dayW); bar.style.transform = 'translateX(' + (moved * dayW) + 'px)'; bar.style.opacity = '.8'; }
          function mu() {
            document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu);
            bar.style.opacity = ''; bar.style.transform = '';
            if (!moved) return;
            var ns = addDays(origStart, moved), ne = addDays(origEnd, moved);
            w.__dragMovedAt = Date.now();
            API.put('/api/tasks/' + id, { start: ns, end: ne }).then(function () { UI.toast('已调整排期：' + ns + ' ~ ' + ne, 'ok'); ViewGantt.render(document.getElementById('view'), {}); }, function (e) { UI.toast(e.message, 'err'); });
          }
          document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu);
        });
      });
    }
    var gs = document.getElementById('gantt-scroll');
    if (gs) { var td = document.getElementById('g-today-line'); if (td) gs.scrollLeft = 0; }
  };
  function openTaskDrawer(t) {
    var d = UI.drawer({ header: '<b style="color:var(--pri)">' + esc(t.title) + '</b>' + (t.milestone ? '<span class="tag purple">里程碑</span>' : '') });
    var canEdit = App.can('project.edit');
    function bodyHtml() {
      var req = (ViewGantt.st.reqs || []).filter(function (r) { return r.id === t.reqId; })[0];
      var bc = ViewGantt.st.bugs[t.id] || 0;
      return '<div class="kv" style="margin-bottom:12px"><div class="k">负责人</div><div>' + esc(App.userName(t.ownerId) || '未指派') + '</div>' +
        '<div class="k">起止日期</div><div>' + esc(t.start) + ' ~ ' + esc(t.end) + (t.end < App.state.meta.today && t.progress < 100 ? ' <span class="tag red">已逾期</span>' : '') + '</div>' +
        '<div class="k">完成度</div><div class="row"><div class="progbar" style="width:160px"><i style="width:' + (t.progress || 0) + '%"></i></div><span>' + (t.progress || 0) + '%</span></div>' +
        '<div class="k">关联需求</div><div>' + (req ? esc(req.code + ' ' + req.title) : '暂无') + '</div>' +
        '<div class="k">依赖任务</div><div>' + ((t.depIds || []).map(function (id) { var x = ViewGantt.st.tasks.filter(function (y) { return y.id === id; })[0]; return x ? esc(x.title) : ''; }).filter(Boolean).join('、') || '无') + '</div>' +
        '<div class="k">说明</div><div>' + esc(t.note || '—') + '</div></div>' +
        '<div class="sec-title">关联的未关闭BUG（' + bc + '）</div><div id="td-bugs"><div class="loading">加载中…</div></div>';
    }
    d.setBody(bodyHtml());
    API.get('/api/bugs', { taskId: t.id, open: '1', size: 50 }).then(function (r) {
      var box = d.body.querySelector('#td-bugs');
      if (!box) return;
      box.innerHTML = r.items.length ? '<table class="tbl"><thead><tr><th>编号</th><th>标题</th><th>严重</th><th>状态</th></tr></thead><tbody>' +
        r.items.map(function (b) { return '<tr class="click" data-bid="' + b.id + '"><td class="code">' + esc(b.code) + '</td><td><span class="ell">' + esc(b.title) + '</span></td><td>' + UI.sevTag(b.severity) + '</td><td>' + UI.statusTag(b.status) + '</td></tr>'; }).join('') + '</tbody></table>'
        : '<div class="sub">暂无未关闭BUG</div>';
      box.querySelectorAll('[data-bid]').forEach(function (tr) { tr.onclick = function () { App.openBugDetail(tr.getAttribute('data-bid')); }; });
    }).catch(function () { var box = d.body.querySelector('#td-bugs'); if (box) box.innerHTML = '<div class="sub">BUG加载失败</div>'; });
    if (canEdit) {
      var allowed = App.state.role.scope === 'all' || t.ownerId === App.state.me.id || t.createdBy === App.state.me.id;
      d.setFooter('<button class="btn btn-danger" id="td-del"' + (allowed ? '' : ' disabled title="只能删除指派给自己的任务"') + '>删除</button><span class="grow"></span><button class="btn" id="td-edit"' + (allowed ? '' : ' disabled title="只能编辑指派给自己的任务"') + '>编辑任务</button>');
      d.footer.querySelector('#td-edit').onclick = function () { openTaskModal(t, function () { d.close(); ViewGantt.render(document.getElementById('view'), {}); }); };
      d.footer.querySelector('#td-del').onclick = function () {
        UI.confirm({ title: '删除任务', text: '将删除任务「' + t.title + '」，关联BUG的任务关联会被清空。', okText: '删除任务', danger: true, onOk: function () { return API.del('/api/tasks/' + t.id).then(function () { UI.toast('已删除', 'ok'); d.close(); ViewGantt.render(document.getElementById('view'), {}); }); } });
      };
    }
  }
  function openTaskModal(t, onDone) {
    var reqs = ViewGantt.st.reqs || [];
    var deps = (ViewGantt.st.tasks || []).filter(function (x) { return !t || x.id !== t.id; });
    UI.modal({
      title: t ? '编辑任务' : '新建任务', width: 620, okText: t ? '保存' : '创建任务',
      body: '<div class="field"><label><i>*</i>任务名称</label><input type="text" id="tk-title" maxlength="100" value="' + esc(t ? t.title : '') + '"></div>' +
        '<div class="grid2"><div class="field"><label><i>*</i>开始日期</label><input type="date" id="tk-start" value="' + esc(t ? t.start : App.state.meta.today) + '"></div>' +
        '<div class="field"><label><i>*</i>结束日期</label><input type="date" id="tk-end" value="' + esc(t ? t.end : addDays(App.state.meta.today, 4)) + '"></div></div>' +
        '<div class="grid2"><div class="field"><label>负责人</label><select id="tk-owner">' + userOpts(t ? t.ownerId : '', '未指派') + '</select></div>' +
        '<div class="field"><label>完成度（0–100）</label><input type="number" id="tk-prog" min="0" max="100" value="' + (t ? t.progress : 0) + '"></div></div>' +
        '<div class="grid2"><div class="field"><label>关联需求</label><select id="tk-req"><option value="">不关联</option>' + reqs.map(function (r) { return '<option value="' + r.id + '"' + (t && t.reqId === r.id ? ' selected' : '') + '>' + esc(r.code + ' ' + r.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>类型</label><label class="row" style="gap:5px;height:34px"><input type="checkbox" id="tk-ms"' + (t && t.milestone ? ' checked' : '') + '> 里程碑（甘特图上显示为紫色菱形条）</label></div></div>' +
        '<div class="field"><label>依赖的前置任务（可多选，按住 Ctrl）</label><select id="tk-deps" multiple size="4" style="height:auto;padding:4px">' + deps.map(function (x) { return '<option value="' + x.id + '"' + (t && (t.depIds || []).indexOf(x.id) >= 0 ? ' selected' : '') + '>' + esc(x.title) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field"><label>说明</label><textarea id="tk-note" rows="2">' + esc(t ? t.note || '' : '') + '</textarea></div>',
      onOk: function (mask) {
        var depsSel = mask.querySelector('#tk-deps');
        var depIds = []; for (var i = 0; i < depsSel.options.length; i++) if (depsSel.options[i].selected) depIds.push(depsSel.options[i].value);
        var payload = {
          title: mask.querySelector('#tk-title').value.trim(), start: mask.querySelector('#tk-start').value, end: mask.querySelector('#tk-end').value,
          ownerId: mask.querySelector('#tk-owner').value || null, progress: Number(mask.querySelector('#tk-prog').value || 0),
          milestone: mask.querySelector('#tk-ms').checked, reqId: mask.querySelector('#tk-req').value || null, depIds: depIds, note: mask.querySelector('#tk-note').value
        };
        if (!payload.title) { UI.toast('请填写任务名称', 'err'); return false; }
        var p = t ? API.put('/api/tasks/' + t.id, payload) : API.post('/api/tasks', payload);
        return p.then(function () { UI.toast(t ? '任务已保存' : '任务已创建', 'ok'); if (onDone) onDone(); else ViewGantt.render(document.getElementById('view'), {}); }, function (e) { UI.toast(e.message, 'err'); return false; });
      }
    });
  }

  /* ================= 需求 ================= */
  var ViewReq = {};
  ViewReq.render = function (el, q) {
    var f = { status: q.status || '', priority: q.priority || '', ownerId: q.ownerId || '', moduleId: q.moduleId || '', tagId: q.tagId || '', kw: q.kw || '' };
    var canCreate = App.can('req.create'), canEdit = App.can('req.edit');
    var selected = {};
    el.innerHTML = '<div class="page-head"><div class="row"><h1 class="h1">需求</h1><span class="sub" id="rq-sub"></span></div><div class="row">' +
      (App.can('export.data') ? '<button class="btn" id="rq-export">导出 CSV</button>' : '') + (canCreate ? '<button class="btn btn-pri" id="rq-new">＋ 新建需求</button>' : '') + '</div></div>' +
      '<div id="rq-body">' + UI.skelRows(6) + '</div>';
    var body = document.getElementById('rq-body');
    function sync() { UI.setHash('requirements', f, true); }
    function curQ() { return { status: f.status, priority: f.priority, ownerId: f.ownerId, moduleId: f.moduleId, tagId: f.tagId, kw: f.kw }; }
    function load() {
      Promise.all([API.get('/api/requirements', f), Tax.load()]).then(function (res) { draw(res[0]); }).catch(function (e) { if (e.code !== 'UNAUTH') body.innerHTML = UI.errorBox(e.message, 'rq-retry'); var b = document.getElementById('rq-retry'); if (b) b.onclick = load; });
    }
    function selIds() { return Object.keys(selected).filter(function (k) { return selected[k]; }); }
    function resetF() { selected = {}; f = { status: '', priority: '', ownerId: '', moduleId: '', tagId: '', kw: '' }; sync(); }
    function draw(d) {
      document.getElementById('rq-sub').textContent = '共 ' + d.allCount + ' 条，未关闭 ' + d.openCount + ' 条' + (d.total !== d.allCount ? '；当前筛选 ' + d.total + ' 条' : '');
      var hasFilter = f.status || f.priority || f.ownerId || f.moduleId || f.tagId || f.kw;
      var ids = selIds();
      var rows = d.items.map(function (r) {
        return '<tr class="click" data-id="' + r.id + '">' +
          (canEdit ? '<td class="chk"><input type="checkbox" data-ck="' + r.id + '"' + (selected[r.id] ? ' checked' : '') + '></td>' : '') +
          '<td class="code">' + esc(r.code) + '</td>' +
          '<td><span class="ell" title="' + esc(r.title) + '">' + esc(r.title) + '</span></td>' +
          '<td>' + UI.statusTag(r.status) + '</td><td>' + UI.prioTag(r.priority) + '</td>' +
          '<td>' + esc(App.userName(r.ownerId) || '未指派') + '</td>' +
          '<td>' + esc(Tax.moduleName(r.moduleId) || '—') + '</td>' +
          '<td>' + (Tax.tagChips(r.tagIds) || '<span class="sub">—</span>') + '</td>' +
          '<td>' + r.taskCount + '</td>' +
          '<td>' + (r.openBugCount ? '<span class="tag red">' + r.openBugCount + ' 未关闭</span>' : (r.bugCount ? '<span class="sub">' + r.bugCount + ' 已关闭</span>' : '<span class="sub">—</span>')) + '</td>' +
          '<td class="sub">' + UI.fmtShort(r.updatedAt) + '</td></tr>';
      }).join('');
      var modOpts = (Tax.data.modules || []).map(function (m) { return '<option value="' + esc(m.id) + '"' + (f.moduleId === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('');
      var tagOpts = (Tax.data.tags || []).map(function (t) { return '<option value="' + esc(t.id) + '"' + (f.tagId === t.id ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('');
      body.innerHTML = '<div class="filters">' +
        '<select id="fq-status"><option value="">全部状态</option>' + (App.state.meta.enums.reqStatus || []).map(function (s) { return '<option value="' + s + '"' + (f.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' +
        '<select id="fq-prio"><option value="">全部优先级</option>' + (App.state.meta.enums.reqPriority || []).map(function (s) { return '<option value="' + s + '"' + (f.priority === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select>' +
        '<select id="fq-owner"><option value="">全部负责人</option>' + users().map(function (u) { return '<option value="' + u.id + '"' + (f.ownerId === u.id ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('') + '</select>' +
        '<select id="fq-mod"><option value="">全部模块</option>' + modOpts + '</select>' +
        '<select id="fq-tag"><option value="">全部标签</option>' + tagOpts + '</select>' +
        '<input type="text" id="fq-kw" placeholder="搜索编号 / 标题 / 描述" value="' + esc(f.kw) + '" style="width:180px">' +
        '<button class="btn btn-sm" id="fq-reset">重置</button></div>' +
        ((canEdit && ids.length) ? '<div class="bbar" id="rq-bbar"><span>已选 <b>' + ids.length + '</b> 条</span>' +
          '<button class="btn btn-sm" id="rq-b-status">批量改状态</button>' +
          '<button class="btn btn-sm" id="rq-b-assign">批量指派</button>' +
          '<button class="btn btn-sm btn-sec" id="rq-b-clear">取消选择</button></div>' : '') +
        '<div class="card" style="overflow:auto">' + (d.items.length
          ? '<table class="tbl"><thead><tr>' + (canEdit ? '<th class="chk"><input type="checkbox" id="rq-all"' + (d.items.every(function (r) { return selected[r.id]; }) ? ' checked' : '') + '></th>' : '') +
            '<th style="width:86px">编号</th><th>标题</th><th style="width:84px">状态</th><th style="width:70px">优先级</th><th style="width:90px">负责人</th><th style="width:88px">所属模块</th><th style="width:120px">标签</th><th style="width:84px">关联任务数</th><th style="width:110px">关联BUG</th><th style="width:112px">更新时间</th></tr></thead><tbody>' + rows + '</tbody></table>'
          : (hasFilter ? UI.empty('没有符合条件的需求', '<button class="btn btn-sm" id="fq-clear">清除筛选</button>') : UI.empty('还没有需求，新建第一条', canCreate ? '<button class="btn btn-pri btn-sm" id="rq-new2">＋ 新建需求</button>' : ''))) + '</div>';
      document.getElementById('fq-status').onchange = function () { f.status = this.value; sync(); };
      document.getElementById('fq-prio').onchange = function () { f.priority = this.value; sync(); };
      document.getElementById('fq-owner').onchange = function () { f.ownerId = this.value; sync(); };
      document.getElementById('fq-mod').onchange = function () { f.moduleId = this.value; sync(); };
      document.getElementById('fq-tag').onchange = function () { f.tagId = this.value; sync(); };
      var kw = document.getElementById('fq-kw'); kw.oninput = UI.debounce(function () { f.kw = kw.value.trim(); sync(); }, 350);
      document.getElementById('fq-reset').onclick = resetF;
      var cl = document.getElementById('fq-clear'); if (cl) cl.onclick = resetF;
      var n2 = document.getElementById('rq-new2'); if (n2) n2.onclick = function () { openReqModal(null); };
      body.querySelectorAll('tr[data-id]').forEach(function (tr) {
        tr.onclick = function (e) {
          if (e.target.getAttribute && e.target.getAttribute('data-ck')) return;
          openReqDrawer(tr.getAttribute('data-id'));
        };
      });
      body.querySelectorAll('[data-ck]').forEach(function (cb) {
        cb.onclick = function (e) { e.stopPropagation(); var id = cb.getAttribute('data-ck'); if (cb.checked) selected[id] = true; else delete selected[id]; draw(d); };
      });
      var all = document.getElementById('rq-all');
      if (all) all.onchange = function () { if (all.checked) d.items.forEach(function (r) { selected[r.id] = true; }); else selected = {}; draw(d); };
      var bs = document.getElementById('rq-b-status'); if (bs) bs.onclick = function () { openBatchStatus(d); };
      var ba = document.getElementById('rq-b-assign'); if (ba) ba.onclick = function () { openBatchAssign(d); };
      var bc = document.getElementById('rq-b-clear'); if (bc) bc.onclick = function () { selected = {}; draw(d); };
    }
    function confirmBatch(payload, preview, desc) {
      var details = (preview.details || []).map(function (x) { return '<li><span class="code">' + esc(x.code) + '</span> ' + esc(x.reason) + '</li>'; }).join('');
      return new Promise(function (resolve) {
        UI.confirm({
          title: '确认批量操作', width: 520, okText: '确认执行',
          html: '<div>' + desc + '：<b>将影响 ' + preview.affected + ' 条</b>' + (preview.skipped ? '，跳过 ' + preview.skipped + ' 条' : '') + '。</div>' +
            (details ? '<div class="sub" style="margin-top:8px">跳过的需求与原因（按当前状态与权限逐条判定）：</div><ul style="margin:4px 0 0 16px;padding:0;font-size:12px;color:#6B7789">' + details + '</ul>' : '') +
            '<div class="banner" style="margin-top:10px">跳过的需求不会发生任何改动；已确认的需求写入流转历史与操作日志。</div>',
          onOk: function () {
            return API.post('/api/requirements/batch', payload).then(function (res) {
              UI.toast('已处理 ' + res.affected + ' 条' + (res.skipped ? '，跳过 ' + res.skipped + ' 条' : ''), 'ok');
              selected = {}; resolve(true); load();
            }, function (e) { UI.toast(e.message, 'err'); return false; });
          },
          onCancel: function () { resolve(false); }
        });
      });
    }
    function openBatchStatus() {
      var ids = selIds(); if (!ids.length) return;
      var ops = [{ v: 'submit', t: '提交评审' }, { v: 'confirm', t: '确认' }, { v: 'reject', t: '退回（需填写原因）' }, { v: 'start', t: '开始实现' }, { v: 'online', t: '上线' }, { v: 'close', t: '关闭' }];
      UI.modal({
        title: '批量改状态（已选 ' + ids.length + ' 条）', width: 520, okText: '预览影响条数',
        body: '<div class="banner">按需求状态机逐条判定：当前状态不允许或无权限的需求会被跳过，并在下一步列出原因。</div>' +
          '<div class="field"><label><i>*</i>目标操作</label><select id="rqb-op">' + ops.map(function (o) { return '<option value="' + o.v + '">' + esc(o.t) + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label>说明 / 退回原因（退回必填）</label><textarea id="rqb-note" rows="2" placeholder="将写入每条需求的流转历史"></textarea></div>',
        onOk: function (m) {
          var op = m.querySelector('#rqb-op').value, note = m.querySelector('#rqb-note').value.trim();
          if (op === 'reject' && !note) { UI.toast('退回请填写原因', 'err'); return false; }
          var payload = { ids: ids, action: 'status', op: op, note: note };
          var payloadDry = { ids: ids, action: 'status', op: op, note: note, dryRun: true };
          return API.post('/api/requirements/batch', payloadDry).then(function (r) {
            if (!r.affected) { UI.toast('所选需求均不满足该操作，未做任何改动', 'err'); return false; }
            var label = (ops.filter(function (o) { return o.v === op; })[0] || {}).t || op;
            return confirmBatch(payload, r, '批量「' + label + '」');
          }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    function openBatchAssign() {
      var ids = selIds(); if (!ids.length) return;
      UI.modal({
        title: '批量指派负责人（已选 ' + ids.length + ' 条）', width: 460, okText: '预览影响条数',
        body: '<div class="field"><label><i>*</i>指派给</label><select id="rqb-owner">' + userOpts('', '请选择负责人') + '</select></div>' +
          '<div class="banner">仅可指派自己负责或创建的需求（数据范围）；负责人未变化的需求会被跳过。</div>',
        onOk: function (m) {
          var ownerId = m.querySelector('#rqb-owner').value;
          if (!ownerId) { UI.toast('请选择负责人', 'err'); return false; }
          var payload = { ids: ids, action: 'assign', ownerId: ownerId };
          var payloadDry = { ids: ids, action: 'assign', ownerId: ownerId, dryRun: true };
          return API.post('/api/requirements/batch', payloadDry).then(function (r) {
            if (!r.affected) { UI.toast('没有可指派的需求（负责人未变化或超出数据范围）', 'err'); return false; }
            return confirmBatch(payload, r, '批量指派给「' + (App.userName(ownerId) || '') + '」');
          }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    document.getElementById('rq-export').onclick = function () { API.download('/api/export/requirements', f); };
    document.getElementById('rq-new').onclick = function () { openReqModal(null); };
    load();
    if (q.id) setTimeout(function () { openReqDrawer(q.id); }, 100);

    function openReqModal(r) {
      API.get('/api/iterations').then(function (d) {
        var its = d.iterations, vers = d.versions;
        var m = UI.modal({
          title: r ? '编辑需求 ' + r.code : '新建需求', width: 620, okText: r ? '保存' : '提交评审',
          body: '<div class="field"><label><i>*</i>标题</label><input type="text" id="rqm-title" maxlength="120" value="' + esc(r ? r.title : '') + '"></div>' +
            '<div class="field"><label>描述</label><textarea id="rqm-desc" rows="3" placeholder="背景、目标与范围">' + esc(r ? r.desc : '') + '</textarea></div>' +
            '<div class="field"><label>验收要点（每行一条）</label><textarea id="rqm-ac" rows="3" placeholder="例如：关闭BUG必须填写解决结果">' + esc(r ? (r.acceptance || []).map(function (a) { return a.text; }).join('\n') : '') + '</textarea></div>' +
            '<div class="grid2"><div class="field"><label>优先级</label><select id="rqm-prio">' + (App.state.meta.enums.reqPriority || []).map(function (p) { return '<option value="' + p + '"' + (r && r.priority === p ? ' selected' : '') + '>' + p + '</option>'; }).join('') + '</select></div>' +
            '<div class="field"><label>负责人</label><select id="rqm-owner">' + userOpts(r ? r.ownerId : '', '未指派') + '</select></div></div>' +
            '<div class="grid2"><div class="field"><label>所属迭代</label><select id="rqm-iter"><option value="">不指定</option>' + its.map(function (i) { return '<option value="' + i.id + '"' + (r && r.iterationId === i.id ? ' selected' : '') + '>' + esc(i.name) + '</option>'; }).join('') + '</select></div>' +
            '<div class="field"><label>目标版本</label><select id="rqm-ver"><option value="">不指定</option>' + vers.map(function (v) { return '<option value="' + v.id + '"' + (r && r.versionId === v.id ? ' selected' : '') + '>' + esc(v.name) + '</option>'; }).join('') + '</select></div></div>' +
            '<div class="grid2"><div class="field"><label>所属模块</label>' + Tax.moduleField(r ? r.moduleId : null) + '</div>' +
            '<div class="field"><label>标签</label>' + Tax.tagField(r ? r.tagIds : []) + '</div></div>',
          footer: '<button class="btn" data-x="cancel">取消</button>' + (r ? '' : '<button class="btn" id="rqm-draft">保存草稿</button>') + '<button class="btn btn-pri" data-x="ok">' + (r ? '保存' : '提交评审') + '</button>',
          onOk: function (mask, close) { return submit(mask, r ? r.status : '待评审'); },
          onOpen: function (mask, close) {
            var cancel = mask.querySelector('[data-x="cancel"]'); if (cancel) cancel.onclick = close;
            var dr = mask.querySelector('#rqm-draft'); if (dr) dr.onclick = function () { submit(mask, '草稿'); };
            Tax.bindModuleField(mask); Tax.bindTagField(mask);
          }
        });
        function submit(mask, status) {
          var title = mask.querySelector('#rqm-title').value.trim();
          if (!title) { UI.toast('请填写需求标题', 'err'); return false; }
          var payload = {
            title: title, desc: mask.querySelector('#rqm-desc').value, acceptance: mask.querySelector('#rqm-ac').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
            priority: mask.querySelector('#rqm-prio').value, ownerId: mask.querySelector('#rqm-owner').value || null,
            iterationId: mask.querySelector('#rqm-iter').value || null, versionId: mask.querySelector('#rqm-ver').value || null,
            moduleId: Tax.selectedModuleId(mask), tagIds: Tax.selectedTagIds(mask)
          };
          if (!r) payload.status = status;
          var p = r ? API.put('/api/requirements/' + r.id, payload) : API.post('/api/requirements', payload);
          return p.then(function (d) {
            UI.toast(r ? '需求已保存' : ('需求 ' + d.requirement.code + ' 已创建' + (status === '草稿' ? '（草稿）' : '并提交评审')), 'ok');
            setTimeout(function () { close(); ViewReq.render(document.getElementById('view'), curQ()); openReqDrawer(d.requirement.id); }, 60);
          }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    function openReqDrawer(id) {
      API.get('/api/requirements', {}).then(function (all) {
        var r = all.items.filter(function (x) { return x.id === id; })[0];
        if (!r) { UI.toast('需求不存在或已删除', 'err'); return; }
        var d = UI.drawer({ header: '<span class="code">' + esc(r.code) + '</span>' + UI.statusTag(r.status) + UI.prioTag(r.priority) });
        d.setBody('<div class="loading">加载中…</div>');
        Promise.all([API.get('/api/requirements', { kw: r.code }), API.get('/api/tasks')]).then(function () {
          d.setHeader('<span class="code" style="font-family:Consolas,monospace;color:var(--muted)">' + esc(r.code) + '</span>' + UI.statusTag(r.status) + UI.prioTag(r.priority) + '<span class="right"></span>');
          var acc = (r.acceptance || []).map(function (a) {
            return '<li style="display:flex;gap:8px;align-items:flex-start;margin-bottom:4px"><input type="checkbox" data-ac="' + a.id + '"' + (a.done ? ' checked' : '') + ' style="margin-top:3px"' + (App.can('req.edit') ? '' : ' disabled') + '><span>' + esc(a.text) + '</span></li>';
          }).join('');
          var hist = (r.history || []).slice().reverse().map(function (h) { return '<li><b>' + esc(h.by) + '</b> ' + esc(h.op) + (h.from ? '（' + esc(h.from) + ' → ' + esc(h.to) + '）' : '（' + esc(h.to) + '）') + (h.note ? '：' + esc(h.note) : '') + '<span class="at">' + UI.fmt(h.at) + '</span></li>'; }).join('');
          d.setBody('<h3 style="margin:4px 0 10px;font-size:15px;line-height:1.5">' + esc(r.title) + '</h3>' +
            '<div class="card pad" style="background:#F7F9FC;border-color:#E7ECF4;margin-bottom:12px"><div class="kv"><div class="k">负责人</div><div>' + esc(App.userName(r.ownerId) || '未指派') + '</div>' +
            '<div class="k">所属模块</div><div>' + esc(Tax.moduleName(r.moduleId) || '未分类') + '</div>' +
            '<div class="k">标签</div><div>' + (Tax.tagChips(r.tagIds) || '<span class="sub">无</span>') + '</div>' +
            '<div class="k">关联任务</div><div>' + r.taskCount + ' 个</div><div class="k">关联BUG</div><div>' + (r.bugCount ? r.bugCount + ' 个（未关闭 ' + r.openBugCount + '）' : '暂无') + '</div>' +
            '<div class="k">创建</div><div>' + UI.fmt(r.createdAt) + '</div><div class="k">最近更新</div><div>' + UI.fmt(r.updatedAt) + '</div></div></div>' +
            '<div class="sec-title">描述</div><div style="background:#F7F9FC;border-radius:6px;padding:10px 12px;white-space:pre-wrap;line-height:1.7">' + (esc(r.desc) || '<span class="sub">暂无描述</span>') + '</div>' +
            '<div class="sec-title">验收要点</div>' + (acc ? '<ul style="list-style:none;margin:0;padding:0">' + acc + '</ul>' : '<div class="sub">暂无验收要点</div>') +
            '<div class="sec-title">关联任务与BUG</div><div id="rq-links"><div class="loading">加载中…</div></div>' +
            '<div class="sec-title">历史</div>' + (hist ? '<ul class="hist">' + hist + '</ul>' : '<div class="sub">暂无历史</div>'));
          API.get('/api/bugs', { reqId: r.id, size: 50 }).then(function (bd) {
            var lb = d.body.querySelector('#rq-links');
            if (!lb) return;
            var bugsHtml = bd.items.length ? bd.items.map(function (b) { return '<div class="row" data-bid="' + b.id + '" style="padding:4px 0;cursor:pointer"><span class="code">' + esc(b.code) + '</span><span class="grow">' + esc(b.title) + '</span>' + UI.statusTag(b.status) + '</div>'; }).join('') : '<div class="sub">暂无关联BUG</div>';
            lb.innerHTML = bugsHtml;
            lb.querySelectorAll('[data-bid]').forEach(function (x) { x.onclick = function () { App.openBugDetail(x.getAttribute('data-bid')); }; });
          });
          d.body.querySelectorAll('[data-ac]').forEach(function (cb) {
            cb.onchange = function () {
              var acc2 = (r.acceptance || []).map(function (a) { if (a.id === cb.getAttribute('data-ac')) a.done = cb.checked; return a; });
              API.put('/api/requirements/' + r.id, { acceptance: acc2 }).then(function (nd) { r = nd.requirement; UI.toast('已更新验收要点', 'ok'); }, function (e) { UI.toast(e.message, 'err'); cb.checked = !cb.checked; });
            };
          });
          var acts = (r.actions || []).map(function (a) { return '<button class="btn ' + (a.key === 'close' || a.key === 'reject' ? '' : 'btn-pri') + '" data-op="' + a.key + '">' + esc(a.label) + '</button>'; }).join('');
          d.setFooter(acts + '<span class="grow"></span>' + (App.can('req.edit') ? '<button class="btn" id="rq-edit">编辑</button>' : '') + (App.can('req.delete') ? '<button class="btn btn-danger" id="rq-del">删除</button>' : '') + ((!r.actions || !r.actions.length) ? '<span class="sub">' + (App.can('req.edit') ? '当前状态暂无可推进的操作' : '你当前只能查看') + '</span>' : ''));
          d.footer.querySelectorAll('[data-op]').forEach(function (b) {
            b.onclick = function () {
              var op = b.getAttribute('data-op');
              var needNote = op === 'reject';
              var doIt = function (note) {
                API.post('/api/requirements/' + r.id + '/action', { action: op, note: note || '' }).then(function (nd) {
                  UI.toast('已' + ({ submit: '提交评审', confirm: '确认', reject: '退回', start: '开始实现', online: '上线', close: '关闭' })[op], 'ok');
                  d.close(); ViewReq.render(document.getElementById('view'), curQ());
                }, function (e) { UI.toast(e.message, 'err'); });
              };
              if (needNote) {
                UI.modal({ title: '退回需求', width: 460, okText: '退回', body: '<div class="field"><label><i>*</i>退回原因</label><textarea id="rj-note" rows="3" placeholder="说明需要补充或修改的内容"></textarea></div>', onOk: function (m) { var n = m.querySelector('#rj-note').value.trim(); if (!n) { UI.toast('请填写退回原因', 'err'); return false; } doIt(n); } });
              } else doIt();
            };
          });
          var ed = d.footer.querySelector('#rq-edit'); if (ed) ed.onclick = function () { d.close(); openReqModal(r); };
          var dl = d.footer.querySelector('#rq-del'); if (dl) dl.onclick = function () {
            UI.modal({ title: '删除需求 ' + r.code, width: 460, okText: '永久删除', danger: true, body: '<div class="banner err">删除后不可恢复。仅无关联任务 / BUG / 用例的需求可以删除。</div><div class="field"><label>请输入需求编号「' + esc(r.code) + '」确认</label><input type="text" id="rd-code" autocomplete="off"></div>', onOk: function (m) { return API.del('/api/requirements/' + r.id, { confirmCode: m.querySelector('#rd-code').value.trim() }).then(function () { UI.toast('已删除', 'ok'); d.close(); ViewReq.render(document.getElementById('view'), curQ()); }, function (e) { UI.toast(e.message, 'err'); return false; }); } });
          };
        });
        d.setBody('<div class="loading">加载中…</div>');
      });
    }
  };

  /* ================= 迭代与版本 ================= */
  var ViewIter = {};
  ViewIter.render = function (el, q) {
    var can = App.can('iter.manage');
    var st = { selIter: q.iter || '', selVer: q.ver || '', data: null };
    el.innerHTML = '<div class="page-head"><div class="row"><h1 class="h1">迭代与版本</h1><span class="sub">同一项目同时只能有一个「进行中」迭代；已发布版本不可再改关联</span></div><div class="row">' +
      (can ? '<button class="btn" id="it-new-ver">＋ 新建版本</button><button class="btn btn-pri" id="it-new">＋ 新建迭代</button>' : '') + '</div></div><div id="it-body">' + UI.skelRows(6) + '</div>';
    var body = document.getElementById('it-body');
    function load() {
      API.get('/api/iterations').then(function (d) {
        st.data = d;
        if (!st.selIter || !d.iterations.some(function (i) { return i.id === st.selIter; })) st.selIter = (d.iterations.filter(function (i) { return i.status === '进行中'; })[0] || d.iterations[0] || {}).id || '';
        if (!st.selVer || !d.versions.some(function (v) { return v.id === st.selVer; })) st.selVer = (d.versions[0] || {}).id || '';
        draw();
      }).catch(function (e) { if (e.code !== 'UNAUTH') body.innerHTML = UI.errorBox(e.message, 'it-retry'); var b = document.getElementById('it-retry'); if (b) b.onclick = load; });
    }
    function draw() {
      var d = st.data, its = d.iterations, vers = d.versions;
      var it = its.filter(function (i) { return i.id === st.selIter; })[0];
      var iterCards = its.length ? its.map(function (i) {
        return '<div class="card pad" data-it="' + i.id + '" style="cursor:pointer;margin-bottom:8px;' + (i.id === st.selIter ? 'border-color:var(--pri2);background:var(--pri-l2);box-shadow:inset 0 0 0 1px var(--pri2)' : '') + '">' +
          '<div class="row"><b>' + esc(i.name) + '</b>' + UI.statusTag(i.status) + '<span class="right sub">' + esc(i.start) + ' ~ ' + esc(i.end) + '</span></div>' +
          '<div class="row" style="margin-top:6px;font-size:12px"><span>需求完成率 <b>' + i.deliveryRate + '%</b>（' + i.reqOnline + '/' + i.reqTotal + '）</span><span>未关闭BUG <b>' + i.openBugCount + '</b></span><span>逾期任务 <b>' + i.overdueTaskCount + '</b></span></div></div>';
      }).join('') : UI.empty('还没有迭代', can ? '<button class="btn btn-pri btn-sm" id="it-new2">＋ 新建迭代</button>' : '');
      var itDetail = '';
      if (it) {
        var ireqs = d.requirements.filter(function (r) { return r.iterationId === it.id; });
        var ibugs = d.bugs.filter(function (b) { return b.iterationId === it.id; });
        var itasks = d.tasks.filter(function (t) { return t.iterationId === it.id; });
        itDetail = '<div class="statrow" style="grid-template-columns:repeat(3,1fr)">' +
          '<div class="statcard"><div class="n">' + it.deliveryRate + '%</div><div class="l">需求完成率（已上线 ' + it.reqOnline + ' / 不含草稿 ' + (it.reqTotal) + '）</div></div>' +
          '<div class="statcard"><div class="n' + (it.openBugCount ? ' red' : '') + '">' + it.openBugCount + '</div><div class="l">未关闭BUG</div></div>' +
          '<div class="statcard"><div class="n' + (it.overdueTaskCount ? ' red' : '') + '">' + it.overdueTaskCount + '</div><div class="l">逾期任务</div></div></div>' +
          '<div class="row" style="margin-bottom:8px"><b>' + esc(it.name) + '</b>' + UI.statusTag(it.status) + '<span class="sub">' + esc(it.start) + ' ~ ' + esc(it.end) + (it.goal ? ' · ' + esc(it.goal) : '') + '</span><span class="right"></span>' +
          (can ? (it.status !== '进行中' ? '<button class="btn btn-sm" data-ist="进行中">开始迭代</button>' : '<button class="btn btn-sm" data-ist="已结束">结束迭代</button>') + '<button class="btn btn-sm" id="it-edit">编辑</button><button class="btn btn-sm" id="it-addreq">关联需求</button><button class="btn btn-sm" id="it-addbug">关联BUG</button>' : '') + '</div>' +
          '<div class="card"><div class="pad" style="border-bottom:1px solid var(--line);font-weight:600;color:var(--pri)">需求（' + ireqs.length + '）</div>' +
          (ireqs.length ? '<table class="tbl"><thead><tr><th>编号</th><th>标题</th><th>状态</th><th>负责人</th>' + (can ? '<th></th>' : '') + '</tr></thead><tbody>' + ireqs.map(function (r) { return '<tr><td class="code">' + esc(r.code) + '</td><td><span class="ell">' + esc(r.title) + '</span></td><td>' + UI.statusTag(r.status) + '</td><td>' + esc(App.userName(r.ownerId) || '—') + '</td>' + (can ? '<td><button class="btn-link" data-unreq="' + r.id + '">移出</button></td>' : '') + '</tr>'; }).join('') + '</tbody></table>' : '<div class="empty" style="padding:18px">迭代内还没有需求</div>') + '</div>' +
          '<div class="card" style="margin-top:10px"><div class="pad" style="border-bottom:1px solid var(--line);font-weight:600;color:var(--pri)">BUG（' + ibugs.length + '）</div>' +
          (ibugs.length ? '<table class="tbl"><thead><tr><th>编号</th><th>标题</th><th>严重</th><th>状态</th>' + (can ? '<th></th>' : '') + '</tr></thead><tbody>' + ibugs.map(function (b) { return '<tr><td class="code">' + esc(b.code) + '</td><td><span class="ell">' + esc(b.title) + '</span></td><td>' + UI.sevTag(b.severity) + '</td><td>' + UI.statusTag(b.status) + '</td>' + (can ? '<td><button class="btn-link" data-unbug="' + b.id + '">移出</button></td>' : '') + '</tr>'; }).join('') + '</tbody></table>' : '<div class="empty" style="padding:18px">迭代内还没有BUG</div>') + '</div>' +
          '<div class="card" style="margin-top:10px"><div class="pad" style="border-bottom:1px solid var(--line);font-weight:600;color:var(--pri)">任务（' + itasks.length + '）</div>' +
          (itasks.length ? '<table class="tbl"><thead><tr><th>任务</th><th>负责人</th><th>起止</th><th>完成度</th></tr></thead><tbody>' + itasks.map(function (t) { return '<tr><td>' + esc(t.title) + '</td><td>' + esc(App.userName(t.ownerId) || '—') + '</td><td class="sub">' + esc(t.start) + ' ~ ' + esc(t.end) + '</td><td>' + (t.progress || 0) + '%</td></tr>'; }).join('') + '</tbody></table>' : '<div class="empty" style="padding:18px">迭代内还没有任务</div>') + '</div>';
      }
      var selVer = vers.filter(function (v) { return v.id === st.selVer; })[0];
      var notes = selVer ? ('版本 ' + selVer.name + ' 发布说明\n说明：' + (selVer.desc || '—') + '\n\n交付需求：\n' + (selVer.reqCodes.length ? selVer.reqCodes.map(function (x) { return '- ' + x; }).join('\n') : '（无）') + '\n\n修复BUG：\n' + (selVer.bugCodes.length ? selVer.bugCodes.map(function (x) { return '- ' + x; }).join('\n') : '（无）')) : '';
      var right = '<div class="card"><div class="pad" style="border-bottom:1px solid var(--line);font-weight:600;color:var(--pri)">版本 <span class="sub" style="font-weight:400">（标记已发布后不可再增删关联对象）</span></div>' +
        (vers.length ? '<table class="tbl"><thead><tr><th>版本号</th><th>说明</th><th>状态</th><th>发布日期</th></tr></thead><tbody>' + vers.map(function (v) { return '<tr class="click' + (v.id === st.selVer ? ' sel' : '') + '" data-ver="' + v.id + '"><td><b>' + esc(v.name) + '</b></td><td><span class="ell">' + esc(v.desc || '—') + '</span></td><td>' + UI.statusTag(v.status) + '</td><td class="sub">' + esc(v.releaseDate || '—') + '</td></tr>'; }).join('') + '</tbody></table>' : '<div class="empty" style="padding:18px">还没有版本</div>') + '</div>' +
        (selVer ? '<div class="card" style="margin-top:12px"><div class="pad" style="border-bottom:1px solid var(--line);display:flex;align-items:center"><b style="color:var(--pri)">发布说明 · ' + esc(selVer.name) + '</b>' + UI.statusTag(selVer.status) + '<span class="right"></span>' +
          '<button class="btn btn-sm" id="ver-copy">复制发布说明</button>' + (can && selVer.status === '未发布' ? '<button class="btn btn-pri btn-sm" id="ver-pub" style="margin-left:6px">标记已发布</button>' : '') + '</div>' +
          '<div class="pad"><div class="sub" style="margin-bottom:4px">说明</div><div style="margin-bottom:10px">' + (esc(selVer.desc) || '—') + '</div>' +
          '<div class="sub" style="margin-bottom:4px">交付需求（' + selVer.reqCodes.length + '）</div>' + (selVer.reqCodes.length ? '<ul style="margin:0 0 10px;padding-left:18px">' + selVer.reqCodes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<div class="sub" style="margin-bottom:10px">暂无</div>') +
          '<div class="sub" style="margin-bottom:4px">修复BUG（已关闭，' + selVer.bugCodes.length + '）</div>' + (selVer.bugCodes.length ? '<ul style="margin:0;padding-left:18px">' + selVer.bugCodes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<div class="sub">暂无</div>') + '</div></div>' : '');
      body.innerHTML = '<div class="two"><div style="flex:1;min-width:0"><div class="sec-title" style="margin-top:0">迭代</div>' + iterCards + (it ? '<div class="sec-title">当前迭代概览</div>' + itDetail : '') + '</div>' +
        '<div style="width:46%;min-width:380px">' + right + '</div></div>';
      body.querySelectorAll('[data-it]').forEach(function (x) { x.onclick = function () { st.selIter = x.getAttribute('data-it'); draw(); }; });
      body.querySelectorAll('[data-ver]').forEach(function (x) { x.onclick = function () { st.selVer = x.getAttribute('data-ver'); draw(); }; });
      var n2 = document.getElementById('it-new2'); if (n2) n2.onclick = openNewIter;
      var vc = document.getElementById('ver-copy'); if (vc) vc.onclick = function () { UI.copyText(notes); };
      var vp = document.getElementById('ver-pub'); if (vp) vp.onclick = function () {
        UI.confirm({ title: '标记版本已发布', okText: '标记已发布', html: '标记 <b>' + esc(selVer.name) + '</b> 为已发布后，<b>不可再增删关联对象</b>，并记录发布日期 ' + App.state.meta.today + '。', onOk: function () { return API.post('/api/versions/' + selVer.id + '/publish').then(function () { UI.toast('已标记为已发布', 'ok'); load(); }); } });
      };
      var ie = document.getElementById('it-edit'); if (ie) ie.onclick = function () { openIterModal(it); };
      body.querySelectorAll('[data-ist]').forEach(function (b) { b.onclick = function () {
        var to = b.getAttribute('data-ist');
        if (!to) return;
        if (to === '进行中') { var cur = its.filter(function (x) { return x.status === '进行中' && x.id !== it.id; })[0]; if (cur) { UI.toast('当前已有进行中的迭代：' + cur.name + '，请先结束它', 'err'); return; } }
        API.put('/api/iterations/' + it.id, { status: to }).then(function () { UI.toast('迭代状态已更新为「' + to + '」', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); });
      }; });
      var ar = document.getElementById('it-addreq'); if (ar) ar.onclick = function () { linkModal('requirement', it); };
      var ab = document.getElementById('it-addbug'); if (ab) ab.onclick = function () { linkModal('bug', it); };
      body.querySelectorAll('[data-unreq]').forEach(function (b) { b.onclick = function () { API.post('/api/assign', { kind: 'requirement', id: b.getAttribute('data-unreq'), field: 'iterationId', value: null }).then(function () { UI.toast('已移出迭代', 'ok'); load(); }); }; });
      body.querySelectorAll('[data-unbug]').forEach(function (b) { b.onclick = function () { API.post('/api/assign', { kind: 'bug', id: b.getAttribute('data-unbug'), field: 'iterationId', value: null }).then(function () { UI.toast('已移出迭代', 'ok'); load(); }); }; });
    }
    function linkModal(kind, it) {
      var d = st.data;
      var pool = kind === 'requirement' ? d.requirements.filter(function (r) { return !r.iterationId; }) : d.bugs.filter(function (b) { return !b.iterationId; });
      var title = kind === 'requirement' ? '关联需求到「' + it.name + '」' : '关联BUG到「' + it.name + '」';
      UI.modal({
        title: title, width: 560, okText: '关联所选',
        body: pool.length ? '<div style="max-height:46vh;overflow:auto"><table class="tbl"><thead><tr><th style="width:34px"></th><th>编号</th><th>标题</th><th>状态</th></tr></thead><tbody>' +
          pool.map(function (x) { return '<tr><td><input type="checkbox" data-k="' + x.id + '"></td><td class="code">' + esc(x.code) + '</td><td>' + esc(x.title) + '</td><td>' + UI.statusTag(x.status) + '</td></tr>'; }).join('') + '</tbody></table></div>'
          : '<div class="empty">没有可关联的对象</div>',
        onOk: function (m) {
          var ids = []; m.querySelectorAll('[data-k]:checked').forEach(function (c) { ids.push(c.getAttribute('data-k')); });
          if (!ids.length) { UI.toast('请先勾选', 'err'); return false; }
          return Promise.all(ids.map(function (id) { return API.post('/api/assign', { kind: kind, id: id, field: 'iterationId', value: it.id }); })).then(function () { UI.toast('已关联 ' + ids.length + ' 项', 'ok'); load(); }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    function openIterModal(it) {
      UI.modal({
        title: it ? '编辑迭代' : '新建迭代', width: 520, okText: it ? '保存' : '创建迭代',
        body: '<div class="field"><label><i>*</i>名称</label><input type="text" id="it-name" maxlength="60" placeholder="例如：迭代 2026-12" value="' + esc(it ? it.name : '') + '"></div>' +
          '<div class="grid2"><div class="field"><label><i>*</i>开始日期</label><input type="date" id="it-start" value="' + esc(it ? it.start : App.state.meta.today) + '"></div><div class="field"><label><i>*</i>结束日期</label><input type="date" id="it-end" value="' + esc(it ? it.end : addDays(App.state.meta.today, 13)) + '"></div></div>' +
          '<div class="field"><label>目标</label><textarea id="it-goal" rows="2">' + esc(it ? it.goal || '' : '') + '</textarea></div>' +
          (!it ? '<div class="field"><label>初始状态</label><select id="it-status"><option value="未开始">未开始</option><option value="进行中">进行中（若无其他进行中迭代）</option></select></div>' : ''),
        onOk: function (m) {
          var payload = { name: m.querySelector('#it-name').value.trim(), start: m.querySelector('#it-start').value, end: m.querySelector('#it-end').value, goal: m.querySelector('#it-goal').value };
          if (!it && m.querySelector('#it-status')) payload.status = m.querySelector('#it-status').value;
          var p = it ? API.put('/api/iterations/' + it.id, payload) : API.post('/api/iterations', payload);
          return p.then(function (r) { UI.toast(it ? '迭代已保存' : '迭代已创建', 'ok'); if (!it) st.selIter = r.iteration.id; load(); }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    function openVerModal() {
      UI.modal({
        title: '新建版本', width: 520, okText: '创建版本',
        body: '<div class="field"><label><i>*</i>版本号</label><input type="text" id="ver-name" maxlength="40" placeholder="v主.次.修订，如 v1.0.0"><div class="errmsg">名称唯一，创建后未发布前可修改</div></div>' +
          '<div class="field"><label>说明</label><textarea id="ver-desc" rows="3" placeholder="该版本的目标与范围"></textarea></div>',
        onOk: function (m) {
          return API.post('/api/versions', { name: m.querySelector('#ver-name').value.trim(), desc: m.querySelector('#ver-desc').value }).then(function (r) { UI.toast('版本已创建', 'ok'); st.selVer = r.version.id; load(); }, function (e) { UI.toast(e.message, 'err'); return false; });
        }
      });
    }
    document.getElementById('it-new') && (document.getElementById('it-new').onclick = function () { openIterModal(null); });
    document.getElementById('it-new-ver') && (document.getElementById('it-new-ver').onclick = openVerModal);
    load();
  };

  w.ViewGantt = ViewGantt; w.ViewReq = ViewReq; w.ViewIter = ViewIter;
})(window);
