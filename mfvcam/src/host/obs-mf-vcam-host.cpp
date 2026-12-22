// obs-mf-vcam-host: relay OBS's virtual-camera shared frame to a Windows 11
// Media Foundation virtual camera (MFCreateVirtualCamera).

#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfvirtualcamera.h>
#include <mferror.h>
#include <wrl/client.h>

#include <stdio.h>
#include <wchar.h>
#include <stdint.h>
#include <stdlib.h>
#include <string>
#include <cmath>

#include "../VCamSampleSource/frame_feed.h"

#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfsensorgroup.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "advapi32.lib")

using Microsoft::WRL::ComPtr;

namespace {

constexpr wchar_t kSourceClsid[] = L"{60C1F5D9-FD2E-425B-A023-6FAF86ADF87C}";
constexpr wchar_t kDefaultFriendlyName[] = L"OBS推流";
constexpr wchar_t kObsQueueName[] = L"OBSVirtualCamVideo";
constexpr DWORD kDefaultWaitMs = 30000;
constexpr int kFrameHeaderSize = 32;
constexpr uint32_t kObsQueueStarting = 1;
constexpr uint32_t kObsQueueReady = 2;
constexpr uint32_t kObsQueueStopping = 3;

volatile BOOL g_stop = FALSE;

BOOL WINAPI ConsoleCtrlHandler(DWORD type)
{
    if (type == CTRL_C_EVENT || type == CTRL_BREAK_EVENT || type == CTRL_CLOSE_EVENT) {
        g_stop = TRUE;
        return TRUE;
    }
    return FALSE;
}

void PrintError(const wchar_t* what, HRESULT hr)
{
    wchar_t* message = nullptr;
    const DWORD flags = FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS;
    FormatMessageW(flags, nullptr, static_cast<DWORD>(hr), 0, reinterpret_cast<wchar_t*>(&message), 0, nullptr);
    if (message) {
        size_t length = wcslen(message);
        while (length > 0 && (message[length - 1] == L'\r' || message[length - 1] == L'\n')) message[--length] = L'\0';
        fwprintf(stderr, L"%ls failed: 0x%08X %ls\n", what, static_cast<unsigned>(hr), message);
        LocalFree(message);
    } else {
        fwprintf(stderr, L"%ls failed: 0x%08X\n", what, static_cast<unsigned>(hr));
    }
    fflush(stderr);
}

struct ObsQueueHeader {
    volatile uint32_t write_idx;
    volatile uint32_t read_idx;
    volatile uint32_t state;
    uint32_t offsets[3];
    uint32_t type;
    uint32_t cx;
    uint32_t cy;
    uint64_t interval;
    uint32_t reserved[8];
};
static_assert(sizeof(ObsQueueHeader) == 80, "unexpected OBS queue header layout");
static_assert(offsetof(ObsQueueHeader, interval) == 40, "unexpected OBS queue interval offset");

struct FeedPublisher {
    HANDLE file = INVALID_HANDLE_VALUE;
    HANDLE mapping = nullptr;
    uint8_t* view = nullptr;
    size_t viewSize = 0;
    obsmf::FrameFeedHeader* header = nullptr;
    uint32_t frameBytes = 0;
    LONG64 sequence = 0;

    ~FeedPublisher() { Close(); }

