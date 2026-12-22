#pragma once

#include "frame_feed.h"

// Reads the newest NV12 frame that obs-mf-vcam-host relays from OBS.
// This replaces the original Direct2D test-pattern generator of VCamSample.
class FrameGenerator
{
public:
    HRESULT OpenFeed()
    {
        const HRESULT hr = _feed.Open();
        if (FAILED(hr))
            return hr;
        const auto metadata = _feed.Metadata();
        _width = metadata.width;
        _height = metadata.height;
        _fpsNumerator = metadata.fpsNumerator;
        _fpsDenominator = metadata.fpsDenominator;
        _frameBytes = metadata.frameBytes;
        return S_OK;
    }

    UINT Width() const { return _width; }
    UINT Height() const { return _height; }
    UINT FpsNumerator() const { return _fpsNumerator; }
    UINT FpsDenominator() const { return _fpsDenominator; }
    uint32_t FrameBytes() const { return _frameBytes; }

    LONGLONG SampleDuration() const
    {
        if (_fpsNumerator == 0)
            return 333333;
        return 10000000LL * _fpsDenominator / _fpsNumerator;
    }

    HRESULT Generate(IMFSample* sample, REFGUID format, IMFSample** outSample)
    {
        if (!sample || !outSample)
            return E_POINTER;
        *outSample = nullptr;
        if (format != MFVideoFormat_NV12)
            return MF_E_INVALIDMEDIATYPE;
        if (!_feed.IsOpen())
            return MF_E_NOT_INITIALIZED;

        wil::com_ptr_nothrow<IMFMediaBuffer> mediaBuffer;
        RETURN_IF_FAILED(sample->GetBufferByIndex(0, &mediaBuffer));

        BYTE* data = nullptr;
        DWORD maxLength = 0;
        RETURN_IF_FAILED(mediaBuffer->Lock(&data, &maxLength, nullptr));
        if (maxLength < _frameBytes) {
            mediaBuffer->Unlock();
            return E_OUTOFMEMORY;
        }

        // A live camera should produce one sample per new OBS frame, not return
        // the same newest frame as fast as a caller can ask. Waiting for the
        // feed sequence to advance also keeps SourceReader/Camera at ~30 fps.
        LONG64 sequence = _feed.Sequence();
        for (int wait = 0; wait < 125 && sequence <= _lastSequence; ++wait) {
            Sleep(2);
            sequence = _feed.Sequence();
        }
        if (!_feed.CopyLatest(data, maxLength))
            memset(data, 0, _frameBytes);
        if (sequence > _lastSequence)
            _lastSequence = sequence;
        const HRESULT setLengthResult = mediaBuffer->SetCurrentLength(_frameBytes);
        mediaBuffer->Unlock();
        RETURN_IF_FAILED(setLengthResult);

        sample->AddRef();
        *outSample = sample;
        return S_OK;
    }

private:
    obsmf::FrameFeedReader _feed;
    UINT _width = 0;
    UINT _height = 0;
    UINT _fpsNumerator = 0;
    UINT _fpsDenominator = 0;
    uint32_t _frameBytes = 0;
    LONG64 _lastSequence = 0;
};
