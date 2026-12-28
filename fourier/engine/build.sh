cd "$(dirname "$0")"
C="clang --target=wasm32 -O3 -ffast-math -fno-math-errno -nostdlib -msimd128 -mbulk-memory -fno-builtin-memset -fno-builtin-memcpy -Wl,--no-entry -Wl,--export-table -Wl,--initial-memory=4194304 -Wl,-z,stack-size=524288 -Wall -Wno-unused-function"
$C -o voice.wasm engine.c