    HRESULT Create(UINT width, UINT height, UINT fpsNumerator, UINT fpsDenominator)
    {
        const auto directory = L"C:\\Users\\Public\\Documents\\OBSMFVirtualCamera";
        if (!CreateDirectoryW(directory, nullptr) && GetLastError() != ERROR_ALREADY_EXISTS) {
            return HRESULT_FROM_WIN32(GetLastError());
        }

        file = CreateFileW(obsmf::kFrameFeedPath, GENERIC_READ | GENERIC_WRITE,
                           FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                           nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (file == INVALID_HANDLE_VALUE)
            return HRESULT_FROM_WIN32(GetLastError());

        frameBytes = width * height * 3 / 2;
        const uint32_t stride = obsmf::AlignUp(frameBytes, 4096);
        viewSize = static_cast<size_t>(obsmf::kFrameFeedHeaderOffset) + static_cast<size_t>(stride) * 3;
        mapping = CreateFileMappingW(file, nullptr, PAGE_READWRITE, 0,
                                      static_cast<DWORD>(viewSize), nullptr);
        if (!mapping) {
            const HRESULT hr = HRESULT_FROM_WIN32(GetLastError());
            Close();
            return hr;
        }
        view = static_cast<uint8_t*>(MapViewOfFile(mapping, FILE_MAP_WRITE, 0, 0, 0));
        if (!view) {
            const HRESULT hr = HRESULT_FROM_WIN32(GetLastError());
            Close();
            return hr;
        }

        ZeroMemory(view, viewSize);
        header = reinterpret_cast<obsmf::FrameFeedHeader*>(view);
        header->version = obsmf::kFrameFeedVersion;
        header->width = width;
        header->height = height;
        header->fpsNumerator = fpsNumerator;
        header->fpsDenominator = fpsDenominator;
        header->frameBytes = frameBytes;
        header->bufferCount = obsmf::kFrameFeedBufferCount;
        for (uint32_t i = 0; i < obsmf::kFrameFeedBufferCount; ++i)
            header->bufferOffsets[i] = obsmf::kFrameFeedHeaderOffset + stride * i;
        header->magic = obsmf::kFrameFeedMagic;
        MemoryBarrier();
        sequence = 1; // black initial frame
        InterlockedExchange64(&header->publishedSequence, sequence);
        InterlockedExchange(&header->state, obsmf::kFrameFeedStateReady);
        return S_OK;
    }

    void Publish(const uint8_t* source)
    {
        if (!header || !source)
            return;
        ++sequence;
        const uint32_t index = static_cast<uint32_t>(sequence % obsmf::kFrameFeedBufferCount);
        memcpy(view + header->bufferOffsets[index], source, frameBytes);
        MemoryBarrier();
        InterlockedExchange64(&header->publishedSequence, sequence);
    }

    void Stop()
    {
        if (header)
            InterlockedExchange(&header->state, obsmf::kFrameFeedStateStopped);
    }

    void Close()
    {
        if (header) { Stop(); header = nullptr; }
        if (view) { UnmapViewOfFile(view); view = nullptr; }
        if (mapping) { CloseHandle(mapping); mapping = nullptr; }
        if (file != INVALID_HANDLE_VALUE) { CloseHandle(file); file = INVALID_HANDLE_VALUE; }
    }
};

void PrintUsage()
{
    fwprintf(stderr,
        L"Usage: obs-mf-vcam-host.exe [--name FRIENDLY_NAME] [--wait-ms N] [--seconds N]\n"
        L"OBS must have its built-in Virtual Camera running (output to Program/Scene/Source).\n");
}

} // namespace

int wmain(int argc, wchar_t** argv)
{
    SetConsoleOutputCP(CP_UTF8);
    SetConsoleCtrlHandler(ConsoleCtrlHandler, TRUE);

    std::wstring friendlyName = kDefaultFriendlyName;
    DWORD waitMs = kDefaultWaitMs;
    DWORD runSeconds = 0;
    for (int i = 1; i < argc; ++i) {
        if (wcscmp(argv[i], L"--name") == 0 && i + 1 < argc) {
            friendlyName = argv[++i];
        } else if (wcscmp(argv[i], L"--wait-ms") == 0 && i + 1 < argc) {
            waitMs = static_cast<DWORD>(wcstoul(argv[++i], nullptr, 10));
        } else if (wcscmp(argv[i], L"--seconds") == 0 && i + 1 < argc) {
            runSeconds = static_cast<DWORD>(wcstoul(argv[++i], nullptr, 10));
        } else if (wcscmp(argv[i], L"--help") == 0 || wcscmp(argv[i], L"-h") == 0) {
            PrintUsage();
            return 0;
        } else {
            PrintUsage();
            return 2;
        }
    }
    if (friendlyName.empty()) friendlyName = kDefaultFriendlyName;

    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(hr) && hr != RPC_E_CHANGED_MODE) {
        PrintError(L"CoInitializeEx", hr);
        return 1;
    }
    const bool comInitialized = SUCCEEDED(hr);
    hr = MFStartup(MF_VERSION);
    if (FAILED(hr)) {
        PrintError(L"MFStartup", hr);
        if (comInitialized) CoUninitialize();
        return 1;
    }

