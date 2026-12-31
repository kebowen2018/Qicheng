/* API 访问层：统一处理未登录 / 首次改密 / 错误 */
(function (w) {
  function qs(obj) {
    var parts = [];
    Object.keys(obj || {}).forEach(function (k) {
      if (obj[k] === undefined || obj[k] === null || obj[k] === '') return;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]));
    });
    return parts.length ? '?' + parts.join('&') : '';
  }
  function request(method, url, body) {
    var opt = { method: method, headers: {}, credentials: 'same-origin' };
    if (body !== undefined && method !== 'GET') {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(url, opt).then(function (res) {
      return res.json().catch(function () { return { ok: false, error: '服务返回格式有误' }; }).then(function (json) {
        if (res.status === 401) {
          w.App && App.onUnauth && App.onUnauth();
          var e = new Error('登录已失效，请重新登录'); e.code = 'UNAUTH'; throw e;
        }
        if (res.status === 403 && json.code === 'MUST_CHANGE') {
          w.App && App.onMustChange && App.onMustChange();
          var e2 = new Error('请先修改初始密码'); e2.code = 'MUST_CHANGE'; throw e2;
        }
        if (!res.ok || json.ok === false) {
          var err = new Error(json.error || ('请求失败（' + res.status + '）'));
          err.code = json.code || 'ERR';
          err.data = json.data;
          throw err;
        }
        return json.data;
      });
    }, function () {
      var e3 = new Error('网络异常，请检查连接后重试'); e3.code = 'NET'; throw e3;
    });
  }
  w.API = {
    qs: qs,
    get: function (url, params) { return request('GET', url + qs(params)); },
    post: function (url, body) { return request('POST', url, body || {}); },
    put: function (url, body) { return request('PUT', url, body || {}); },
    del: function (url, body) { return request('DELETE', url, body || {}); },
    download: function (url, params) {
      var a = document.createElement('a');
      a.href = url + qs(params);
      a.target = '_blank';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    }
  };
})(window);
