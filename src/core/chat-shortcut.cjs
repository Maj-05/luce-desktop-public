'use strict';

const DEFAULT_SHORTCUT = 'Ctrl+Alt+L';
const conflict = '无法注册聊天快捷键，可能已被系统或其他应用占用。请更换组合键或关闭快捷键。';

function normalizeShortcut(value) {
  const parts = typeof value === 'string' ? value.toUpperCase().split('+').map(s => s.trim()) : [];
  const key = parts.pop() || '';
  const modifiers = ['Ctrl', 'Alt', 'Shift'].filter(mod => parts.includes(mod.toUpperCase()));
  if (!/^[A-Z0-9]$/.test(key) || modifiers.length < 2 || modifiers.length !== parts.length) {
    throw new Error('组合键需要 Ctrl、Alt、Shift 中的至少两个不同修饰键，加一个字母或数字，例如 Ctrl+Alt+L。');
  }
  return [...modifiers, key].join('+');
}

// Keep the previous binding live until the settings file is committed.
function chatShortcut(registry, openChat) {
  let active = '';
  function register(key) {
    try { return registry.register(key, () => { if (active === key) openChat(); }); }
    catch { return false; }
  }
  function stillRegistered(key) {
    try { return registry.isRegistered(key); }
    catch { return false; }
  }
  return {
    get active() { return active; },
    async apply(settings, persist) {
      const next = settings.shortcutEnabled ? settings.chatShortcut : '';
      if (next && next === active && !stillRegistered(active)) active = '';
      const reserve = next && next !== active;
      if (reserve && !register(next)) {
        // Preserve a working binding. If it was lost, only try the saved key.
        if (active && !stillRegistered(active) && !register(active)) active = '';
        const status = active ? '原快捷键 '+active+' 仍可用。' : '当前没有可用的聊天快捷键。';
        throw Object.assign(new Error(conflict+status), {code:'SHORTCUT_CONFLICT'});
      }
      try {
        if (persist) await persist();
      } catch (err) {
        if (reserve) registry.unregister(next);
        throw err;
      }
      if (active && next !== active) registry.unregister(active);
      active = next;
    },
    close() {
      if (active) registry.unregister(active);
      active = '';
    }
  };
}

module.exports = {DEFAULT_SHORTCUT, normalizeShortcut, chatShortcut};
