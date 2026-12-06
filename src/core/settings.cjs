'use strict';
const {DEFAULT_SHORTCUT,normalizeShortcut}=require('./chat-shortcut.cjs');
const DEFAULT = {
  protocol: 'demo', baseUrl: 'https://api.openai.com/v1', model: '',
  persona: '你叫 Luce，是一位自然、直接、带点俏皮的桌面助手。默认用简体中文，先回答重点。不编造工具结果。遇到需要用户同意的操作，尊重其决定。',
  tools: false, alwaysOnTop: true, followCursor: true, shortcutEnabled: false, chatShortcut: DEFAULT_SHORTCUT
};
const protocols = ['demo','chat','responses','anthropic','json'];
const {checkedUrl,endpoint} = require('../ui/destination.js');
function normalize(value) {
  if (!value || typeof value !== 'object' || !protocols.includes(value.protocol)) throw new Error('未知的 API 协议。');
  const protocol = value.protocol;
  const baseUrl = protocol === 'demo' ? DEFAULT.baseUrl : checkedUrl(String(value.baseUrl ?? '').trim());
  const model = String(value.model ?? '').trim().slice(0, 256);
  if (!model && protocol !== 'demo') throw new Error('请填写模型 ID。');
  const shortcutEnabled = value.shortcutEnabled === true;
  let chatShortcut = DEFAULT_SHORTCUT;
  try { chatShortcut = normalizeShortcut(value.chatShortcut ?? DEFAULT_SHORTCUT); }
  catch (err) { if (shortcutEnabled) throw err; }
  return { shortcutEnabled,chatShortcut,protocol,baseUrl,model,persona:String(value.persona ?? '').slice(0,6000),tools:value.tools === true,alwaysOnTop:value.alwaysOnTop !== false,followCursor:value.followCursor !== false };
}
function binding(s) { return s.protocol === 'demo' ? 'demo' : s.protocol + ':' + endpoint(s); }
function draftKey(value, next, current, currentKey) {
  if (next.protocol === 'demo' || value.clearKey === true) return '';
  const entered = typeof value.key === 'string' ? value.key.trim() : '';
  const key = entered || (binding(next) === binding(current) ? currentKey : '');
  if (key.length > 4096 || /[\r\n]/.test(key)) throw new Error('API Key 须为 4,096 字符以内的单行文本。');
  return key;
}
module.exports = {DEFAULT,normalize,endpoint,binding,draftKey};
