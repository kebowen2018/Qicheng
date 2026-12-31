'use strict';
/* 服务端事件总线（SSE）：按用户推送通知，向其他在线用户广播数据变更 */
const clients = {}; // userId -> [res]

function writeEvent(res, event, data) {
  try { res.write('event: ' + event + '\ndata: ' + JSON.stringify(data || {}) + '\n\n'); } catch (e) { /* 连接已断开 */ }
}
function subscribe(userId, res) {
  if (!userId || !res) return;
  if (!clients[userId]) clients[userId] = [];
  clients[userId].push(res);
}
function unsubscribe(userId, res) {
  const arr = clients[userId];
  if (!arr) return;
  const i = arr.indexOf(res);
  if (i >= 0) arr.splice(i, 1);
  if (!arr.length) delete clients[userId];
}
/* 推送给指定用户（其全部在线会话） */
function publish(userId, event, data) {
  const arr = clients[userId];
  if (!arr) return;
  arr.slice().forEach(function (res) { writeEvent(res, event, data); });
}
/* 广播给所有在线用户；exceptUserId 用于跳过触发操作的人（其页面自己会刷新） */
function broadcast(event, data, exceptUserId) {
  Object.keys(clients).forEach(function (uid) {
    if (exceptUserId && uid === exceptUserId) return;
    clients[uid].slice().forEach(function (res) { writeEvent(res, event, data); });
  });
}
function onlineCount() { return Object.keys(clients).length; }
function closeAll() {
  Object.keys(clients).forEach(function (uid) { clients[uid].forEach(function (res) { try { res.end(); } catch (e) {} }); delete clients[uid]; });
}

module.exports = { subscribe: subscribe, unsubscribe: unsubscribe, publish: publish, broadcast: broadcast, onlineCount: onlineCount, closeAll: closeAll };
