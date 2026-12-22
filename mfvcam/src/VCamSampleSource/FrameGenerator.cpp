#include "pch.h"
#include "FrameGenerator.h"

// The OBS relay writes the full NV12 frame into the shared feed. Copy it into
// the CPU-backed IMFSample supplied by the frame server. If no frame is
// available yet (or it changed while being copied), emit black rather than a
// torn image; the next sample request picks up a fresh complete frame.
