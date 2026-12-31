'use strict';
/* 权限点、内置角色默认配置、权限判断 */

const PERMS = [
  // 项目与任务
  { key: 'project.view', module: '项目与任务', name: '查看项目与任务', desc: '查看甘特、里程碑、任务详情' },
  { key: 'project.edit', module: '项目与任务', name: '编辑任务与排期', desc: '新增 / 修改 / 删除任务，调整起止日期与依赖' },
  // 需求
  { key: 'req.view', module: '需求', name: '查看需求', desc: '需求列表与详情' },
  { key: 'req.create', module: '需求', name: '新建需求', desc: '创建需求并提交评审' },
  { key: 'req.edit', module: '需求', name: '编辑需求与流转', desc: '改字段、推进状态' },
  { key: 'req.delete', module: '需求', name: '删除需求', desc: '物理删除，仅限无关联数据时' },
  // BUG
  { key: 'bug.view', module: 'BUG', name: '查看BUG', desc: 'BUG列表、看板、详情' },
  { key: 'bug.create', module: 'BUG', name: '新建BUG', desc: '任意入口提交BUG' },
  { key: 'bug.edit', module: 'BUG', name: '编辑BUG', desc: '改标题、描述、严重程度、关联对象等' },
  { key: 'bug.assign', module: 'BUG', name: '受理与指派', desc: '待分诊 → 待处理，指定负责人' },
  { key: 'bug.verify', module: 'BUG', name: '验证与关闭', desc: '验证通过 / 验证不通过 / 关闭（必填解决结果）' },
  { key: 'bug.reopen', module: 'BUG', name: '重新打开', desc: '已关闭 → 待处理（必填原因）' },
  { key: 'bug.delete', module: 'BUG', name: '删除BUG', desc: '仅管理员、项目经理默认开启' },
  // 测试
  { key: 'test.view', module: '测试', name: '查看用例', desc: '用例列表与详情' },
  { key: 'test.manage', module: '测试', name: '维护用例', desc: '新建、编辑、停用 / 启用用例，维护步骤' },
  { key: 'test.execute', module: '测试', name: '执行与打标', desc: '记录通过 / 失败 / 阻塞，失败转BUG' },
  // 迭代与版本
  { key: 'iter.manage', module: '迭代与版本', name: '管理迭代与版本', desc: '新建、编辑、关联需求 / BUG、标记已发布' },
  // 导出与标签
  { key: 'export.data', module: '导出与标签', name: '导出 CSV / 图片', desc: '导出当前筛选结果' },
  { key: 'tag.manage', module: '导出与标签', name: '维护标签与模块', desc: '新建、重命名、删除标签与模块' },
  // 设置
  { key: 'set.users', module: '设置', name: '用户管理', desc: '默认仅管理员' },
  { key: 'set.roles', module: '设置', name: '角色与权限', desc: '默认仅管理员' },
  { key: 'set.fields', module: '设置', name: '字段与流程', desc: '默认仅管理员' },
  { key: 'set.backup', module: '设置', name: '数据与备份', desc: '默认仅管理员' },
  { key: 'set.audit', module: '设置', name: '查看操作日志', desc: '默认仅管理员；项目经理可开启只读' }
];
const PERM_KEYS = PERMS.map(function (p) { return p.key; });

const ALL_ALL = PERM_KEYS.slice();

const BUILTIN = [
  { key: 'admin', name: 'admin', label: '管理员', desc: '系统维护 / 负责人', scope: 'all', perms: ALL_ALL.slice(), fixed: true },
  { key: 'manager', name: 'manager', label: '项目经理', desc: '项目经理 / 产品', scope: 'all',
    perms: ['project.view', 'project.edit', 'req.view', 'req.create', 'req.edit', 'req.delete',
      'bug.view', 'bug.create', 'bug.edit', 'bug.assign', 'bug.verify', 'bug.reopen', 'bug.delete',
      'test.view', 'test.manage', 'test.execute', 'iter.manage', 'export.data', 'tag.manage'] },
  { key: 'tester', name: 'tester', label: '测试', desc: '测试', scope: 'all',
    perms: ['project.view', 'project.edit', 'req.view', 'req.create', 'req.edit',
      'bug.view', 'bug.create', 'bug.edit', 'bug.assign', 'bug.verify', 'bug.reopen',
      'test.view', 'test.manage', 'test.execute', 'export.data'] },
  { key: 'member', name: 'member', label: '成员', desc: '开发', scope: 'mine',
    perms: ['project.view', 'project.edit', 'req.view', 'req.create', 'req.edit',
      'bug.view', 'bug.create', 'bug.edit', 'test.view', 'export.data'] },
  { key: 'viewer', name: 'viewer', label: '观察者', desc: '管理层 / 外部查看', scope: 'all',
    perms: ['project.view', 'req.view', 'bug.view', 'test.view', 'export.data'] }
];

const SCOPES = [
  { key: 'all', label: '全部', desc: '本项目内全部对象' },
  { key: 'mine', label: '我负责的 / 指派给我的', desc: '仅负责人或指派对象是自己的记录可编辑' },
  { key: 'created', label: '我创建的', desc: '仅自己创建的记录可编辑' }
];

function defaultRoles() {
  return BUILTIN.map(function (r) {
    return { key: r.key, label: r.label, desc: r.desc, scope: r.scope, perms: r.perms.slice(), defaultPerms: r.perms.slice(), builtin: true, fixed: !!r.fixed, custom: false };
  });
}

function can(perm, role) {
  if (!role) return false;
  return (role.perms || []).indexOf(perm) >= 0;
}
/* 数据范围：对象级编辑判断 role.scope */
function scopeAllows(role, user, obj) {
  if (!role || role.scope === 'all') return true;
  if (!obj) return true;
  if (role.scope === 'mine') {
    const uid = user.id;
    return obj.assigneeId === uid || obj.ownerId === uid || obj.createdBy === uid;
  }
  if (role.scope === 'created') return obj.createdBy === user.id;
  return true;
}

module.exports = { PERMS: PERMS, PERM_KEYS: PERM_KEYS, BUILTIN: BUILTIN, SCOPES: SCOPES, defaultRoles: defaultRoles, can: can, scopeAllows: scopeAllows };
