'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('luceSettings',Object.freeze({
  profiles:(kind,action,id,includeKey)=>ipcRenderer.invoke('settings:profiles',kind,action,id,includeKey),
  skin:()=>ipcRenderer.invoke('settings:skin-get'),
  pickSkin:()=>ipcRenderer.invoke('settings:skin-pick'),
  applySkin:id=>ipcRenderer.invoke('settings:skin-apply',id),
  backupSkin:()=>ipcRenderer.invoke('settings:skin-backup'),
  restoreSkin:()=>ipcRenderer.invoke('settings:skin-restore'),
  backupPersona:()=>ipcRenderer.invoke('settings:backup-persona'),
  importPersona:()=>ipcRenderer.invoke('settings:import-persona'),
  exportPersona:text=>ipcRenderer.invoke('settings:export-persona',text),
  saveTemplate:()=>ipcRenderer.invoke('settings:skin-template'),
  config:()=>ipcRenderer.invoke('settings:get'),
  save:value=>ipcRenderer.invoke('settings:save',value),
  test:value=>ipcRenderer.invoke('settings:test',value),
  close:quit=>ipcRenderer.invoke('settings:close',quit),
  onFocusConnection:fn=>ipcRenderer.on('settings:focus-connection',()=>fn()),
  onCloseRequest:fn=>ipcRenderer.on('settings:request-close',(_,quit)=>fn(quit))
}));
