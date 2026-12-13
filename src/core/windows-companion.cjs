'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');

// Only fixed scripts run. No user text in command lines or PowerShell expressions.
const speech=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
Add-Type -ReferencedAssemblies ([System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location) -TypeDefinition @'
using System;
using System.Text;
using System.Speech.Recognition;
using System.Threading;
public class Dictation {
  public static void Listen(){
    using(var r=new SpeechRecognitionEngine())
    using(var done=new ManualResetEvent(false)){
      r.LoadGrammar(new DictationGrammar());
      r.SpeechRecognized+=(sender,e)=>Console.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(e.Result.Text)));
      r.RecognizeCompleted+=(sender,e)=>done.Set();
      Console.WriteLine("READY");
      if(Console.ReadLine()!="GO")return;
      r.SetInputToDefaultAudioDevice();
      r.RecognizeAsync(RecognizeMode.Multiple);
      Console.ReadLine();
      r.RecognizeAsyncStop();
      done.WaitOne(1000);
    }
  }
}
'@
[Dictation]::Listen()
`;
const speak=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
try {$s.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine())))} finally {$s.Dispose()}
`;
const watch=String.raw`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class ScreenState {
  [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h,int flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m,ref Info i);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] struct Rect {public int l,t,r,b;}
  [StructLayout(LayoutKind.Sequential)] struct Info {public int size;public Rect rect,work;public int flags;}
  public static void Watch(){
    var input=System.Threading.Tasks.Task.Factory.StartNew(()=>Console.ReadLine());
    do {Console.WriteLine(Full()?1:0);} while(!input.Wait(1200));
  }
  public static bool Full(){
    int state;
    if(SHQueryUserNotificationState(out state)==0 && (state==3 || state==4))return true;
    IntPtr w=GetForegroundWindow();
    Rect r; Info i=new Info();i.size=Marshal.SizeOf(i);
    if(w==IntPtr.Zero || w==GetShellWindow() || IsZoomed(w) || !GetWindowRect(w,out r) ||
      !GetMonitorInfo(MonitorFromWindow(w,2),ref i))return false;
    return r.l==i.rect.l && r.r==i.rect.r && r.t==i.rect.t && r.b==i.rect.b;
  }
}
'@
[ScreenState]::Watch()
`;
function launch(script){
  if(process.platform!=='win32')throw Error('此功能需要 Windows。');
  const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const proc=spawn(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,stdio:['pipe','pipe','ignore']});
  proc.stdin.on('error',()=>{});
  proc.on('error',()=>{});
  return proc;
}
function nativeTools(win,notify,run=launch){
  let monitor,hidden=false,override=false,voice;
  function full(active){
    const w=win();
    if(!active){
      override=false;
      if(hidden&&w&&!w.isDestroyed()&&!w.isMinimized())w.showInactive();
      hidden=false;
    }else if(!override&&!hidden&&w&&!w.isDestroyed()&&w.isVisible()&&!w.isMinimized()&&w.isEnabled()){
      hidden=true;w.hide();
    }
  }
  function quiet(enabled){
    if(Boolean(enabled)===Boolean(monitor))return;
    if(!enabled){
      const child=monitor;monitor=null;child.kill();full(false);return;
    }
    let child;
    try{child=monitor=run(watch);}
    catch{notify('全屏免打扰需要 Windows。');return;}
    let buffer='';
    child.stdout.on('data',data=>{
      if(monitor!==child)return;
      buffer+=data;
      const lines=buffer.split(/\r?\n/);buffer=lines.pop();
      for(const line of lines)if(line==='0'||line==='1')full(line==='1');
    });
    child.on('close',()=>{
      if(monitor!==child)return;
      monitor=null;full(false);notify('全屏免打扰不可用，请检查 Windows PowerShell。');
    });
  }
  function cancel(){
    const old=voice;voice=null;
    if(old)old.kill();
  }
  function listen(){
    cancel();
    const child=voice=run(speech);
    child.held=true;
    return new Promise((resolve,reject)=>{
      let buffer='',words=[];
      const timer=setTimeout(()=>{child.timedOut=true;child.kill();},60000);
      child.stdout.on('data',data=>{
        buffer+=data;
        const lines=buffer.split(/\r?\n/);buffer=lines.pop();
        for(const line of lines){
          if(line==='READY'){
            if(child.held&&child===voice){child.stdin.write('GO\n');notify('正在听，请说话…');}
          }else words.push(Buffer.from(line,'base64').toString('utf8'));
        }
      });
      child.on('close',code=>{
        clearTimeout(timer);
        if(voice!==child)return resolve('');
        voice=null;
        if(code!==0&&!child.timedOut&&child.held)return reject(Error('语音识别不可用，请检查麦克风与 Windows 本地语音识别语言包。'));
        resolve(words.join(' '));
      });
    });
  }
  return {
    quiet,listen,cancel,
    muted:()=>hidden,
    reveal(){if(hidden){override=true;hidden=false;}},
    release(){
      if(!voice?.held)return;
      const current=voice;current.held=false;current.stdin.end('STOP\n');
      const timer=setTimeout(()=>current.kill(),1600);
      current.once('close',()=>clearTimeout(timer));
    },
    read(text){
      cancel();
      const child=voice=run(speak);
      child.stdin.end(Buffer.from(text).toString('base64')+'\n');
      child.on('close',code=>{
        if(child!==voice)return;
        voice=null;
        notify(code===0?'朗读结束。':'朗读不可用，请检查 Windows 语音包。');
      });
    },
    close(){cancel();hidden=false;quiet(false);}
  };
}
module.exports={nativeTools};
