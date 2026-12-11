'use strict';
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {DEFAULT} = require('../src/core/settings.cjs');

const root = path.join(__dirname, '..');
const read = file => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const image = readFileSync(path.join(root, 'assets/luce.png')).toString('base64');
const css = read('src/ui/settings.css').replace('../../assets/luce.png', 'data:image/png;base64,' + image);
const initial = {
  settings: {...DEFAULT, protocol: 'responses', model: 'example-vision-model'},
  hasKey: true, savedKey: true, secureStorage: true
};
function installPreview(config) {
  window.luceSettings = {
    config: async () => config,
    skin: async () => null,
    pickSkin: async () => { throw Error('此静态预览不能选择文件。'); },
    importPersona:async()=>{throw Error('请在 Luce 设置中导入人设。');},
    exportPersona: async () => { throw Error('请在 Luce 设置中导出人设。'); },
    saveTemplate: async () => { throw Error('请在 Luce 设置中保存模板。'); },
    test: async () => { throw new Error('此离线预览使用示例配置。'); },
    save: async value => {
      const {key, remember, clearKey, ...settings} = value;
      const hasKey = !clearKey && (Boolean(key) || config.hasKey);
      config = {...config, settings, hasKey, savedKey: hasKey && remember};
      return config;
    },
    close: async () => {
      document.getElementById('save-status').textContent = '已关闭编辑预览。刷新页面可重置。';
    },
    onCloseRequest() {}
  };
}
const script = '(' + installPreview.toString() + ')(' + JSON.stringify(initial) + ');\n' + read('src/ui/destination.js') + '\n' + read('src/ui/settings.js') + '\n' + read('src/ui/pet-settings.js');
const hash = text => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";
process.stdout.write(read('src/ui/settings.html')
  .replace(/content="default-src[^"]+"/, 'content="default-src \'none\'; style-src ' + hash(css) +
    '; script-src ' + hash(script) + '; img-src data:; connect-src \'none\'; form-action \'none\'; base-uri \'none\'"')
  .replace(/\s*<link rel="stylesheet" href="settings.css">/, () => '\n<style>' + css + '</style>')
  .replace(/\s*<script src="pet-settings\.js" defer><\/script>/, '')
  .replace(/\s*<script src="destination\.js" defer><\/script>/, '')
  .replace(/\s*<script src="settings.js" defer><\/script>/, '')
  .replace('连接自己的模型，或先用离线演示。', '离线布局预览 · 使用示例配置')
  .replace('</body>', () => '<script>' + script + '</script>\n</body>'));
