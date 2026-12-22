#pragma once

// Cross-session NV12 frame channel for obs-mf-virtualcam.
//
// OBS creates its virtual-camera queue (OBSVirtualCamVideo) in the interactive
// user's session, while the Media Foundation virtual camera source is loaded by
// Windows Frame Server services. A plain session-local shared mapping cannot be
// opened across those sessions, so a host process relays the newest OBS frame
// into this file-backed triple buffer in a shared, readable folder.

#include <windows.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>

namespace obsmf {

inline constexpr wchar_t kFrameFeedPath[] = L"C:\\Users\\Public\\Documents\\OBSMFVirtualCamera\\frame_feed.bin";
inline constexpr uint32_t kFrameFeedMagic = 0x4346564F; // 'OVFC' little endian
inline constexpr uint32_t kFrameFeedVersion = 1;
inline constexpr uint32_t kFrameFeedBufferCount = 3;
inline constexpr uint32_t kFrameFeedHeaderOffset = 4096;
inline constexpr LONG kFrameFeedStateStopped = 0;
inline constexpr LONG kFrameFeedStateReady = 1;

struct alignas(8) FrameFeedHeader {
    uint32_t magic;
    uint32_t version;
    LONG64 publishedSequence;    // 1-based; incremented after a whole frame is published
    uint32_t width;
    uint32_t height;
    uint32_t fpsNumerator;
    uint32_t fpsDenominator;
    uint32_t frameBytes;
    uint32_t bufferCount;
    uint32_t bufferOffsets[kFrameFeedBufferCount];
    LONG state;
    uint32_t reserved[10];
};
static_assert(sizeof(FrameFeedHeader) == 96, "unexpected FrameFeedHeader layout");
static_assert(offsetof(FrameFeedHeader, publishedSequence) == 8, "unexpected sequence offset");
static_assert(offsetof(FrameFeedHeader, state) == 52, "unexpected state offset");
static_assert(kFrameFeedHeaderOffset >= sizeof(FrameFeedHeader), "header offset too small");

struct FrameFeedMetadata {
    uint32_t width = 0;
    uint32_t height = 0;
    uint32_t fpsNumerator = 0;
    uint32_t fpsDenominator = 0;
    uint32_t frameBytes = 0;
};

inline uint32_t AlignUp(uint32_t value, uint32_t alignment)
{
    return (value + alignment - 1) / alignment * alignment;
}

inline LONG64 ReadPublishedSequence(const FrameFeedHeader* header)
{
    // The reader maps the feed PAGE_READONLY. Use an aligned 64-bit load (not
    // InterlockedCompareExchange64, which asks for write access and faults).
    // 64-bit Windows guarantees atomic aligned 64-bit loads; the barrier
    // orders the frame bytes before the sequence check.
    MemoryBarrier();
    return *const_cast<volatile LONG64*>(&header->publishedSequence);
}

inline bool ValidateFrameFeedHeader(const FrameFeedHeader* header)
{
    if (!header)
        return false;
    if (header->magic != kFrameFeedMagic || header->version != kFrameFeedVersion)
        return false;
    if (header->bufferCount != kFrameFeedBufferCount)
        return false;
    if (header->width == 0 || header->height == 0 || header->width > 8192 || header->height > 8192)
        return false;
    if (header->fpsNumerator == 0 || header->fpsDenominator == 0)
        return false;
    const uint64_t expectedBytes = (uint64_t)header->width * header->height * 3 / 2;
    if (expectedBytes != header->frameBytes || expectedBytes == 0 || expectedBytes > 256ULL * 1024 * 1024)
        return false;
    for (uint32_t i = 0; i < kFrameFeedBufferCount; ++i) {
        const uint64_t offset = header->bufferOffsets[i];
        if (offset < kFrameFeedHeaderOffset || offset + expectedBytes > 512ULL * 1024 * 1024)
            return false;
    }
    return true;
}

class FrameFeedReader {
public:
    FrameFeedReader() = default;
    ~FrameFeedReader() { Close(); }
    FrameFeedReader(const FrameFeedReader&) = delete;
    FrameFeedReader& operator=(const FrameFeedReader&) = delete;

    HRESULT Open(const wchar_t* path = kFrameFeedPath)
    {
        Close();
        _file = CreateFileW(path, GENERIC_READ,
                            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                            nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
        if (_file == INVALID_HANDLE_VALUE)
            return HRESULT_FROM_WIN32(GetLastError());

        _mapping = CreateFileMappingW(_file, nullptr, PAGE_READONLY, 0, 0, nullptr);
        if (!_mapping) {
            const DWORD error = GetLastError();
            Close();
            return HRESULT_FROM_WIN32(error);
        }

        _view = static_cast<const uint8_t*>(MapViewOfFile(_mapping, FILE_MAP_READ, 0, 0, 0));
        if (!_view) {
            const DWORD error = GetLastError();
            Close();
            return HRESULT_FROM_WIN32(error);
        }

        _header = reinterpret_cast<const FrameFeedHeader*>(_view);
        if (!ValidateFrameFeedHeader(_header)) {
            Close();
            return E_FAIL;
        }
        return S_OK;
    }

    bool IsOpen() const { return _header != nullptr; }
    LONG64 Sequence() const { return _header ? ReadPublishedSequence(_header) : 0; }

    FrameFeedMetadata Metadata() const
    {
        FrameFeedMetadata metadata;
        if (_header) {
            metadata.width = _header->width;
            metadata.height = _header->height;
            metadata.fpsNumerator = _header->fpsNumerator;
            metadata.fpsDenominator = _header->fpsDenominator;
            metadata.frameBytes = _header->frameBytes;
        }
        return metadata;
    }

    bool CopyLatest(uint8_t* destination, uint32_t capacity) const
    {
        if (!_header || !destination || capacity < _header->frameBytes)
            return false;
        for (int attempt = 0; attempt < 3; ++attempt) {
            const LONG64 sequence = ReadPublishedSequence(_header);
            if (sequence <= 0)
                return false;
            const uint32_t index = static_cast<uint32_t>(sequence % kFrameFeedBufferCount);
            memcpy(destination, _view + _header->bufferOffsets[index], _header->frameBytes);
            MemoryBarrier();
            if (ReadPublishedSequence(_header) == sequence)
                return true;
        }
        return false;
    }

    void Close()
    {
        _header = nullptr;
        if (_view) { UnmapViewOfFile(_view); _view = nullptr; }
        if (_mapping) { CloseHandle(_mapping); _mapping = nullptr; }
        if (_file != INVALID_HANDLE_VALUE) { CloseHandle(_file); _file = INVALID_HANDLE_VALUE; }
    }

private:
    HANDLE _file = INVALID_HANDLE_VALUE;
    HANDLE _mapping = nullptr;
    const uint8_t* _view = nullptr;
    const FrameFeedHeader* _header = nullptr;
};

} // namespace obsmf
