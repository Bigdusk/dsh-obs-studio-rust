/*
 * obs-window-helper: dependency-free Win32 window probe for dsh-obs-studio-rust.
 *
 * Prints one ASCII protocol line to stdout:
 *   none
 *   starting:<pid>
 *   focused:<pid>
 *   running:<pid>
 *   unresponsive:<pid>
 *
 * It finds top-level windows (including hidden-to-tray windows) owned by
 * obs64.exe with an OBS Studio / OBS-Studio / DSH-OBS Studio title, prefers a responsive
 * instance (newest first), restores/shows it, tries to focus it, and reports
 * whether that succeeded. It never terminates or restarts OBS.
 *
 * Build (x64 MSVC, static CRT so end users need no VC redistributable):
 *   cl /nologo /O2 /MT /W4 /DUNICODE /D_UNICODE /utf-8 obs-window-helper.c user32.lib /Fe:obs-window-helper.exe
 */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <tlhelp32.h>
#include <stdio.h>
#include <wchar.h>
#include <stdlib.h>

#define MAX_CANDIDATES 64
#define MAX_RESPONSIVE_CHECKS 4
#define RESPONSIVE_TIMEOUT_MS 1000
#define TITLE_CHARS 512
#define PATH_CHARS 32768

typedef struct {
    HWND hwnd;
    DWORD pid;
    ULARGE_INTEGER created;
} Candidate;

typedef struct {
    Candidate items[MAX_CANDIDATES];
    int count;
} Search;

static int starts_with(const wchar_t *text, const wchar_t *prefix)
{
    return wcsncmp(text, prefix, wcslen(prefix)) == 0;
}

static int basename_is_obs64(const wchar_t *path)
{
    const wchar_t *base = path;
    const wchar_t *p;
    for (p = path; *p != L'\0'; ++p) {
        if (*p == L'\\' || *p == L'/')
            base = p + 1;
    }
    return _wcsicmp(base, L"obs64.exe") == 0;
}

static BOOL inspect_obs_process(DWORD pid, ULARGE_INTEGER *created)
{
    HANDLE process;
    wchar_t path[PATH_CHARS];
    DWORD path_len = PATH_CHARS;
    FILETIME creation, exit_time, kernel, user;
    BOOL result = FALSE;

    process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (process == NULL)
        return FALSE;

    if (QueryFullProcessImageNameW(process, 0, path, &path_len) &&
        basename_is_obs64(path)) {
        result = TRUE;
        if (GetProcessTimes(process, &creation, &exit_time, &kernel, &user)) {
            created->LowPart = creation.dwLowDateTime;
            created->HighPart = creation.dwHighDateTime;
        } else {
            created->QuadPart = 0;
        }
    }
    CloseHandle(process);
    return result;
}

static BOOL CALLBACK enum_window(HWND hwnd, LPARAM lparam)
{
    Search *search = (Search *)lparam;
    wchar_t title[TITLE_CHARS];
    DWORD pid = 0;
    ULARGE_INTEGER created;
    int i;

    if (search->count >= MAX_CANDIDATES)
        return FALSE;

    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == 0)
        return TRUE;

    if (GetWindowTextW(hwnd, title, TITLE_CHARS) == 0)
        return TRUE;
    title[TITLE_CHARS - 1] = L'\0';
    if (!starts_with(title, L"OBS Studio") && !starts_with(title, L"OBS-Studio") &&
        !starts_with(title, L"DSH-OBS Studio"))
        return TRUE;

    /* Match the previous PowerShell probe: one candidate per process. */
    for (i = 0; i < search->count; ++i) {
        if (search->items[i].pid == pid)
            return TRUE;
    }

    created.QuadPart = 0;
    if (!inspect_obs_process(pid, &created))
        return TRUE;

    search->items[search->count].hwnd = hwnd;
    search->items[search->count].pid = pid;
    search->items[search->count].created = created;
    search->count++;
    return TRUE;
}

static int newest_first(const void *left, const void *right)
{
    const Candidate *a = (const Candidate *)left;
    const Candidate *b = (const Candidate *)right;
    if (a->created.QuadPart < b->created.QuadPart)
        return 1;
    if (a->created.QuadPart > b->created.QuadPart)
        return -1;
    return 0;
}

static DWORD find_obs_process_without_window(void)
{
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    PROCESSENTRY32W entry;
    DWORD found = 0;

    if (snapshot == INVALID_HANDLE_VALUE)
        return 0;
    entry.dwSize = sizeof(entry);
    if (Process32FirstW(snapshot, &entry)) {
        do {
            if (_wcsicmp(entry.szExeFile, L"obs64.exe") == 0) {
                found = entry.th32ProcessID;
                break;
            }
        } while (Process32NextW(snapshot, &entry));
    }
    CloseHandle(snapshot);
    return found;
}

static BOOL is_responsive(HWND hwnd)
{
    DWORD_PTR result = 0;
    return SendMessageTimeoutW(hwnd, WM_NULL, 0, 0,
                               SMTO_BLOCK | SMTO_ABORTIFHUNG,
                               RESPONSIVE_TIMEOUT_MS, &result) != 0;
}

int main(void)
{
    Search search;
    int chosen = -1;
    int checks;
    HWND hwnd;
    DWORD pid;

    search.count = 0;
    if (!EnumWindows(enum_window, (LPARAM)&search)) {
        /* EnumWindows returns FALSE only if our callback stopped early. */
        if (search.count == 0) {
            fputs("none\n", stdout);
            return 0;
        }
    }

    if (search.count == 0) {
        pid = find_obs_process_without_window();
        if (pid == 0)
            fputs("none\n", stdout);
        else
            printf("starting:%lu\n", (unsigned long)pid);
        return 0;
    }

    qsort(search.items, (size_t)search.count, sizeof(Candidate), newest_first);

    /* Prefer a responsive instance. Bound how many hung instances we probe so
       the helper itself cannot stall the Host's window wait indefinitely. */
    for (checks = 0; checks < search.count && checks < MAX_RESPONSIVE_CHECKS; ++checks) {
        if (is_responsive(search.items[checks].hwnd)) {
            chosen = checks;
            break;
        }
    }
    if (chosen < 0)
        chosen = 0;

    hwnd = search.items[chosen].hwnd;
    pid = search.items[chosen].pid;

    if (IsIconic(hwnd))
        ShowWindowAsync(hwnd, SW_RESTORE);
    else
        ShowWindowAsync(hwnd, SW_SHOW);
    BringWindowToTop(hwnd);
    SwitchToThisWindow(hwnd, TRUE);
    SetForegroundWindow(hwnd);
    Sleep(150);

    if (!is_responsive(hwnd)) {
        printf("unresponsive:%lu\n", (unsigned long)pid);
        return 0;
    }

    if (GetForegroundWindow() == hwnd)
        printf("focused:%lu\n", (unsigned long)pid);
    else
        printf("running:%lu\n", (unsigned long)pid);
    return 0;
}
