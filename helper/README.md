# obs-window-helper

Tiny static Win32 helper used by `lib/launcher.js` for the OBS window probe and
focus operation. Bundling it means the plugin needs no PowerShell, .NET, Node
package, or VC++ runtime on the target machine: only Windows itself.

## Protocol

Each invocation prints exactly one ASCII line to stdout:

```text
none
starting:<pid>
focused:<pid>
running:<pid>
unresponsive:<pid>
```

The helper:

1. Enumerates top-level OBS Studio / OBS-Studio windows owned by `obs64.exe`
   (including hidden-to-tray windows), one candidate per process.
2. Prefers a responsive instance (newest first, up to four hung-candidate
   probes); if all are hung, reports `unresponsive` without killing anything.
3. Restores/shows the chosen window, tries to bring it to the foreground and
   reports `focused` or `running`; it never closes, restarts, or terminates OBS.
4. If an `obs64.exe` process exists with no OBS-titled window yet, prints
   `starting:<pid>`.

## Build

From an **x64 Native Tools Command Prompt for VS 2022**:

```bat
cl /nologo /O2 /MT /W4 /DUNICODE /D_UNICODE /utf-8 obs-window-helper.c user32.lib /Fe:obs-window-helper.exe
```

`/MT` statically links the C runtime. The binary imports only `KERNEL32.dll`
and `USER32.dll` (plus the Windows system DLLs linked by those APIs), so no
VC++ redistributable is required.

Source and helper are covered by the repository's MIT `LICENSE`.
