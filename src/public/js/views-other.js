/* 成员视角 P-08 */
(function (w) {
  var esc = UI.esc;
  var ViewMe = {};
  ViewMe.render = function (el, q) {
    el.innerHTML = '<div class="page-head"><div class="row"><h1 class="h1" id="me-title">成员视角</h1><span class="sub" id="me-sub"></span></div></div><div id="me-body">' + UI.skelRows(6) + '</div>';
    var body = document.getElementById('me-body');
    function load() {
      API.get('/api/me-view').then(function (d) { draw(d); }).catch(function (e) { if (e.code !== 'UNAUTH') body.innerHTML = UI.errorBox(e.message, 'me-retry'); var b = document.getElementById('me-retry'); if (b) b.onclick = load; });
    }
    function draw(d) {
      var me = App.state.me;
      document.getElementById('me-title').textContent = '成员视角 · ' + me.name;
      document.getElementById('me-sub').textContent = '（' + (App.state.role ? App.state.role.label : '') + '）· 数据截至 ' + UI.fmt(new Date().toISOString());
      var meId = me.id;
      var c = d.cards;
      var cards = [
        { l: '我的任务', n: c.myTasks, href: '#/gantt' },
        { l: '我的需求', n: c.myReqs, href: '#/requirements?ownerId=' + meId },
        { l: '我提交的BUG（未关闭）', n: c.myBugs, href: '#/bugs?creatorId=' + meId + '&open=1' },
        { l: '待我验证', n: c.toVerify, href: '#/bugs?status=' + encodeURIComponent('待验证') },
        { l: '逾期未关', n: c.overdue, href: '#/bugs?overdue=1&assigneeId=' + meId, red: c.overdue > 0 }
      ];
      var todoRows = d.todo.length ? d.todo.map(function (b) {
        return '<tr><td>' + UI.sevTag(b.severity) + '</td><td><span class="code">' + esc(b.code) + '</span></td><td><span class="ell" title="' + esc(b.title) + '">' + esc(b.title) + '</span></td><td>' + UI.statusTag(b.status) + '</td>' +
          '<td class="cell-due ' + (b.overdue ? 'overdue' : '') + '">' + (b.dueDate || '—') + '</td>' +
          '<td><button class="btn btn-sm" data-bid="' + b.id + '">处理</button></td></tr>';
      }).join('') : '';
      var taskRows = d.tasks.map(function (t) {
        return '<tr><td>' + (t.milestone ? '<span class="tag purple">里程碑</span> ' : '') + esc(t.title) + '</td><td class="sub">' + esc(t.start) + ' ~ ' + esc(t.end) + (t.overdue ? ' <span class="tag red">已逾期</span>' : '') + '</td>' +
          '<td><div class="row"><div class="progbar" style="width:110px"><i style="width:' + t.progress + '%"></i></div><span>' + t.progress + '%</span></div></td></tr>';
      }).join('');
      body.innerHTML = '<div class="cards5">' + cards.map(function (c2) {
        return '<div class="statcard" data-go="' + c2.href + '"><div class="n' + (c2.red ? ' red' : '') + '">' + c2.n + '</div><div class="l">' + c2.l + '</div></div>';
      }).join('') + '</div>' +
        '<div class="two"><div style="flex:1.5;min-width:0"><div class="sec-title" style="margin-top:0">待我处理（按应完成日期排序）</div><div class="card" style="overflow:auto">' +
        (d.todo.length ? '<table class="tbl"><thead><tr><th style="width:66px">严重</th><th style="width:86px">编号</th><th>标题</th><th style="width:80px">状态</th><th style="width:104px">应完成</th><th style="width:70px"></th></tr></thead><tbody>' + todoRows + '</tbody></table>'
          : UI.empty('当前没有待你处理的BUG', App.can('bug.create') ? '<button class="btn btn-sm btn-pri" id="me-newbug">＋ 新建BUG</button>' : '')) + '</div></div>' +
        '<div style="flex:1;min-width:0"><div class="sec-title" style="margin-top:0">我负责的甘特任务</div><div class="card" style="overflow:auto">' +
        (d.tasks.length ? '<table class="tbl"><thead><tr><th>任务</th><th style="width:150px">起止</th><th style="width:150px">完成度</th></tr></thead><tbody>' + taskRows + '</tbody></table>'
          : UI.empty('没有进行中的任务')) + '</div></div></div>';
      body.querySelectorAll('[data-go]').forEach(function (x) { x.onclick = function () { location.hash = x.getAttribute('data-go'); }; });
      body.querySelectorAll('[data-bid]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); App.openBugDetail(b.getAttribute('data-bid')); }; });
      var nb = document.getElementById('me-newbug'); if (nb) nb.onclick = function () { App.openBugCreate(); };
    }
    load();
  };
  w.ViewMe = ViewMe;
})(window);