    BOOL supported = FALSE;
    hr = MFIsVirtualCameraTypeSupported(MFVirtualCameraType_SoftwareCameraSource, &supported);
    if (FAILED(hr) || !supported) {
        if (SUCCEEDED(hr)) hr = HRESULT_FROM_WIN32(ERROR_NOT_SUPPORTED);
        PrintError(L"Media Foundation virtual camera support", hr);
        MFShutdown();
        if (comInitialized) CoUninitialize();
        return 1;
    }

    HANDLE queueMapping = nullptr;
    void* queueView = nullptr;
    const ULONGLONG waitStart = GetTickCount64();
    for (;;) {
        queueMapping = OpenFileMappingW(FILE_MAP_READ, FALSE, kObsQueueName);
        if (queueMapping) {
            queueView = MapViewOfFile(queueMapping, FILE_MAP_READ, 0, 0, 0);
            if (queueView) break;
            CloseHandle(queueMapping);
            queueMapping = nullptr;
        }
        if (GetTickCount64() - waitStart >= waitMs) {
            fwprintf(stderr,
                L"Timed out waiting for OBS virtual-camera shared memory. "
                L"Start OBS's built-in Virtual Camera first (choose Program/Scene/Source).\n");
            MFShutdown();
            if (comInitialized) CoUninitialize();
            return 3;
        }
        Sleep(100);
    }

    auto* obs = static_cast<ObsQueueHeader*>(queueView);
    while (obs->state != kObsQueueReady || obs->cx == 0 || obs->cy == 0) {
        if (GetTickCount64() - waitStart >= waitMs) {
            fwprintf(stderr, L"OBS virtual-camera queue did not become ready.\n");
            UnmapViewOfFile(queueView);
            CloseHandle(queueMapping);
            return 3;
        }
        Sleep(100);
    }
    const UINT width = obs->cx;
    const UINT height = obs->cy;
    if (width < 2 || height < 2 || width > 8192 || height > 8192 || obs->interval == 0 || (width & 1) || (height & 1)) {
        fwprintf(stderr, L"Unsupported OBS virtual-camera frame geometry: %ux%u, interval=%llu\n",
                 width, height, static_cast<unsigned long long>(obs->interval));
        return 4;
    }
    UINT fps = static_cast<UINT>(llround(10000000.0 / static_cast<double>(obs->interval)));
    if (fps == 0 || fps > 240) fps = 30;
    const uint32_t frameBytes = width * height * 3 / 2;

    FeedPublisher feed;
    hr = feed.Create(width, height, fps, 1);
    if (FAILED(hr)) {
        PrintError(L"Create frame feed", hr);
        return 5;
    }

    ComPtr<IMFVirtualCamera> vcam;
    hr = MFCreateVirtualCamera(
        MFVirtualCameraType_SoftwareCameraSource,
        MFVirtualCameraLifetime_Session,
        MFVirtualCameraAccess_CurrentUser,
        friendlyName.c_str(),
        kSourceClsid,
        nullptr,
        0,
        vcam.GetAddressOf());
    if (FAILED(hr)) {
        PrintError(L"MFCreateVirtualCamera", hr);
        return 6;
    }
    hr = vcam->Start(nullptr);
    if (FAILED(hr)) {
        PrintError(L"IMFVirtualCamera::Start", hr);
        return 6;
    }

    wprintf(L"READY name=\"%ls\" source=%ux%u@%ufps frames=%u\n",
            friendlyName.c_str(), width, height, fps, frameBytes);
    fflush(stdout);

    DWORD lastReadIndex = 0;
    bool copiedFirst = false;
    DWORD lastWriteIndex = 0;
    ULONGLONG lastWriterTick = GetTickCount64();
    const ULONGLONG runStart = GetTickCount64();
    const uint64_t interval = obs->interval;
    bool timeExpired = false;
    bool geometryChanged = false;
    bool waitingLogged = false;

