const { exec } = require('child_process');
const { app } = require('electron');

const PS_SCRIPT = `
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$ProgressPreference='SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Diagnostics;
public class AW {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

    [StructLayout(LayoutKind.Sequential)]
    public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

    public static string GetInfo() {
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return "NONE|||0|";
        uint pid = 0;
        GetWindowThreadProcessId(hwnd, out pid);
        int len = GetWindowTextLength(hwnd);
        var sb = new StringBuilder(len + 1);
        GetWindowText(hwnd, sb, len + 1);
        string title = sb.ToString();
        string pname = "", desc = "", path = "";
        try {
            var proc = Process.GetProcessById((int)pid);
            pname = proc.ProcessName;
            try {
                path = proc.MainModule.FileName;
                var vi = FileVersionInfo.GetVersionInfo(path);
                desc = vi.FileDescription ?? "";
            } catch { desc = ""; }
        } catch { pname = "unknown"; desc = ""; }
        LASTINPUTINFO lii = new LASTINPUTINFO();
        lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
        GetLastInputInfo(ref lii);
        uint idle = (uint)Environment.TickCount - lii.dwTime;
        return pname + "|" + pid + "|" + title + "|" + idle + "|" + desc + "|" + path;
    }
}
"@
$result = [AW]::GetInfo()
$parts = $result.Split('|')
$pid = [int]$parts[1]
$csharpPath = $parts[$parts.Length-1]
if ($csharpPath -and $csharpPath -ne '') {
  Write-Output $result
} else {
  $path = ''
  try { $path = (Get-Process -Id $pid -EA 0).Path } catch {}
  if (!$path) { try { $path = (Get-CimInstance Win32_Process -Filter "ProcessId=$pid" -EA 0 | Select -ExpandProperty ExecutablePath) } catch {} }
  if (!$path) { $path = '' }
  Write-Output ($result + $path)
}
`;
const PS_ENCODED = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');

const POLL_INTERVAL = 3000;
const IDLE_THRESHOLD = 300;
const MIN_SESSION_SECONDS = 2;

class Tracker {
  constructor(database) {
    this.database = database;
    this.intervalId = null;
    this.currentApp = null;
    this.sessionStart = null;
    this.isIdle = false;
    this.running = false;
    this.pending = false;
    this.appCache = {};
    this.pollCount = 0;
  }

  async refreshAppCache() {
    this.appCache = {};
    var apps = await this.database.getAllApps();
    apps.forEach(a => { this.appCache[a.process_name.toLowerCase()] = a.id; });
  }

  getStatus() { return { running: this.running, currentApp: this.currentApp, isIdle: this.isIdle }; }

  async start() {
    await this.refreshAppCache();
    this.running = true;
    this._poll();
    this.intervalId = setInterval(() => this._poll(), POLL_INTERVAL);
    console.log('[Tracker] 开始');
  }

  async stop() {
    this.running = false;
    if (this.intervalId) { clearInterval(this.intervalId); this.intervalId = null; }
    if (this.sessionStart && this.currentApp) await this._saveSession(this.currentApp, this.sessionStart);
  }

