'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('luceSettings',Object.freeze({
  skin:()=>ipcRenderer.invoke('settings:skin-get'),
  pickSkin:()=>ipcRenderer.invoke('settings:skin-pick'),
  applySkin:id=>ipcRenderer.invoke('settings:skin-apply',id),
  restoreSkin:()=>ipcRenderer.invoke('settings:skin-restore'),
  importPersona:()=>ipcRenderer.invoke('settings:import-persona'),
  exportPersona:text=>ipcRenderer.invoke('settings:export-persona',text),
  saveTemplate:()=>ipcRenderer.invoke('settings:skin-template'),
  config:()=>ipcRenderer.invoke('settings:get'),
  save:value=>ipcRenderer.invoke('settings:save',value),
  test:value=>ipcRenderer.invoke('settings:test',value),
  close:quit=>ipcRenderer.invoke('settings:close',quit),
  onCloseRequest:fn=>ipcRenderer.on('settings:request-close',(_,quit)=>fn(quit))
}));
