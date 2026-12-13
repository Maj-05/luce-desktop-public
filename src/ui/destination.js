'use strict';
// Settings preview and the main process both use this URL policy.
(function () {
  const local = new Set(['127.0.0.1', 'localhost', '[::1]']);
  function checkedUrl(raw) {
    let url;
    try { url = new URL(raw); }
    catch { throw new Error('请输入完整的 API 地址，例如 https://api.openai.com/v1。'); }
    if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local.has(url.hostname))) ||
        url.username || url.password || url.search || url.hash) {
      throw new Error('API 地址须为 HTTPS，或本机 HTTP；不能带用户名、密码、查询参数或片段。');
    }
    return url.href.replace(/\/+$/, '');
  }
  const route = {chat:'/chat/completions',responses:'/responses',anthropic:'/messages'};
  function endpoint(s) {
    const suffix = route[s.protocol] || '';
    const base = checkedUrl(s.baseUrl);
    return base + (base.endsWith(suffix) ? '' : suffix);
  }
  if (typeof module === 'object' && module.exports) module.exports = {checkedUrl, endpoint};
  else {
    window.luceEndpoint = endpoint;
    window.luceConnectionLabel = ({protocol,baseUrl,model}) => {
      if (protocol === 'demo') return '离线演示';
      let host;
      try { host = new URL(checkedUrl(baseUrl)).hostname; }
      catch { return '请检查连接设置'; }
      const mode = local.has(host) ? '本机接口' : '远程 API';
      // Keep the mode visible first. Only append ordinary model identifiers.
      return typeof model === 'string' && /^[\p{L}\p{N}._/-]+(?::[\p{L}\p{N}._-]+)?$/u.test(model)
        ? mode + ' · ' + model : mode;
    };
  }
})();
