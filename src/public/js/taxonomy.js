/* 标签与模块：公共数据缓存、选择器（多选标签 / 单选模块，可现场创建）、维护弹窗 */
(function (w) {
  var esc = UI.esc;
  var Tax = { data: { tags: [], modules: [] }, loaded: false };

  Tax.load = function (force) {
    if (Tax.loaded && !force) return Promise.resolve(Tax.data);
    return API.get('/api/taxonomy').then(function (d) {
      Tax.set(d);
      return Tax.data;
    });
  };
  Tax.set = function (d) {
    Tax.data = { tags: (d && d.tags) || [], modules: (d && d.modules) || [] };
    Tax.loaded = true;
  };
  Tax.tagName = function (id) {
    var t = Tax.data.tags.filter(function (x) { return x.id === id; })[0];
    return t ? t.name : '';
  };
  Tax.moduleName = function (id) {
    var m = Tax.data.modules.filter(function (x) { return x.id === id; })[0];
    return m ? m.name : '';
  };
  Tax.tagChips = function (ids) {
    return (ids || []).map(function (id) {
      var n = Tax.tagName(id);
      return n ? '<span class="tag blue2">' + esc(n) + '</span>' : '';
    }).join('');
  };

  /* ---------- 标签多选 ---------- */
  Tax.tagField = function (selected) {
    var sel = (selected || []).slice();
    var chips = Tax.data.tags.map(function (t) {
      return '<span class="tag blue2 tax-chip' + (sel.indexOf(t.id) >= 0 ? ' on' : '') + '" data-tag-id="' + esc(t.id) + '">' + esc(t.name) + '</span>';
    }).join('') || '<span class="sub">暂无标签</span>';
    return '<div class="tax-field" data-tax-tags><div class="tax-chips">' + chips + '</div>' +
      (App.can('tag.manage') ? '<div class="tax-new"><input type="text" data-tax-new-input maxlength="30" placeholder="现场新建标签（回车添加）"><button type="button" class="btn-link" data-tax-new-btn>＋ 新建</button></div>' : '') +
      '</div>';
  };
  Tax.bindTagField = function (root) {
    var box = root.querySelector ? root.querySelector('[data-tax-tags]') : root;
    if (!box) return;
    function bindChips() {
      box.querySelectorAll('.tax-chip').forEach(function (el) {
        el.onclick = function () { el.classList.toggle('on'); };
      });
    }
    function addTag() {
      var inp = box.querySelector('[data-tax-new-input]');
      if (!inp) return;
      var name = inp.value.trim();
      if (!name) { UI.toast('请填写标签名称', 'err'); return; }
      API.post('/api/taxonomy/tags', { name: name }).then(function (d) {
        Tax.set(d);
        var item = d.item;
        inp.value = '';
        var chipsBox = box.querySelector('.tax-chips');
        if (chipsBox.querySelector('.sub')) chipsBox.innerHTML = '';
        var el = document.createElement('span');
        el.className = 'tag blue2 tax-chip on'; el.setAttribute('data-tag-id', item.id); el.textContent = item.name;
        chipsBox.appendChild(el);
        bindChips();
        UI.toast('已新建标签「' + item.name + '」', 'ok');
        if (Tax._onChange) Tax._onChange();
      }, function (e) { UI.toast(e.message, 'err'); });
    }
    bindChips();
    var btn = box.querySelector('[data-tax-new-btn]'); if (btn) btn.onclick = addTag;
    var inp = box.querySelector('[data-tax-new-input]');
    if (inp) inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); addTag(); } };
  };
  Tax.selectedTagIds = function (root) {
    var box = root.querySelector ? root.querySelector('[data-tax-tags]') : root;
    if (!box) return [];
    var out = [];
    box.querySelectorAll('.tax-chip.on').forEach(function (el) { out.push(el.getAttribute('data-tag-id')); });
    return out;
  };

  /* ---------- 模块单选 ---------- */
  Tax.moduleField = function (selectedId) {
    var opts = '<option value="">未分类</option>' + Tax.data.modules.map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (m.id === selectedId ? ' selected' : '') + '>' + esc(m.name) + '</option>';
    }).join('');
    return '<div class="tax-field" data-tax-module><select data-tax-mod-select>' + opts + '</select>' +
      (App.can('tag.manage') ? '<div class="tax-new"><input type="text" data-tax-new-mod maxlength="30" placeholder="现场新建模块（回车添加）"><button type="button" class="btn-link" data-tax-new-mod-btn>＋ 新建</button></div>' : '') +
      '</div>';
  };
  Tax.bindModuleField = function (root) {
    var box = root.querySelector ? root.querySelector('[data-tax-module]') : root;
    if (!box) return;
    function addMod() {
      var inp = box.querySelector('[data-tax-new-mod]');
      if (!inp) return;
      var name = inp.value.trim();
      if (!name) { UI.toast('请填写模块名称', 'err'); return; }
      API.post('/api/taxonomy/modules', { name: name }).then(function (d) {
        Tax.set(d);
        var sel = box.querySelector('[data-tax-mod-select]');
        var o = document.createElement('option'); o.value = d.item.id; o.textContent = d.item.name;
        sel.appendChild(o); sel.value = d.item.id;
        inp.value = '';
        UI.toast('已新建模块「' + d.item.name + '」', 'ok');
        if (Tax._onChange) Tax._onChange();
      }, function (e) { UI.toast(e.message, 'err'); });
    }
    var btn = box.querySelector('[data-tax-new-mod-btn]'); if (btn) btn.onclick = addMod;
    var inp = box.querySelector('[data-tax-new-mod]');
    if (inp) inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); addMod(); } };
  };
  Tax.selectedModuleId = function (root) {
    var box = root.querySelector ? root.querySelector('[data-tax-module]') : root;
    if (!box) return null;
    var sel = box.querySelector('[data-tax-mod-select]');
    return sel && sel.value ? sel.value : null;
  };

  /* ---------- 维护弹窗：新建 / 重命名 / 删除 ---------- */
  Tax.openManage = function (onChanged) {
    var kindLabels = { tags: '标签', modules: '模块' };
    var m = UI.modal({
      title: '维护标签与模块', width: 620,
      body: '<div id="tax-mng-body"><div class="loading">加载中…</div></div>',
      footer: '<span class="sub" style="margin-right:auto">删除标签 / 模块会同时解除已关联对象上的引用；已有对象不受其他影响。</span><button class="btn" data-x="cancel">关闭</button>',
      onCancel: function () { if (onChanged) onChanged(); }
    });
    var body = m.el.querySelector('#tax-mng-body');

    function draw() {
      var html = '';
      ['tags', 'modules'].forEach(function (kind) {
        var list = Tax.data[kind] || [];
        html += '<div class="sec-title" style="margin-top:2px">' + kindLabels[kind] + ' <span class="sub" style="font-weight:400">共 ' + list.length + ' 个</span></div>';
        html += '<div class="card pad" style="margin-bottom:12px;padding:6px 12px">' +
          (list.length ? list.map(function (x) {
            return '<div class="tax-mng-row" data-kind="' + kind + '" data-id="' + esc(x.id) + '"><input type="text" data-name maxlength="30" value="' + esc(x.name) + '" class="nm"><button class="btn-link" data-act="rename">重命名</button><button class="btn-link" data-act="del" style="color:var(--red)">删除</button></div>';
          }).join('') : '<div class="sub" style="padding:8px 0">暂无' + kindLabels[kind] + '</div>') +
          '<div class="tax-mng-add"><input type="text" data-new="' + kind + '" maxlength="30" placeholder="新增' + kindLabels[kind] + '名称"><button class="btn btn-sm" data-add="' + kind + '">＋ 添加</button></div></div>';
      });
      body.innerHTML = html;
      body.querySelectorAll('.tax-mng-row').forEach(function (row) {
        var kind = row.getAttribute('data-kind'), id = row.getAttribute('data-id');
        var cur = (Tax.data[kind] || []).filter(function (x) { return x.id === id; })[0];
        row.querySelector('[data-act="rename"]').onclick = function () {
          var name = row.querySelector('[data-name]').value.trim();
          if (!name) { UI.toast('请填写名称', 'err'); return; }
          if (cur && name === cur.name) { UI.toast('名称未变化'); return; }
          API.put('/api/taxonomy/' + kind + '/' + id, { name: name }).then(function (d) {
            Tax.set(d); UI.toast('已重命名为「' + d.item.name + '」', 'ok'); draw(); if (onChanged) onChanged();
          }, function (e) { UI.toast(e.message, 'err'); });
        };
        row.querySelector('[data-act="del"]').onclick = function () {
          if (!cur) return;
          UI.confirm({
            title: '删除' + kindLabels[kind], text: '将删除' + kindLabels[kind] + '「' + cur.name + '」，并从所有已关联的需求 / BUG / 用例上移除。删除后不可恢复。',
            okText: '删除', danger: true,
            onOk: function () {
              return API.del('/api/taxonomy/' + kind + '/' + id).then(function (d) {
                Tax.set(d); UI.toast('已删除「' + cur.name + '」' + (d.affected ? '，解除 ' + d.affected + ' 个对象的关联' : ''), 'ok'); draw(); if (onChanged) onChanged();
              }, function (e) { UI.toast(e.message, 'err'); });
            }
          });
        };
      });
      body.querySelectorAll('[data-add]').forEach(function (btn) {
        var kind = btn.getAttribute('data-add');
        var inp = body.querySelector('[data-new="' + kind + '"]');
        function add() {
          var name = inp.value.trim();
          if (!name) { UI.toast('请填写名称', 'err'); return; }
          API.post('/api/taxonomy/' + kind, { name: name }).then(function (d) {
            Tax.set(d); inp.value = ''; UI.toast('已新建' + kindLabels[kind] + '「' + d.item.name + '」', 'ok'); draw(); if (onChanged) onChanged();
          }, function (e) { UI.toast(e.message, 'err'); });
        }
        btn.onclick = add;
        inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } };
      });
    }
    if (Tax.loaded) draw(); else Tax.load(true).then(draw, function (e) { body.innerHTML = UI.errorBox(e.message); });
  };

  w.Tax = Tax;
})(window);
