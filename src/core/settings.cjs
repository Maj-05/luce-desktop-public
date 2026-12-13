'use strict';
const {DEFAULT_SHORTCUT,normalizeShortcut}=require('./chat-shortcut.cjs');
const DEFAULT = {
  protocol: 'demo', baseUrl: 'https://api.openai.com/v1', model: '',
  persona: '你叫 Luce，是一位自然、直接、带点俏皮的桌面助手。默认用简体中文，先回答重点。不编造工具结果。遇到需要用户同意的操作，尊重其决定。',
  gameQuiet:false, frameTimes:{}, chatFontSize: 14, sendKey: 'enter', tools: false, alwaysOnTop: true, followCursor: true, reduceMotion: false, rememberPosition: false, shortcutEnabled: false, chatShortcut: DEFAULT_SHORTCUT
};
const protocols = ['demo','chat','responses','anthropic','json'];
const {checkedUrl,endpoint} = require('../ui/destination.js');
const PERSONA_LIMIT=6000;
function checkedPersona(text,{file=false}={}) {
  if(typeof text!=='string'||(file&&!text.trim())||!text.isWellFormed()||text.includes('\0')){
    throw Error('请填写有效人设文字。');
  }
  if(text.length>PERSONA_LIMIT)throw Error('人设超过 '+PERSONA_LIMIT+' 个 UTF-16 单位，请在设置中精简后保存。');
  return text;
}
function normalize(value,{loading=false}={}) {
  if (!value || typeof value !== 'object' || !protocols.includes(value.protocol)) throw new Error('未知的 API 协议。');
  const protocol = value.protocol;
  const baseUrl = protocol === 'demo' ? DEFAULT.baseUrl : checkedUrl(String(value.baseUrl ?? '').trim());
  const model = String(value.model ?? '').trim().slice(0, 256);
  if (!model && protocol !== 'demo') throw new Error('请填写模型 ID。');
  const shortcutEnabled = value.shortcutEnabled === true;
  let chatShortcut = DEFAULT_SHORTCUT;
  try { chatShortcut = normalizeShortcut(value.chatShortcut ?? DEFAULT_SHORTCUT); }
  catch (err) { if (shortcutEnabled) throw err; }
  // Keep legacy text editable even if it fails today's save checks.
  const persona=String(value.persona ?? '').replace(/\r\n?/g,'\n');
  if(!loading)checkedPersona(persona);
  const sendKey=value.sendKey==='ctrl-enter'?'ctrl-enter':DEFAULT.sendKey;
  const chatFontSize=[12,14,18].includes(value.chatFontSize)?value.chatFontSize:DEFAULT.chatFontSize;
  const frameTimes={};
  for(let row=0;row<9;row++){
    const ms=value.frameTimes?.[row];
    if(Number.isInteger(ms)&&Math.abs(ms)>=60&&Math.abs(ms)<=1000)frameTimes[row]=ms;
  }
  return { gameQuiet:value.gameQuiet===true,frameTimes,chatFontSize,sendKey,shortcutEnabled,chatShortcut,protocol,baseUrl,model,persona,tools:value.tools === true,alwaysOnTop:value.alwaysOnTop !== false,followCursor:value.followCursor !== false,reduceMotion:value.reduceMotion === true,rememberPosition:value.rememberPosition === true };
}
function binding(s) { return s.protocol === 'demo' ? 'demo' : s.protocol + ':' + endpoint(s); }
function draftKey(value, next, current, currentKey) {
  if (next.protocol === 'demo' || value.clearKey === true) return '';
  const entered = typeof value.key === 'string' ? value.key.trim() : '';
  const key = entered || (binding(next) === binding(current) ? currentKey : '');
  if (key.length > 4096 || /[\r\n]/.test(key)) throw new Error('API Key 须为 4,096 字符以内的单行文本。');
  return key;
}
module.exports = {PERSONA_LIMIT,checkedPersona,DEFAULT,normalize,endpoint,binding,draftKey};
