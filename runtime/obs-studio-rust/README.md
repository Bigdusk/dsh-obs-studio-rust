# Bundled OBS-Studio-Rust runtime

This folder is a prebuilt Windows x64 OBS-Studio-Rust **1.1.1** runtime built from
[obs-rust/obs-studio](https://github.com/obs-rust/obs-studio) at commit
[`44280162addc277bb01f02b03b3135dab5416fda`](https://github.com/obs-rust/obs-studio/tree/44280162addc277bb01f02b03b3135dab5416fda)
(2026-12-21). It is included in the plugin so `dsh-obs-studio-rust` does not need
an external OBS installation.

Build environment: Visual Studio 2022 Build Tools (MSVC 14.44), Windows SDK
10.0.26100, the upstream pinned dependencies/Qt6/CEF and Rust nightly
2026-11-13. No upstream source files were edited. Local CMake options:
`CMAKE_COMPILE_WARNING_AS_ERROR=OFF`, VS 2022 generator (the upstream preset
targets VS 2026), `ENABLE_VIRTUALCAM=ON`; all default feature modules were built.

## Packaging adjustments

- Debug symbols (`*.pdb`) are omitted; they are not needed at runtime.
- `core/obs-browser/libcef.dll` is 278,149,632 bytes, above GitHub's 100 MB
  per-file limit. It is stored losslessly as three sequential chunks
  (`libcef.dll.part001` … `part003`). `runtime-manifest.json` records the
  original byte size, chunk sizes and full SHA-256.
- On first launch the plugin reassembles those chunks atomically into
  `core/obs-browser/libcef.dll`, verifies the SHA-256, then launches OBS. A
  corrupt/incomplete chunk fails closed with a `runtime-integrity` error and
  leaves no partial DLL behind. Later launches only check the size and marker.
- The runtime starts with a fresh portable profile in
  `config/obs-studio-rust/global.ini` using the OpenGL renderer. No user
  profiles, scenes, logs or credentials are bundled. User state created by
  running OBS is kept local and ignored by git.

## License

OBS-Studio-Rust is an independent GPL-2.0 project. The bundled runtime is
covered by the GNU General Public License v2; see [`COPYING`](COPYING) in this
folder and the upstream repository for the corresponding source and notices.
The DeepSeek Harness plugin glue in the parent repository is MIT-licensed; see
the repository root [`LICENSE`](../../LICENSE).
