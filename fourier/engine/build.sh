# voice.wasm, fast.wasm: needs clang and lld.  mp3.wasm: also wasi-libc and the LAME source: sh engine/build.sh /path/to/lame
cd "$(dirname "$0")"
C="clang --target=wasm32 -O3 -ffast-math -fno-math-errno -nostdlib -msimd128 -mbulk-memory -fno-builtin-memset -fno-builtin-memcpy -Wl,--no-entry -Wl,--export-table -Wl,--initial-memory=4194304 -Wl,-z,stack-size=524288 -Wall -Wno-unused-function"
$C -o voice.wasm engine.c && $C -o fast.wasm fast.c
[ -n "$1" ] || exit 0
L=$1; T=$(mktemp -d); cat > $T/config.h <<'H'
#define STDC_HEADERS 1
#define HAVE_STDINT_H 1
#define HAVE_INTTYPES_H 1
#define HAVE_LIMITS_H 1
#define HAVE_STRING_H 1
#define HAVE_ERRNO_H 1
#define HAVE_MEMCPY 1
#define HAVE_STRCHR 1
#define SIZEOF_FLOAT 4
#define SIZEOF_DOUBLE 8
#define LAME_LIBRARY_BUILD 1
#define TAKEHIRO_IEEE754_HACK 1
#define USE_FAST_LOG 1
#define NDEBUG 1
typedef float ieee754_float32_t; typedef double ieee754_float64_t; typedef long double ieee854_float80_t;
H
clang --target=wasm32-wasi --sysroot=/usr -isystem /usr/include/wasm32-wasi -L/usr/lib/wasm32-wasi -O3 -ffast-math -msimd128 -mbulk-memory -DHAVE_CONFIG_H -I$T -I$L/include -I$L/libmp3lame -w -nostartfiles -nodefaultlibs -Wl,--no-entry -Wl,--strip-all -Wl,--allow-undefined -Wl,-z,stack-size=524288 -o mp3.wasm mp3.c $(ls $L/libmp3lame/*.c | grep -v mpglib_interface) -lc -lm