  async _poll() {
    if (this.pending) return;
    this.pending = true;
    this.pollCount++;
    try {
      var info = await this._getActiveWindowInfo();
      if (!info) { this.pending = false; return; }
      if (this.pollCount <= 2) console.log('[Tracker] #' + this.pollCount, info.processName, info.fileDesc || '', 'idle:', info.idleSeconds);

      // 午夜结算：如果日期变了，先保存当前会话
      var d = new Date(); var today = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
      if (this.currentDate && this.currentDate !== today && this.currentApp && this.sessionStart) {
        await this._saveSession(this.currentApp, this.sessionStart);
        this.currentApp = null;
        this.sessionStart = null;
        console.log('[Tracker] 午夜结算:', this.currentDate, '->', today);
      }
      this.currentDate = today;

      if (this._shouldIgnore(info.processName)) { this.pending = false; return; }

      var now = new Date(), idleSec = info.idleSeconds || 0;

      if (idleSec > IDLE_THRESHOLD) {
        if (!this.isIdle) {
          await this._saveSession(this.currentApp, this.sessionStart);
          this.isIdle = true; this.currentApp = null; this.sessionStart = null;
        }
        this.pending = false; return;
      }
      if (this.isIdle) this.isIdle = false;

      if (!this.currentApp || this.currentApp.processName !== info.processName) {
        if (this.currentApp && this.sessionStart) await this._saveSession(this.currentApp, this.sessionStart);
        this.currentApp = { processName: info.processName, fileDesc: info.fileDesc, exePath: info.exePath };
        this.sessionStart = now;
        this.lastCheckpoint = now;
      } else {
        // 跨小时边界自动分割（避免单小时超过60分钟）
        if (this.sessionStart && this.sessionStart.getHours() !== now.getHours()) {
          var endOfHour = new Date(this.sessionStart);
          endOfHour.setMinutes(59, 59, 999);
          if (endOfHour > this.sessionStart) {
            var splitApp = this.currentApp;
            var splitStart = this.sessionStart;
            this.currentApp = { processName: info.processName, fileDesc: info.fileDesc, exePath: info.exePath };
            this.sessionStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), 0, 0);
            this.lastCheckpoint = now;
            await this._saveSession(splitApp, splitStart);
          }
        }
      }
    } catch (err) { /* silent */ }
    this.pending = false;
  }

  _getActiveWindowInfo() {
    return new Promise((resolve) => {
      exec('powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ' + PS_ENCODED,
        { timeout: 5000, windowsHide: true, encoding: 'utf8' },
        (err, stdout) => {
          if (err) { resolve(null); return; }
          var r = (stdout || '').trim();
          if (!r || r.startsWith('NONE')) { resolve(null); return; }
          var p = r.split('|');
          if (p.length < 4) { resolve(null); return; }
          resolve({
            processName: p[0].toLowerCase().replace('.exe', ''),
            pid: parseInt(p[1]) || 0,
            windowTitle: p.slice(2, p.length - 3).join('|') || '',
            idleSeconds: Math.floor((parseInt(p[p.length - 3]) || 0) / 1000),
            fileDesc: (p[p.length - 2] || '').trim(),
            exePath: (p[p.length - 1] || '').trim()
          });
        });
    });
  }

  _shouldIgnore(processName) {
    var ig = ['idle', 'system', 'svchost', 'dwm', 'csrss', 'smss', 'wininit', 'audiodg', 'shellexperiencehost', 'searchapp', 'systemsettings'];
    return ig.includes(processName.toLowerCase());
  }

  async _saveSession(app, sessionStart) {
    if (!app || !sessionStart) return;
    var now = new Date();
    var dur = Math.floor((now - sessionStart) / 1000);
    if (dur < MIN_SESSION_SECONDS) return;
    try {
      var pn = app.processName.toLowerCase();
      var id = this.appCache[pn];
      if (!id) {
        id = await this.database.findOrCreateApp(app.processName, app.fileDesc, app.exePath);
        if (id) this.appCache[pn] = id;
        else return;
      } else if (app.exePath) {
        // 更新已有应用的路径
        await this.database.updateAppPath(id, app.exePath);
      }
      await this.database.saveSession({
        app_id: id, date: sessionStart.getFullYear() + '-' + String(sessionStart.getMonth()+1).padStart(2,'0') + '-' + String(sessionStart.getDate()).padStart(2,'0'),
        start_time: sessionStart.toTimeString().split(' ')[0],
        end_time: now.toTimeString().split(' ')[0],
        duration_seconds: dur
      });
      console.log('[Tracker] save:', app.processName, dur + 's');
      try {
        var { BrowserWindow } = require('electron');
        var win = BrowserWindow.getAllWindows()[0];
        if (win && !win.isDestroyed()) win.webContents.send('data-updated');
      } catch (_) {}
    } catch (err) { console.error('[Tracker] err:', err.message); }
  }
}

module.exports = { Tracker };
