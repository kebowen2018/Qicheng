'use strict';
/* 设置域只读说明：字段与流程（本版只读） */
module.exports = function (route) {
  route('GET', '/api/fields', function (ctx) {
    const flows = [
      { from: '待分诊', op: '受理并指派', to: '待处理', who: '测试 / 项目经理 / 管理员', required: '指派给' },
      { from: '待分诊', op: '直接关闭', to: '已关闭', who: '测试 / 项目经理', required: '解决结果（重复 / 不采纳 / 无法重现）' },
      { from: '待处理', op: '开始修复', to: '修复中', who: '被指派成员、项目经理', required: '—' },
      { from: '待处理', op: '关闭', to: '已关闭', who: '测试 / 项目经理', required: '解决结果 + 说明' },
      { from: '修复中', op: '提交修复', to: '待验证', who: '被指派成员', required: '修复说明' },
      { from: '待验证', op: '验证通过', to: '已关闭', who: '测试 / 项目经理', required: '解决结果（默认「已修复」）' },
      { from: '待验证', op: '验证不通过', to: '修复中', who: '测试 / 项目经理', required: '原因' },
      { from: '已关闭', op: '重新打开', to: '待处理', who: '测试 / 项目经理', required: '原因' }
    ];
    const reqFlows = [
      { from: '草稿', op: '提交评审', to: '待评审', who: '创建人 / 项目经理' },
      { from: '待评审', op: '确认', to: '已确认', who: '项目经理' },
      { from: '待评审', op: '退回', to: '草稿', who: '项目经理（必填原因）' },
      { from: '已确认', op: '开始实现', to: '实现中', who: '负责人 / 成员' },
      { from: '实现中', op: '上线', to: '已上线', who: '项目经理' },
      { from: '已上线 / 已确认 / 实现中', op: '关闭', to: '已关闭', who: '项目经理' }
    ];
    ctx.ok({
      bugFlows: flows, reqFlows: reqFlows,
      resolutions: ['已修复', '已解决', '重复', '不采纳', '无法重现', '设计如此'],
      directCloseResolutions: ['重复', '不采纳', '无法重现'],
      customFields: '本版不支持自定义字段；字段清单与必填规则见方案 5.5。'
    });
  }, { perm: 'set.fields' });
};