    // OBS's video_queue_create() first calls OpenFileMapping(OBSVirtualCamVideo)
    // and refuses to create the section if any reader still holds it. Release
    // our mapping as soon as OBS stops, and reattach when OBS is restarted.
    while (!g_stop) {
        if (runSeconds != 0 && GetTickCount64() - runStart >= static_cast<ULONGLONG>(runSeconds) * 1000) {
            timeExpired = true;
            break;
        }

        if (!obs) {
            HANDLE mapping = OpenFileMappingW(FILE_MAP_READ, FALSE, kObsQueueName);
            if (!mapping) {
                if (!waitingLogged) {
                    wprintf(L"Waiting for OBS virtual camera to restart...\n");
                    fflush(stdout);
                    waitingLogged = true;
                }
                Sleep(100);
                continue;
            }
            void* view = MapViewOfFile(mapping, FILE_MAP_READ, 0, 0, 0);
            if (!view) {
                CloseHandle(mapping);
                Sleep(100);
                continue;
            }
            auto* candidate = static_cast<ObsQueueHeader*>(view);
            if (candidate->state == kObsQueueStopping) {
                // Strange stale section with no writer; let its handles go and
                // look for the real new one.
                UnmapViewOfFile(view);
                CloseHandle(mapping);
                Sleep(50);
                continue;
            }
            queueMapping = mapping;
            queueView = view;
            obs = candidate;
            lastReadIndex = 0;
            copiedFirst = false;
            lastWriteIndex = 0;
            lastWriterTick = GetTickCount64();
            continue;
        }

        if (obs->state == kObsQueueStopping) {
            UnmapViewOfFile(queueView);
            queueView = nullptr;
            CloseHandle(queueMapping);
            queueMapping = nullptr;
            obs = nullptr;
            continue;
        }
        if (obs->state != kObsQueueReady) {
            Sleep(10);
            continue;
        }
        if (obs->cx != width || obs->cy != height || obs->interval != interval) {
            geometryChanged = true;
            break;
        }

        const DWORD writeIndex = *reinterpret_cast<volatile LONG*>(&obs->write_idx);
        const ULONGLONG now = GetTickCount64();
        if (writeIndex != lastWriteIndex) {
            lastWriteIndex = writeIndex;
            lastWriterTick = now;
        } else if (now - lastWriterTick > 1500) {
            // Also catches an OBS crash, which leaves the old section's state
            // at READY because its writer never ran cleanup.
            fwprintf(stderr, L"OBS virtual-camera writer stopped; reconnecting...\n");
            UnmapViewOfFile(queueView);
            queueView = nullptr;
            CloseHandle(queueMapping);
            queueMapping = nullptr;
            obs = nullptr;
            continue;
        }

        if (waitingLogged) {
            wprintf(L"Reattached to OBS virtual camera\n");
            fflush(stdout);
            waitingLogged = false;
        }

        const DWORD readIndex = *reinterpret_cast<volatile LONG*>(&obs->read_idx);
        if (readIndex != 0 && (readIndex != lastReadIndex || !copiedFirst)) {
            const uint32_t index = readIndex % 3;
            const uint32_t offset = obs->offsets[index];
            if (offset >= kFrameHeaderSize) {
                MemoryBarrier();
                feed.Publish(static_cast<const uint8_t*>(queueView) + offset + kFrameHeaderSize);
                lastReadIndex = readIndex;
                copiedFirst = true;
            }
        }
        Sleep(4);
    }

    if (geometryChanged) {
        fwprintf(stderr,
            L"OBS virtual-camera output format changed (this host was %ux%u@%ufps). "
            L"Restart obs-mf-vcam-host.exe to pick up the new format.\n",
            width, height, fps);
    }
    feed.Stop();
    vcam->Remove();
    vcam.Reset();
    if (queueView) UnmapViewOfFile(queueView);
    if (queueMapping) CloseHandle(queueMapping);
    MFShutdown();
    if (comInitialized) CoUninitialize();
    fwprintf(stderr, L"Stopped.\n");
    return geometryChanged ? 7 : 0;
}
