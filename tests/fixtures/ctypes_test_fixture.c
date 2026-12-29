/*
 * Native fixture for the node-ctypes tests (and their Python ctypes twins):
 * C functions that exercise the cases libc cannot, such as structures by
 * value with bit fields, array parameters and reentrant variadic calls.
 *
 * Built by `npm run build:test-fixture` (run automatically by `npm test` in
 * tests/) into build/fixture/; not part of the published package.
 */

#include <errno.h>
#include <math.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#if defined(__x86_64__) || defined(_M_X64)
#include <emmintrin.h>
#endif

#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#define FIXTURE_API __declspec(dllexport)
#else
#include <pthread.h>
#include <time.h>
#define FIXTURE_API __attribute__((visibility("default")))
#endif

FIXTURE_API int32_t fixture_global_value = 42;
FIXTURE_API int32_t* fixture_global_pointer = &fixture_global_value;
struct FixtureGlobalRecord {
  int32_t value;
  int32_t* pointer;
};
FIXTURE_API struct FixtureGlobalRecord fixture_global_record = {7, &fixture_global_value};
FIXTURE_API void fixture_reset_global_pointer(void) {
  fixture_global_record.pointer = &fixture_global_value;
}
FIXTURE_API void fixture_clear_global_pointer(void) {
  fixture_global_record.pointer = NULL;
}
static int32_t fixture_increment(int32_t value) {
  return value + 1;
}

#ifdef _MSC_VER
#define FIXTURE_THREAD_LOCAL __declspec(thread)
#else
#define FIXTURE_THREAD_LOCAL _Thread_local
#endif

static FIXTURE_THREAD_LOCAL intptr_t fixture_context;
static FIXTURE_THREAD_LOCAL intptr_t fixture_native_error;
static FIXTURE_THREAD_LOCAL int fixture_notifications;

FIXTURE_API void fixture_notify_context(void) {
  fixture_notifications += fixture_context == -1 ? 1 : -1000;
}

FIXTURE_API void* fixture_suspend_context(void) {
  intptr_t state = fixture_context;
  fixture_context = -1;
  return (void*)state;
}
FIXTURE_API void fixture_resume_context(void* state) {
  fixture_context = fixture_context == -1 ? (intptr_t)state : -2;
}
FIXTURE_API void fixture_set_native_error(void* error) {
  fixture_native_error = (intptr_t)error;
}
FIXTURE_API intptr_t fixture_current_context(void) {
  return fixture_context;
}
FIXTURE_API int32_t fixture_context_callback(int32_t (*callback)(int32_t), int32_t value) {
  intptr_t previous_context = fixture_context;
  intptr_t previous_error = fixture_native_error;
  fixture_context = value;
  fixture_native_error = 0;
  int32_t result = callback(value);
  if (fixture_context != value) {
    result = -999;
  } else if (fixture_native_error != 0) {
    result = -(int32_t)fixture_native_error;
  }
  fixture_context = previous_context;
  fixture_native_error = previous_error;
  return result;
}
FIXTURE_API int32_t fixture_notified_context_callback(int32_t (*callback)(int32_t), int32_t value) {
  int previous = fixture_notifications;
  fixture_notifications = 0;
  int32_t result = fixture_context_callback(callback, value);
  if (fixture_notifications != 1) {
    result = -998;
  }
  fixture_notifications = previous;
  return result;
}

struct FixtureFunctionRecord {
  int32_t (*function)(int32_t);
};
FIXTURE_API struct FixtureFunctionRecord fixture_global_function = {fixture_increment};

#ifdef _WIN32
static wchar_t fixture_unload_path[4096];
FIXTURE_API int32_t fixture_set_unload_marker(const char* path) {
  return MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, fixture_unload_path, 4096) > 0;
}
BOOL WINAPI DllMain(HINSTANCE module, DWORD reason, LPVOID reserved) {
  (void)module;
  (void)reserved;
  if (reason == DLL_PROCESS_DETACH && fixture_unload_path[0]) {
    HANDLE file = CreateFileW(fixture_unload_path, GENERIC_WRITE, FILE_SHARE_READ, NULL, CREATE_ALWAYS,
                              FILE_ATTRIBUTE_NORMAL, NULL);
    if (file != INVALID_HANDLE_VALUE) {
      DWORD written;
      WriteFile(file, "unloaded", 8, &written, NULL);
      CloseHandle(file);
    }
  }
  return TRUE;
}
#else
static char fixture_unload_path[4096];
FIXTURE_API int32_t fixture_set_unload_marker(const char* path) {
  const size_t size = strlen(path);
  if (size >= sizeof(fixture_unload_path)) {
    return 0;
  }
  memcpy(fixture_unload_path, path, size + 1);
  return 1;
}
__attribute__((destructor)) static void fixture_on_unload(void) {
  if (fixture_unload_path[0]) {
    FILE* file = fopen(fixture_unload_path, "w");
    if (file) {
      fputs("unloaded", file);
      fclose(file);
    }
  }
}
#endif

#if defined(_MSC_VER) && !defined(__clang__)
#define FIXTURE_ALIGN16 __declspec(align(16))
#define FIXTURE_TYPE_ALIGN16 __declspec(align(16))
#else
#define FIXTURE_ALIGN16 _Alignas(16)
#define FIXTURE_TYPE_ALIGN16 __attribute__((aligned(16)))
#endif

/* Array parameters: arrays are passed by address. */

FIXTURE_API uintptr_t fixture_address(const void* pointer) {
  return (uintptr_t)pointer;
}

FIXTURE_API const void* fixture_echo_pointer(const void* pointer) {
  return pointer;
}

FIXTURE_API size_t fixture_echo_size_t(size_t value) {
  return value;
}

FIXTURE_API int32_t fixture_benchmark_zero(void) {
  return 7;
}

/* Monotonic time in microseconds. */
static uint64_t fixture_now_us(void) {
#ifdef _WIN32
  LARGE_INTEGER frequency;
  LARGE_INTEGER counter;
  QueryPerformanceFrequency(&frequency);
  QueryPerformanceCounter(&counter);
  return (uint64_t)(counter.QuadPart / (frequency.QuadPart / 1000000));
#else
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  return (uint64_t)now.tv_sec * 1000000u + (uint64_t)now.tv_nsec / 1000u;
#endif
}

/* Keeps the calling thread busy for `microseconds` (a native call of known
 * duration, shorter and more precise than a sleep); returns them. */
FIXTURE_API uint32_t fixture_busy_wait_us(uint32_t microseconds) {
  const uint64_t end = fixture_now_us() + microseconds;
  while (fixture_now_us() < end) {
  }
  return microseconds;
}

/* Identity of the thread that runs the call; the argument is ignored (a slot
 * for argument adapters such as from_param). */
FIXTURE_API uint64_t fixture_current_thread(const void* unused) {
  (void)unused;
#ifdef _WIN32
  return (uint64_t)GetCurrentThreadId();
#else
  return (uint64_t)(uintptr_t)pthread_self();
#endif
}

FIXTURE_API size_t fixture_string_length(const char* value) {
  return strlen(value);
}

// strlen(first) with a NULL second, otherwise strlen(first) + strlen(second) + 1.
FIXTURE_API size_t fixture_string_lengths_nullable(const char* first, const char* second) {
  return second == NULL ? strlen(first) : strlen(first) + strlen(second) + 1;
}

FIXTURE_API size_t fixture_wstring_length(const wchar_t* value) {
  return wcslen(value);
}

FIXTURE_API size_t fixture_mixed_string_lengths(const char* first, const wchar_t* middle, const char* last) {
  return strlen(first) + wcslen(middle) + strlen(last);
}

#define FIXTURE_SCALAR(name, type)                                               \
  FIXTURE_API type fixture_scalar_##name(type value) {                           \
    return value;                                                                \
  }                                                                              \
  FIXTURE_API type fixture_scalar_##name##_tail(type value, const char* tail) {  \
    (void)tail;                                                                  \
    return value;                                                                \
  }                                                                              \
  FIXTURE_API type fixture_callback_##name(type (*callback)(type), type value) { \
    return callback(value);                                                      \
  }

FIXTURE_SCALAR(i8, int8_t)
FIXTURE_SCALAR(u8, uint8_t)
FIXTURE_SCALAR(i16, int16_t)
FIXTURE_SCALAR(u16, uint16_t)
FIXTURE_SCALAR(i32, int32_t)
FIXTURE_SCALAR(u32, uint32_t)
FIXTURE_SCALAR(i64, int64_t)
FIXTURE_SCALAR(u64, uint64_t)
FIXTURE_SCALAR(size, size_t)
FIXTURE_SCALAR(ssize, intptr_t)
FIXTURE_SCALAR(long, long)
FIXTURE_SCALAR(ulong, unsigned long)
FIXTURE_SCALAR(float, float)
FIXTURE_SCALAR(double, double)
FIXTURE_SCALAR(char, char)
FIXTURE_SCALAR(wchar, wchar_t)
FIXTURE_SCALAR(bool, bool)

#undef FIXTURE_SCALAR

#define FIXTURE_CALLBACK_RESULT(name, type)                                                                      \
  FIXTURE_API int32_t fixture_callback_result_##name(type (*callback)(int32_t), int32_t input, uint32_t count) { \
    int32_t last = 0;                                                                                            \
    for (uint32_t i = 0; i < count; ++i) {                                                                       \
      last = callback(input);                                                                                    \
    }                                                                                                            \
    return last;                                                                                                 \
  }

FIXTURE_CALLBACK_RESULT(i8, int8_t)
FIXTURE_CALLBACK_RESULT(u8, uint8_t)
FIXTURE_CALLBACK_RESULT(i16, int16_t)
FIXTURE_CALLBACK_RESULT(u16, uint16_t)
FIXTURE_CALLBACK_RESULT(i32, int32_t)

#undef FIXTURE_CALLBACK_RESULT

FIXTURE_API int32_t fixture_callback_zero(int32_t (*callback)(void)) {
  return callback();
}

FIXTURE_API int32_t fixture_callback_void(void (*callback)(void)) {
  callback();
  return 73;
}

FIXTURE_API void* fixture_callback_pointer(void* (*callback)(void*), void* value) {
  return callback(value);
}

FIXTURE_API const char* fixture_callback_string(const char* (*callback)(const char*), const char* value) {
  return callback(value);
}

FIXTURE_API const wchar_t* fixture_callback_wstring(const wchar_t* (*callback)(const wchar_t*), const wchar_t* value) {
  return callback(value);
}

FIXTURE_API int64_t fixture_callback_narrow_stack(int64_t (*callback)(int8_t,
                                                                      uint8_t,
                                                                      int16_t,
                                                                      uint16_t,
                                                                      int8_t,
                                                                      uint8_t,
                                                                      int16_t,
                                                                      uint16_t,
                                                                      int8_t,
                                                                      uint8_t,
                                                                      int16_t,
                                                                      uint16_t,
                                                                      int8_t,
                                                                      uint8_t,
                                                                      int16_t,
                                                                      uint16_t)) {
  return callback(-128, 255, -32768, 65535, -1, 128, -2, 32768, -127, 254, -32767, 65534, -3, 129, -4, 32769);
}

FIXTURE_API double fixture_callback_mixed_stack(double (*callback)(int32_t,
                                                                   float,
                                                                   double,
                                                                   int32_t,
                                                                   float,
                                                                   double,
                                                                   int32_t,
                                                                   float,
                                                                   double,
                                                                   int32_t,
                                                                   float,
                                                                   double,
                                                                   int32_t,
                                                                   float,
                                                                   double,
                                                                   int32_t,
                                                                   float,
                                                                   double,
                                                                   int32_t,
                                                                   float,
                                                                   double,
                                                                   int32_t,
                                                                   float,
                                                                   double,
                                                                   int32_t,
                                                                   float,
                                                                   double)) {
  return callback(-1, 0.25f, 0.5, -2, 1.25f, 1.5, -3, 2.25f, 2.5, -4, 3.25f, 3.5, -5, 4.25f, 4.5, -6, 5.25f, 5.5, -7,
                  6.25f, 6.5, -8, 7.25f, 7.5, -9, 8.25f, 8.5);
}

FIXTURE_API double fixture_callback_narrow_mixed_stack(double (*callback)(int32_t,
                                                                          int32_t,
                                                                          int32_t,
                                                                          int32_t,
                                                                          int32_t,
                                                                          int32_t,
                                                                          int32_t,
                                                                          int32_t,
                                                                          double,
                                                                          double,
                                                                          double,
                                                                          double,
                                                                          double,
                                                                          double,
                                                                          double,
                                                                          double,
                                                                          int8_t,
                                                                          uint8_t,
                                                                          int16_t,
                                                                          uint16_t,
                                                                          int8_t,
                                                                          uint8_t,
                                                                          int16_t,
                                                                          uint16_t,
                                                                          float,
                                                                          double)) {
  return callback(-1, -2, -3, -4, -5, -6, -7, -8, 0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, -128, 255, -32768, 65535,
                  -127, 254, -32767, 65534, 8.25f, 9.5);
}

#define FIXTURE_CALLBACK_I32_ARGS_32                                                                                   \
  int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, \
    int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t,        \
    int32_t, int32_t, int32_t, int32_t, int32_t, int32_t, int32_t
#define FIXTURE_CALLBACK_I32_VALUES_32 \
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32

FIXTURE_API int64_t fixture_callback_i32_32(int64_t (*callback)(FIXTURE_CALLBACK_I32_ARGS_32)) {
  return callback(FIXTURE_CALLBACK_I32_VALUES_32);
}

FIXTURE_API int64_t fixture_callback_i32_33(int64_t (*callback)(FIXTURE_CALLBACK_I32_ARGS_32, int32_t)) {
  return callback(FIXTURE_CALLBACK_I32_VALUES_32, 33);
}

#undef FIXTURE_CALLBACK_I32_ARGS_32
#undef FIXTURE_CALLBACK_I32_VALUES_32

FIXTURE_API int64_t fixture_callback_loop(int32_t (*callback)(int32_t), int32_t count) {
  int64_t result = 0;
  for (int32_t i = 0; i < count; i++) {
    result += callback(i);
  }
  return result;
}

FIXTURE_API int32_t fixture_callback_reenter(int32_t (*callback)(int32_t), int32_t depth) {
  return callback(depth);
}

#define FIXTURE_CONVERSION(name, result, argument)    \
  FIXTURE_API result fixture_##name(argument value) { \
    return (result)value;                             \
  }

FIXTURE_CONVERSION(promote_i8, int32_t, int8_t)
FIXTURE_CONVERSION(promote_u8, int32_t, uint8_t)
FIXTURE_CONVERSION(promote_i16, int32_t, int16_t)
FIXTURE_CONVERSION(promote_u16, int32_t, uint16_t)
FIXTURE_CONVERSION(promote_bool, int32_t, bool)
FIXTURE_CONVERSION(narrow_i8, int8_t, int32_t)
FIXTURE_CONVERSION(narrow_u8, uint8_t, int32_t)
FIXTURE_CONVERSION(narrow_i16, int16_t, int32_t)
FIXTURE_CONVERSION(narrow_u16, uint16_t, int32_t)
FIXTURE_CONVERSION(narrow_bool, bool, int32_t)

#undef FIXTURE_CONVERSION

/* A C bool byte other than 0/1 (as from code that stores another value in a
 * bool's byte): Python ctypes reads any non-zero c_bool result as True. */
FIXTURE_API uint8_t fixture_bool_byte(void) {
  return 2;
}

FIXTURE_API uint8_t fixture_bool_byte_from(uint8_t flag) {
  return flag ? 2 : 0;
}

FIXTURE_API uint8_t fixture_bool_byte_pointer(const void* pointer) {
  return pointer ? 2 : 0;
}

FIXTURE_API uint8_t fixture_bool_byte_sum(int32_t a, int32_t b) {
  return (uint8_t)(a + b);
}

FIXTURE_API uint8_t fixture_bool_byte_sum5(int32_t a, int32_t b, int32_t c, int32_t d, int32_t e) {
  return (uint8_t)(a + b + c + d + e);
}

FIXTURE_API uint8_t fixture_bool_byte_mixed(int8_t a, double b) {
  return (uint8_t)(a + (int32_t)b);
}

/* Memory access at an arbitrary address: on Windows an access violation, which
 * Python ctypes reports as OSError (the process dies on POSIX). */
FIXTURE_API int32_t fixture_fault_read(uintptr_t address) {
  return *(volatile int32_t*)address;
}

FIXTURE_API void fixture_fault_write(uintptr_t address, int32_t value) {
  *(volatile int32_t*)address = value;
}

FIXTURE_API double fixture_fault_read_double(uintptr_t address, double scale) {
  return *(volatile double*)address * scale;
}
FIXTURE_API double fixture_exact_mixed(int32_t a, double b, float c, int32_t d) {
  return a + 2 * b + 3 * c + d;
}

FIXTURE_API uint64_t fixture_exact_u64_four(uint64_t a, uint64_t b, uint64_t c, uint64_t d) {
  return a ^ b ^ c ^ d;
}

FIXTURE_API uint64_t fixture_u64_pair_callback(uint64_t (*callback)(uint64_t, uint64_t),
                                               uint64_t first,
                                               uint64_t second) {
  return callback(first, second);
}

FIXTURE_API int32_t fixture_exact_fallback(int16_t a, int32_t b, uint64_t c) {
  return a + b + (int32_t)c;
}

FIXTURE_API int64_t fixture_abi_i32_stack(int32_t a0,
                                          int32_t a1,
                                          int32_t a2,
                                          int32_t a3,
                                          int32_t a4,
                                          int32_t a5,
                                          int32_t a6,
                                          int32_t a7,
                                          int32_t a8,
                                          int32_t a9) {
  return (int64_t)a0 + 2 * (int64_t)a1 + 3 * (int64_t)a2 + 4 * (int64_t)a3 + 5 * (int64_t)a4 + 6 * (int64_t)a5 +
         7 * (int64_t)a6 + 8 * (int64_t)a7 + 9 * (int64_t)a8 + 10 * (int64_t)a9;
}

FIXTURE_API uint64_t fixture_abi_u64_stack(uint64_t a0,
                                           uint64_t a1,
                                           uint64_t a2,
                                           uint64_t a3,
                                           uint64_t a4,
                                           uint64_t a5,
                                           uint64_t a6,
                                           uint64_t a7,
                                           uint64_t a8,
                                           uint64_t a9) {
  return a0 ^ (a1 << 1) ^ (a2 << 2) ^ (a3 << 3) ^ (a4 << 4) ^ (a5 << 5) ^ (a6 << 6) ^ (a7 << 7) ^ (a8 << 8) ^ (a9 << 9);
}

FIXTURE_API int64_t fixture_abi_narrow_stack(int8_t a0,
                                             uint8_t a1,
                                             int16_t a2,
                                             uint16_t a3,
                                             int8_t a4,
                                             uint8_t a5,
                                             int16_t a6,
                                             uint16_t a7,
                                             int8_t a8,
                                             uint8_t a9,
                                             int16_t a10,
                                             uint16_t a11,
                                             int8_t a12,
                                             uint8_t a13,
                                             int16_t a14,
                                             uint16_t a15) {
  return (int64_t)a0 + 2 * (int64_t)a1 + 3 * (int64_t)a2 + 4 * (int64_t)a3 + 5 * (int64_t)a4 + 6 * (int64_t)a5 +
         7 * (int64_t)a6 + 8 * (int64_t)a7 + 9 * (int64_t)a8 + 10 * (int64_t)a9 + 11 * (int64_t)a10 +
         12 * (int64_t)a11 + 13 * (int64_t)a12 + 14 * (int64_t)a13 + 15 * (int64_t)a14 + 16 * (int64_t)a15;
}

FIXTURE_API double fixture_abi_narrow_mixed_stack(int32_t i0,
                                                  int32_t i1,
                                                  int32_t i2,
                                                  int32_t i3,
                                                  int32_t i4,
                                                  int32_t i5,
                                                  int32_t i6,
                                                  int32_t i7,
                                                  double d0,
                                                  double d1,
                                                  double d2,
                                                  double d3,
                                                  double d4,
                                                  double d5,
                                                  double d6,
                                                  double d7,
                                                  int8_t n0,
                                                  uint8_t n1,
                                                  int16_t n2,
                                                  uint16_t n3,
                                                  int8_t n4,
                                                  uint8_t n5,
                                                  int16_t n6,
                                                  uint16_t n7,
                                                  float f8,
                                                  double d8) {
  return i0 + 2 * i1 + 3 * i2 + 4 * i3 + 5 * i4 + 6 * i5 + 7 * i6 + 8 * i7 + 9 * d0 + 10 * d1 + 11 * d2 + 12 * d3 +
         13 * d4 + 14 * d5 + 15 * d6 + 16 * d7 + 17 * n0 + 18 * n1 + 19 * n2 + 20 * n3 + 21 * n4 + 22 * n5 + 23 * n6 +
         24 * n7 + 25 * f8 + 26 * d8;
}

FIXTURE_API double fixture_abi_mixed_stack(int32_t i0,
                                           float f0,
                                           double d0,
                                           int32_t i1,
                                           float f1,
                                           double d1,
                                           int32_t i2,
                                           float f2,
                                           double d2,
                                           int32_t i3,
                                           float f3,
                                           double d3,
                                           int32_t i4,
                                           float f4,
                                           double d4,
                                           int32_t i5,
                                           float f5,
                                           double d5,
                                           int32_t i6,
                                           float f6,
                                           double d6,
                                           int32_t i7,
                                           float f7,
                                           double d7,
                                           int32_t i8,
                                           float f8,
                                           double d8) {
  return (i0 + (double)f0 + d0) + 2 * (i1 + (double)f1 + d1) + 3 * (i2 + (double)f2 + d2) + 4 * (i3 + (double)f3 + d3) +
         5 * (i4 + (double)f4 + d4) + 6 * (i5 + (double)f5 + d5) + 7 * (i6 + (double)f6 + d6) +
         8 * (i7 + (double)f7 + d7) + 9 * (i8 + (double)f8 + d8);
}

#define FIXTURE_I32_ARGS32                                                                                    \
  int32_t a0, int32_t a1, int32_t a2, int32_t a3, int32_t a4, int32_t a5, int32_t a6, int32_t a7, int32_t a8, \
    int32_t a9, int32_t a10, int32_t a11, int32_t a12, int32_t a13, int32_t a14, int32_t a15, int32_t a16,    \
    int32_t a17, int32_t a18, int32_t a19, int32_t a20, int32_t a21, int32_t a22, int32_t a23, int32_t a24,   \
    int32_t a25, int32_t a26, int32_t a27, int32_t a28, int32_t a29, int32_t a30, int32_t a31
#define FIXTURE_I32_SUM32                                                                                        \
  (a0 + 2 * a1 + 3 * a2 + 4 * a3 + 5 * a4 + 6 * a5 + 7 * a6 + 8 * a7 + 9 * a8 + 10 * a9 + 11 * a10 + 12 * a11 +  \
   13 * a12 + 14 * a13 + 15 * a14 + 16 * a15 + 17 * a16 + 18 * a17 + 19 * a18 + 20 * a19 + 21 * a20 + 22 * a21 + \
   23 * a22 + 24 * a23 + 25 * a24 + 26 * a25 + 27 * a26 + 28 * a27 + 29 * a28 + 30 * a29 + 31 * a30 + 32 * a31)

FIXTURE_API int32_t fixture_abi_i32_32(FIXTURE_I32_ARGS32) {
  return FIXTURE_I32_SUM32;
}

FIXTURE_API int32_t fixture_abi_i32_33(FIXTURE_I32_ARGS32, int32_t a32) {
  return FIXTURE_I32_SUM32 + 33 * a32;
}

#undef FIXTURE_I32_ARGS32
#undef FIXTURE_I32_SUM32

struct FixtureBoolBits {
  bool first : 1;
  bool second : 1;
};

FIXTURE_API uint8_t fixture_bool_bits(int32_t first, int32_t second) {
  struct FixtureBoolBits value = {0};
  value.first = first;
  value.second = second;
  uint8_t bytes = 0;
  memcpy(&bytes, &value, sizeof(bytes));
  return bytes;
}

FIXTURE_API int16_t fixture_variant_callback(int16_t (*callback)(int16_t), int16_t value) {
  return callback(value);
}

FIXTURE_API int32_t fixture_scalar_callback(int32_t (*callback)(int32_t), int32_t value) {
  return callback(value);
}

FIXTURE_API int32_t fixture_owner_check(const void* pointer, int32_t (*check)(void)) {
  (void)pointer;
  return check();
}

FIXTURE_API double fixture_nan_payload(void) {
  const uint64_t bits = UINT64_C(0x7ff8000000001234);
  double value;
  memcpy(&value, &bits, sizeof(value));
  return value;
}

FIXTURE_API uint32_t fixture_variadic_wchar(int32_t unused, ...) {
  (void)unused;
  va_list arguments;
  va_start(arguments, unused);
  const wchar_t* text = va_arg(arguments, const wchar_t*);
  wchar_t first;
  memcpy(&first, text, sizeof(first));
  va_end(arguments);
  return (uint32_t)first;
}

/* Variadic callee that Python code commonly declares with fixed argtypes
   (argtypes = [c_int, c_double, ...]). On x86-64 the call still needs floats
   mirrored into integer registers on Win64, or the SSE register count in AL on SysV. */
FIXTURE_API double fixture_variadic_double_sum(int32_t count, ...) {
  va_list arguments;
  va_start(arguments, count);
  double total = 0.0;
  for (int32_t i = 0; i < count; i++) {
    total += va_arg(arguments, double);
  }
  va_end(arguments);
  return total;
}

struct FixturePointerValue {
  const void* value;
};

FIXTURE_API uintptr_t fixture_pointer_value(struct FixturePointerValue value) {
  return (uintptr_t)value.value;
}

struct FixturePointerArrayValue {
  const void* values[1];
};

FIXTURE_API uintptr_t fixture_pointer_array_value(struct FixturePointerArrayValue value) {
  return (uintptr_t)value.values[0];
}

FIXTURE_API int32_t fixture_sum_int4(const int32_t values[4]) {
  return values[0] + values[1] + values[2] + values[3];
}

FIXTURE_API void fixture_fill_int4(int32_t values[4], int32_t first) {
  for (int i = 0; i < 4; i++) {
    values[i] = first + i;
  }
}

/* Structures by value. Bit fields of different types follow the layout of
 * the compiler: GCC/Clang ("gcc-sysv") or MSVC ("ms"), as Python ctypes. */

struct FixtureBits {
  uint8_t a : 3;
  uint32_t b : 5;
  uint8_t tail;
};

FIXTURE_API uint32_t fixture_bits_sum(struct FixtureBits value) {
  return value.a * 10000u + value.b * 100u + value.tail;
}

FIXTURE_API struct FixtureBits fixture_bits_make(uint8_t a, uint32_t b, uint8_t tail) {
  struct FixtureBits value = {0};
  value.a = a & 7u;
  value.b = b & 31u;
  value.tail = tail;
  return value;
}

FIXTURE_API size_t fixture_bits_size(void) {
  return sizeof(struct FixtureBits);
}

/* A subclass in Python (class Derived(Base)) is a struct whose first member
 * is the base. */
struct FixtureBase {
  int32_t x;
  int8_t y;
};

struct FixtureDerived {
  struct FixtureBase base;
  int8_t z;
};

FIXTURE_API int32_t fixture_derived_sum(struct FixtureDerived value) {
  return value.base.x * 10000 + value.base.y * 100 + value.z;
}

FIXTURE_API struct FixtureDerived fixture_derived_make(int32_t x, int8_t y, int8_t z) {
  struct FixtureDerived value = {{x, y}, z};
  return value;
}

/* _align_ = 16 */
struct FIXTURE_TYPE_ALIGN16 FixtureAligned {
  uint8_t a;
  uint32_t b;
};

FIXTURE_API uint32_t fixture_aligned_sum(struct FixtureAligned value) {
  return value.a * 1000u + value.b;
}

FIXTURE_API uint32_t fixture_aligned_callback(uint32_t (*callback)(struct FixtureAligned), uint8_t a, uint32_t b) {
  struct FixtureAligned value = {a, b};
  return callback(value);
}

FIXTURE_API struct FixtureAligned fixture_aligned_make(uint8_t a, uint32_t b) {
  struct FixtureAligned value = {a, b};
  return value;
}

/* Array of structures inside a structure passed by value. */
struct FixturePoint {
  int32_t x;
  int32_t y;
};

FIXTURE_API struct FixturePoint fixture_point_make(int32_t x, int32_t y) {
  struct FixturePoint value = {x, y};
  return value;
}

FIXTURE_API int32_t fixture_point_sum(struct FixturePoint value) {
  return value.x + value.y;
}

/* A 1 MiB structure by value: exercise the calling thread's stack requirements. */
struct FixtureMegabyte {
  uint8_t data[1 << 20];
};

FIXTURE_API uint32_t fixture_megabyte_ends(struct FixtureMegabyte value) {
  return value.data[0] + 256u * value.data[sizeof(value.data) - 1];
}

/* The structure is a copy: the callback can release the caller's memory. */
FIXTURE_API int32_t fixture_point_reenter(struct FixturePoint value, void (*callback)(void)) {
  if (callback) {
    callback();
  }
  return value.x + value.y;
}

FIXTURE_API int32_t fixture_point_callback(int32_t (*callback)(struct FixturePoint), int32_t x, int32_t y) {
  struct FixturePoint value = {x, y};
  return callback(value);
}

FIXTURE_API int64_t
fixture_mixed_callback_loop(int32_t (*callback)(struct FixturePoint, const int32_t*, int32_t, int16_t), int32_t count) {
  const struct FixturePoint point = {3, 4};
  const int32_t value = 5;
  int64_t sum = 0;
  for (int32_t i = 0; i < count; ++i) {
    sum += callback(point, i % 2 ? NULL : &value, 7, i % 2 ? 0 : -1);
  }
  return sum;
}

FIXTURE_API int32_t fixture_point_sum_extra(struct FixturePoint value, int32_t count, ...) {
  int32_t result = value.x + value.y;
  va_list arguments;
  va_start(arguments, count);
  for (int32_t i = 0; i < count; i++) {
    result += va_arg(arguments, int32_t);
  }
  va_end(arguments);
  return result;
}

FIXTURE_API struct FixturePoint fixture_point_make_tail(int32_t x, int32_t y, const char* tail) {
  (void)tail;
  return fixture_point_make(x, y);
}

#define FIXTURE_BYTES(count)                                                                                          \
  struct FixtureBytes##count {                                                                                        \
    uint8_t values[count];                                                                                            \
  };                                                                                                                  \
  FIXTURE_API struct FixtureBytes##count fixture_bytes_##count##_echo(struct FixtureBytes##count value) {             \
    return value;                                                                                                     \
  }                                                                                                                   \
  FIXTURE_API int64_t fixture_bytes_##count##_stack(int64_t a, int64_t b, int64_t c, int64_t d, int64_t e, int64_t f, \
                                                    int64_t g, struct FixtureBytes##count value, int8_t tail,         \
                                                    uint16_t last) {                                                  \
    int64_t result = a + 2 * b + 3 * c + 4 * d + 5 * e + 6 * f + 7 * g + 17 * tail + 19 * last;                       \
    for (int i = 0; i < count; i++)                                                                                   \
      result += (i + 1) * value.values[i];                                                                            \
    return result;                                                                                                    \
  }                                                                                                                   \
  FIXTURE_API int64_t fixture_bytes_##count##_stack_full(                                                             \
    int64_t a, int64_t b, int64_t c, int64_t d, int64_t e, int64_t f, int64_t g, int64_t h,                           \
    struct FixtureBytes##count value, int8_t tail, uint16_t last) {                                                   \
    return fixture_bytes_##count##_stack(a, b, c, d, e, f, g, value, tail, last) + 8 * h;                             \
  }                                                                                                                   \
  FIXTURE_API int64_t fixture_bytes_##count##_stack_leading(                                                          \
    int64_t a, int64_t b, int64_t c, int64_t d, int64_t e, int64_t f, int64_t g, int64_t h, int8_t leading,           \
    struct FixtureBytes##count value, int8_t tail, uint16_t last) {                                                   \
    return fixture_bytes_##count##_stack_full(a, b, c, d, e, f, g, h, value, tail, last) + 23 * leading;              \
  }                                                                                                                   \
  FIXTURE_API int64_t fixture_bytes_##count##_callback(int64_t (*callback)(struct FixtureBytes##count)) {             \
    struct FixtureBytes##count value;                                                                                 \
    for (int i = 0; i < count; i++)                                                                                   \
      value.values[i] = (uint8_t)(i + 1);                                                                             \
    return callback(value);                                                                                           \
  }                                                                                                                   \
  FIXTURE_API int64_t fixture_bytes_##count##_callback_stack(int64_t (*callback)(                                     \
    int64_t, int64_t, int64_t, int64_t, int64_t, int64_t, int64_t, struct FixtureBytes##count, int8_t, uint16_t)) {   \
    struct FixtureBytes##count value;                                                                                 \
    for (int i = 0; i < count; i++)                                                                                   \
      value.values[i] = (uint8_t)(i + 1);                                                                             \
    return callback(1, 2, 3, 4, 5, 6, 7, value, -128, 65535);                                                         \
  }                                                                                                                   \
  FIXTURE_API int64_t fixture_bytes_##count##_callback_stack_leading(                                                 \
    int64_t (*callback)(int64_t, int64_t, int64_t, int64_t, int64_t, int64_t, int64_t, int64_t, int8_t,               \
                        struct FixtureBytes##count, int8_t, uint16_t)) {                                              \
    struct FixtureBytes##count value;                                                                                 \
    for (int i = 0; i < count; i++)                                                                                   \
      value.values[i] = (uint8_t)(i + 1);                                                                             \
    return callback(1, 2, 3, 4, 5, 6, 7, 8, -127, value, -128, 65535);                                                \
  }

FIXTURE_BYTES(1)
FIXTURE_BYTES(2)
FIXTURE_BYTES(3)
FIXTURE_BYTES(4)
FIXTURE_BYTES(5)
FIXTURE_BYTES(6)
FIXTURE_BYTES(7)
FIXTURE_BYTES(8)
FIXTURE_BYTES(9)
FIXTURE_BYTES(10)
FIXTURE_BYTES(11)
FIXTURE_BYTES(12)
FIXTURE_BYTES(13)
FIXTURE_BYTES(14)
FIXTURE_BYTES(15)
FIXTURE_BYTES(16)
FIXTURE_BYTES(17)
FIXTURE_BYTES(19)
FIXTURE_BYTES(24)
FIXTURE_BYTES(31)
FIXTURE_BYTES(32)
FIXTURE_BYTES(33)
FIXTURE_BYTES(65)
FIXTURE_BYTES(257)
FIXTURE_BYTES(4097)

#undef FIXTURE_BYTES

/* Inspect stack tags without dereferencing a potentially misplaced indirect pointer. */
FIXTURE_API uint32_t fixture_indirect_stack_tags(int64_t a,
                                                 int64_t b,
                                                 int64_t c,
                                                 int64_t d,
                                                 int64_t e,
                                                 int64_t f,
                                                 int64_t g,
                                                 int64_t h,
                                                 int8_t leading,
                                                 struct FixtureBytes17 value,
                                                 int8_t tail,
                                                 uint16_t last) {
  (void)a;
  (void)b;
  (void)c;
  (void)d;
  (void)e;
  (void)f;
  (void)g;
  (void)h;
  (void)value;
  return (uint8_t)leading | ((uint32_t)(uint8_t)tail << 8) | ((uint32_t)last << 16);
}

FIXTURE_API struct FixtureBytes33 fixture_large_mutate(struct FixtureBytes33 value, uint8_t mask) {
  volatile uint8_t* bytes = value.values;
  for (int i = 0; i < 33; i++) {
    bytes[i] ^= mask;
  }
  return value;
}

FIXTURE_API struct FixtureBytes33 fixture_large_alias(struct FixtureBytes33 first,
                                                      struct FixtureBytes33 second,
                                                      uint8_t mask) {
  volatile uint8_t* bytes = first.values;
  for (int i = 0; i < 33; i++) {
    bytes[i] ^= mask;
  }
  return second;
}

FIXTURE_API int32_t fixture_callback_large_alias(int32_t (*callback)(struct FixtureBytes33,
                                                                     struct FixtureBytes33,
                                                                     const uint8_t*),
                                                 uint8_t seed) {
  struct FixtureBytes33 value;
  for (int i = 0; i < 33; i++) {
    value.values[i] = (uint8_t)(seed + i);
  }
  const int32_t result = callback(value, value, value.values);
  for (int i = 0; i < 33; i++) {
    if (value.values[i] != (uint8_t)(seed + i)) {
      return -1;
    }
  }
  return result;
}

FIXTURE_API struct FixtureBytes33 fixture_large_variadic(struct FixtureBytes33 value, int32_t count, ...) {
  va_list arguments;
  va_start(arguments, count);
  for (int i = 0; i < count; i++) {
    value.values[32] ^= (uint8_t)va_arg(arguments, int32_t);
  }
  va_end(arguments);
  return value;
}

FIXTURE_API struct FixtureBytes33 fixture_large_reenter(struct FixtureBytes33 value, void (*callback)(void)) {
  if (callback) {
    callback();
  }
  return value;
}

#define FIXTURE_LARGE_PARAMETERS                                                                              \
  int64_t a0, int64_t a1, int64_t a2, int64_t a3, int64_t a4, int64_t a5, int64_t a6, int64_t a7, int64_t a8, \
    int64_t a9, int64_t a10, int64_t a11, int64_t a12, int64_t a13, int64_t a14, int64_t a15, int64_t a16,    \
    int64_t a17, int64_t a18, int64_t a19, int64_t a20, int64_t a21, int64_t a22, int64_t a23, int64_t a24,   \
    int64_t a25, int64_t a26, int64_t a27, int64_t a28, int64_t a29, int64_t a30
#define FIXTURE_LARGE_ARGUMENTS                                                                                      \
  a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15, a16, a17, a18, a19, a20, a21, a22, a23, a24, \
    a25, a26, a27, a28, a29, a30

FIXTURE_API struct FixtureBytes33 fixture_large_args31(FIXTURE_LARGE_PARAMETERS) {
  const int64_t values[] = {FIXTURE_LARGE_ARGUMENTS};
  struct FixtureBytes33 result;
  for (int i = 0; i < 33; i++) {
    result.values[i] = (uint8_t)(values[i % 31] * (i + 1));
  }
  return result;
}

FIXTURE_API struct FixtureBytes33 fixture_large_args32(FIXTURE_LARGE_PARAMETERS, int64_t last) {
  struct FixtureBytes33 result = fixture_large_args31(FIXTURE_LARGE_ARGUMENTS);
  result.values[32] ^= (uint8_t)last;
  return result;
}

#undef FIXTURE_LARGE_PARAMETERS
#undef FIXTURE_LARGE_ARGUMENTS

#define FIXTURE_HFA(name, type, count)                                                                                \
  struct FixtureHFA_##name {                                                                                          \
    type values[count];                                                                                               \
  };                                                                                                                  \
  FIXTURE_API struct FixtureHFA_##name fixture_hfa_##name##_echo(struct FixtureHFA_##name value) {                    \
    return value;                                                                                                     \
  }                                                                                                                   \
  FIXTURE_API struct FixtureHFA_##name fixture_hfa_##name##_make(type first) {                                        \
    struct FixtureHFA_##name value;                                                                                   \
    for (int i = 0; i < count; i++)                                                                                   \
      value.values[i] = first + (type)i / 4;                                                                          \
    return value;                                                                                                     \
  }                                                                                                                   \
  FIXTURE_API double fixture_hfa_##name##_sum(struct FixtureHFA_##name value) {                                       \
    double result = 0;                                                                                                \
    for (int i = 0; i < count; i++)                                                                                   \
      result += (i + 1) * value.values[i];                                                                            \
    return result;                                                                                                    \
  }                                                                                                                   \
  FIXTURE_API double fixture_hfa_##name##_stack(double a, double b, double c, double d, double e, double f, double g, \
                                                struct FixtureHFA_##name value, float tail, int32_t last) {           \
    return a + 2 * b + 3 * c + 4 * d + 5 * e + 6 * f + 7 * g + fixture_hfa_##name##_sum(value) + 17 * tail +          \
           19 * last;                                                                                                 \
  }                                                                                                                   \
  FIXTURE_API double fixture_hfa_##name##_stack_full(double a, double b, double c, double d, double e, double f,      \
                                                     double g, double h, float leading,                               \
                                                     struct FixtureHFA_##name value, float tail, int32_t last) {      \
    return fixture_hfa_##name##_stack(a, b, c, d, e, f, g, value, tail, last) + 8 * h + 23 * leading;                 \
  }                                                                                                                   \
  FIXTURE_API double fixture_hfa_##name##_callback(double (*callback)(struct FixtureHFA_##name)) {                    \
    return callback(fixture_hfa_##name##_make(1.5));                                                                  \
  }                                                                                                                   \
  FIXTURE_API double fixture_hfa_##name##_callback_stack(double (*callback)(                                          \
    double, double, double, double, double, double, double, struct FixtureHFA_##name, float, int32_t)) {              \
    return callback(1, 2, 3, 4, 5, 6, 7, fixture_hfa_##name##_make(1.5), 8.25f, -9);                                  \
  }                                                                                                                   \
  FIXTURE_API double fixture_hfa_##name##_callback_stack_full(                                                        \
    double (*callback)(double, double, double, double, double, double, double, double, float,                         \
                       struct FixtureHFA_##name, float, int32_t)) {                                                   \
    return callback(1, 2, 3, 4, 5, 6, 7, 8, 0.25f, fixture_hfa_##name##_make(1.5), 8.25f, -9);                        \
  }

FIXTURE_HFA(f32_1, float, 1)
FIXTURE_HFA(f32_2, float, 2)
FIXTURE_HFA(f32_3, float, 3)
FIXTURE_HFA(f32_4, float, 4)
FIXTURE_HFA(f64_1, double, 1)
FIXTURE_HFA(f64_2, double, 2)
FIXTURE_HFA(f64_3, double, 3)
FIXTURE_HFA(f64_4, double, 4)
FIXTURE_HFA(f32_5, float, 5)
FIXTURE_HFA(f64_5, double, 5)

#undef FIXTURE_HFA

FIXTURE_API struct FixtureHFA_f64_4 fixture_variadic_hfa(struct FixtureHFA_f64_4 value, int32_t count, ...) {
  va_list arguments;
  va_start(arguments, count);
  double delta = 0;
  for (int32_t i = 0; i < count; i++) {
    delta += va_arg(arguments, double);
  }
  va_end(arguments);
  for (int i = 0; i < 4; i++) {
    value.values[i] += (i + 1) * delta;
  }
  return value;
}

/* Structures read with va_arg: passed by value beyond argtypes, as CPython does. */
FIXTURE_API int32_t fixture_variadic_point_sum(int32_t count, ...) {
  va_list arguments;
  va_start(arguments, count);
  int32_t total = 0;
  for (int32_t i = 0; i < count; i++) {
    const struct FixturePoint point = va_arg(arguments, struct FixturePoint);
    total += (i + 1) * (10 * point.x + point.y);
  }
  va_end(arguments);
  return total;
}

/* A structure larger than 16 bytes (passed by reference by the Win64 and AArch64
   variadic conventions, on the stack by SysV) between scalar variadic arguments. */
FIXTURE_API double fixture_variadic_large_sum(int32_t count, ...) {
  va_list arguments;
  va_start(arguments, count);
  double total = 0;
  for (int32_t i = 0; i < count; i++) {
    const int32_t weight = va_arg(arguments, int32_t);
    const struct FixtureHFA_f64_5 value = va_arg(arguments, struct FixtureHFA_f64_5);
    total += weight * fixture_hfa_f64_5_sum(value);
  }
  va_end(arguments);
  return total;
}

/* A FixturePoint (tag 0) or a FixtureHFA_f32_2 (tag 1) at the same variadic position:
   two layouts of the same size in different register classes on SysV and AArch64. */
FIXTURE_API double fixture_variadic_tagged(int32_t tag, ...) {
  va_list arguments;
  va_start(arguments, tag);
  double result;
  if (tag == 0) {
    const struct FixturePoint point = va_arg(arguments, struct FixturePoint);
    result = 10.0 * point.x + point.y;
  } else {
    const struct FixtureHFA_f32_2 pair = va_arg(arguments, struct FixtureHFA_f32_2);
    result = fixture_hfa_f32_2_sum(pair);
  }
  va_end(arguments);
  return result;
}

/* Not variadic: a double and a floating-point pair that a caller passes beyond a
   one-item argtypes still arrive as fixed arguments (FP registers on AArch64). */
FIXTURE_API double fixture_fixed_after_prefix(int32_t scale,
                                              double offset,
                                              struct FixtureHFA_f32_2 pair,
                                              int32_t last) {
  return scale * offset + fixture_hfa_f32_2_sum(pair) + 100 * last;
}

/* A pointer and an integer before the variadic arguments, like sprintf: an int32
   (tag 0), a double (tag 1) or a FixturePoint (tag 2), plus 1000 for a non-NULL base. */
FIXTURE_API double fixture_pointer_variadic(const void* base, int32_t tag, ...) {
  va_list arguments;
  va_start(arguments, tag);
  double result = base != NULL ? 1000.0 : 0.0;
  if (tag == 0) {
    result += va_arg(arguments, int32_t);
  } else if (tag == 1) {
    result += va_arg(arguments, double);
  } else {
    const struct FixturePoint point = va_arg(arguments, struct FixturePoint);
    result += 10.0 * point.x + point.y;
  }
  va_end(arguments);
  return result;
}

struct FixtureMixedAggregate {
  float first;
  int32_t second;
  double third;
};

FIXTURE_API struct FixtureMixedAggregate fixture_mixed_aggregate_echo(struct FixtureMixedAggregate value) {
  return value;
}

struct FixtureHFAPair {
  double first;
  double second;
};

struct FixtureNumericRecord {
  float weight;
  struct FixtureHFAPair position;
};

FIXTURE_API struct FixtureNumericRecord fixture_numeric_record_echo(struct FixtureNumericRecord value) {
  return value;
}

static FIXTURE_THREAD_LOCAL void (*fixture_numeric_record_hook)(void);

FIXTURE_API void fixture_set_numeric_record_hook(void (*hook)(void)) {
  fixture_numeric_record_hook = hook;
}

FIXTURE_API struct FixtureNumericRecord fixture_numeric_record_reenter(struct FixtureNumericRecord value) {
  void (*hook)(void) = fixture_numeric_record_hook;
  fixture_numeric_record_hook = NULL;
  if (hook != NULL) {
    hook();
  }
  return value;
}

FIXTURE_API double fixture_record_blend(double bias,
                                        struct FixtureNumericRecord left,
                                        double scale,
                                        struct FixtureHFAPair right) {
  return bias + left.weight + 2 * left.position.first + 3 * left.position.second +
         scale * (right.first + 2 * right.second);
}

struct FixtureFloat3 {
  float x;
  float y;
  float z;
};

FIXTURE_API float fixture_float3_dot(struct FixtureFloat3 a, struct FixtureFloat3 b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

FIXTURE_API uint8_t fixture_float3_nonzero_byte(struct FixtureFloat3 a) {
  return (a.x != 0.0f || a.y != 0.0f || a.z != 0.0f) ? 2u : 0u;
}

FIXTURE_API uint8_t fixture_float3_equal_byte(struct FixtureFloat3 a, struct FixtureFloat3 b) {
  return (a.x == b.x && a.y == b.y && a.z == b.z) ? 3u : 0u;
}

FIXTURE_API struct FixtureNumericRecord fixture_prebaked_sret_mutate(struct FixtureNumericRecord rec,
                                                                     struct FixtureFloat3 vec,
                                                                     float radius,
                                                                     int8_t narrow_s,
                                                                     uint16_t narrow_u) {
  const float orig_weight = rec.weight;
  const double orig_first = rec.position.first;
  const double orig_second = rec.position.second;
  // Mutate the callee's by-value copy in place to verify indirect scratch isolation.
  rec.weight = -999.0f;
  rec.position.first = -999.0;
  rec.position.second = -999.0;
  void (*hook)(void) = fixture_numeric_record_hook;
  fixture_numeric_record_hook = NULL;
  if (hook != NULL) {
    hook();
  }
  struct FixtureNumericRecord out;
  out.weight = orig_weight + vec.x + 2.0f * vec.y + 3.0f * vec.z + radius;
  out.position.first = orig_first + (double)narrow_s;
  out.position.second = orig_second + (double)narrow_u;
  return out;
}

FIXTURE_API struct FixtureFloat3 fixture_prebaked_hfa_spill(int32_t g0,
                                                            int32_t g1,
                                                            int32_t g2,
                                                            int32_t g3,
                                                            int32_t g4,
                                                            int32_t g5,
                                                            int8_t g6,
                                                            uint16_t g7,
                                                            struct FixtureNumericRecord rec_spill,
                                                            struct FixtureFloat3 hfa0,
                                                            struct FixtureFloat3 hfa1,
                                                            struct FixtureFloat3 hfa_spill,
                                                            float tail_f) {
  const float gp_sum = (float)(g0 + g1 + g2 + g3 + g4 + g5 + (int32_t)g6 + (int32_t)g7);
  rec_spill.weight = -777.0f;
  struct FixtureFloat3 out;
  out.x = gp_sum + hfa0.x + hfa1.x + hfa_spill.x;
  out.y = rec_spill.position.first + hfa0.y + hfa1.y + hfa_spill.y;
  out.z = rec_spill.position.second + hfa0.z + hfa1.z + hfa_spill.z + tail_f;
  return out;
}

struct FixtureNestedHFA {
  struct FixtureHFAPair pairs[2];
};

FIXTURE_API struct FixtureNestedHFA fixture_nested_hfa_echo(struct FixtureNestedHFA value) {
  return value;
}

FIXTURE_API double fixture_nested_hfa_sum(struct FixtureNestedHFA value) {
  return value.pairs[0].first + 2 * value.pairs[0].second + 3 * value.pairs[1].first + 4 * value.pairs[1].second;
}

FIXTURE_API double fixture_nested_hfa_callback(double (*callback)(struct FixtureNestedHFA)) {
  struct FixtureNestedHFA value = {{{1.25, 2.5}, {3.75, 5}}};
  return callback(value);
}

FIXTURE_API double fixture_abi_aggregate_stack(int64_t a,
                                               int64_t b,
                                               int64_t c,
                                               int64_t d,
                                               int64_t e,
                                               int64_t f,
                                               int64_t g,
                                               double h,
                                               double i,
                                               double j,
                                               double k,
                                               double l,
                                               double m,
                                               double n,
                                               struct FixtureBytes15 bytes,
                                               int8_t narrow,
                                               struct FixtureHFA_f32_4 hfa,
                                               uint16_t tail,
                                               float last) {
  double result = (double)(a + 2 * b + 3 * c + 4 * d + 5 * e + 6 * f + 7 * g) + 8 * h + 9 * i + 10 * j + 11 * k +
                  12 * l + 13 * m + 14 * n + 17 * narrow + 19 * tail + 23 * last;
  for (int index = 0; index < 15; index++) {
    result += (index + 1) * bytes.values[index];
  }
  for (int index = 0; index < 4; index++) {
    result += (index + 1) * hfa.values[index];
  }
  return result;
}

FIXTURE_API struct FixtureBytes33 fixture_large_aggregate_stack(int64_t a,
                                                                int64_t b,
                                                                int64_t c,
                                                                int64_t d,
                                                                int64_t e,
                                                                int64_t f,
                                                                int64_t g,
                                                                int64_t h,
                                                                double i,
                                                                double j,
                                                                double k,
                                                                double l,
                                                                double m,
                                                                double n,
                                                                double o,
                                                                double p,
                                                                int8_t leading,
                                                                struct FixtureBytes33 first,
                                                                struct FixtureBytes33 second,
                                                                uint16_t tail,
                                                                struct FixtureHFA_f32_4 hfa,
                                                                float last) {
  double total = (double)(a + 2 * b + 3 * c + 4 * d + 5 * e + 6 * f + 7 * g + 8 * h) + 9 * i + 10 * j + 11 * k +
                 12 * l + 13 * m + 14 * n + 15 * o + 16 * p + 17 * leading + 19 * tail + 23 * last;
  for (int index = 0; index < 4; index++) {
    total += (index + 1) * hfa.values[index];
  }
  struct FixtureBytes33 result;
  for (int index = 0; index < 33; index++) {
    result.values[index] = (uint8_t)(first.values[index] + 3 * second.values[index] + (int64_t)total + index);
  }
  return result;
}

struct FixturePolyline {
  int32_t count;
  struct FixturePoint points[2];
};

FIXTURE_API int32_t fixture_polyline_last_y(struct FixturePolyline value) {
  return value.points[value.count - 1].y;
}

FIXTURE_API struct FixturePolyline fixture_polyline_make(int32_t seed) {
  struct FixturePolyline value = {2, {{seed, seed + 1}, {seed + 2, seed + 3}}};
  return value;
}

struct FixtureReturnBlock {
  int32_t values[96];
};

FIXTURE_API struct FixtureReturnBlock fixture_return_block_make(int32_t seed) {
  struct FixtureReturnBlock value;
  for (int i = 0; i < 96; i++) {
    value.values[i] = seed + i;
  }
  return value;
}

struct FixtureLargeNested {
  uint16_t tag;
  struct FixturePolyline lines[2];
  struct FixtureReturnBlock block;
  uint8_t tail;
};

FIXTURE_API struct FixtureLargeNested fixture_large_nested_echo(struct FixtureLargeNested value) {
  return value;
}

union FixtureReturnArray {
  int64_t scalar;
  int32_t values[2];
};

FIXTURE_API union FixtureReturnArray fixture_return_union_make(int32_t first, int32_t second) {
  union FixtureReturnArray value;
  value.values[0] = first;
  value.values[1] = second;
  return value;
}

/* Output parameter (paramflags). */
FIXTURE_API int32_t fixture_divmod(int32_t a, int32_t b, int32_t* remainder) {
  *remainder = a % b;
  return a / b;
}

FIXTURE_API int32_t fixture_divmod_pair(int32_t a, int32_t b, int32_t* quotient, int32_t* remainder) {
  *quotient = a / b;
  *remainder = a % b;
  return 0;
}

/* Reentrancy: the callback runs while the arguments are still in use. */

FIXTURE_API int32_t fixture_first_char_after(const char* text, void (*callback)(void)) {
  if (callback != NULL) {
    callback();
  }
  return (unsigned char)text[0];
}

/* Variadic, so that extra arguments after a declared prefix follow the variadic
   ABI on every platform (Apple ARM64 passes them on the stack). */
FIXTURE_API int32_t fixture_first_char_variadic(const char* text, ...) {
  return (unsigned char)text[0];
}

FIXTURE_API int32_t fixture_variadic_sum(void (*callback)(void), int32_t count, ...) {
  if (callback != NULL) {
    callback();
  }
  va_list args;
  va_start(args, count);
  int32_t sum = 0;
  for (int32_t i = 0; i < count; i++) {
    sum += va_arg(args, int32_t);
  }
  va_end(args);
  return sum;
}

FIXTURE_API double fixture_inferred_mixed(int32_t first, double second, int32_t third) {
  return first + 10 * second + 100 * third;
}

FIXTURE_API double fixture_inferred_fp_stack(double a,
                                             double b,
                                             double c,
                                             double d,
                                             double e,
                                             double f,
                                             double g,
                                             double h,
                                             double i,
                                             double j) {
  return a + 2 * b + 3 * c + 4 * d + 5 * e + 6 * f + 7 * g + 8 * h + 9 * i + 10 * j;
}

FIXTURE_API double fixture_variadic_one(int32_t first, ...) {
  va_list arguments;
  va_start(arguments, first);
  double second = va_arg(arguments, double);
  int32_t third = va_arg(arguments, int32_t);
  va_end(arguments);
  return fixture_inferred_mixed(first, second, third);
}

FIXTURE_API double fixture_variadic_two(int32_t first, double second, ...) {
  va_list arguments;
  va_start(arguments, second);
  int32_t third = va_arg(arguments, int32_t);
  va_end(arguments);
  return fixture_inferred_mixed(first, second, third);
}

FIXTURE_API uint64_t fixture_variadic_types(int32_t seed, ...) {
  va_list arguments;
  va_start(arguments, seed);
  int narrow = va_arg(arguments, int);
  int character = va_arg(arguments, int);
  int wide_character = va_arg(arguments, int);
  int boolean = va_arg(arguments, int);
  double floating = va_arg(arguments, double);
  uint64_t wide = va_arg(arguments, uint64_t);
  const char* text = va_arg(arguments, const char*);
  const wchar_t* wide_text = va_arg(arguments, const wchar_t*);
  const void* pointer = va_arg(arguments, const void*);
  va_end(arguments);
  uint64_t total = (uint64_t)(seed + 3 * narrow + 5 * character + 7 * wide_character + 11 * boolean + 16 * floating);
  total += 17 * strlen(text) + 19 * wcslen(wide_text) + (pointer != NULL ? 23 : 0);
  return wide ^ total;
}

FIXTURE_API double fixture_variadic_stack(int32_t a,
                                          int32_t b,
                                          int32_t c,
                                          int32_t d,
                                          int32_t e,
                                          int32_t f,
                                          int32_t g,
                                          int32_t h,
                                          int8_t tag,
                                          double named,
                                          ...) {
  va_list arguments;
  va_start(arguments, named);
  int tail = va_arg(arguments, int);
  double floating = va_arg(arguments, double);
  int64_t wide = va_arg(arguments, int64_t);
  va_end(arguments);
  return a + 2 * b + 3 * c + 4 * d + 5 * e + 6 * f + 7 * g + 8 * h + 11 * tag + 13 * named + 17 * tail + 19 * floating +
         23 * wide;
}

FIXTURE_API double fixture_variadic_stack_reference(void) {
  return fixture_variadic_stack(1, 2, 3, 4, 5, 6, 7, 8, -31, 1.5, -127, 2.25, INT64_C(-5000000000));
}

/* Packed structure (_pack_ = 1) by value: misaligned uint32 and double. */

#pragma pack(push, 1)
struct FixturePacked {
  uint8_t a;
  uint32_t b;
  double c;
  uint16_t d;
};
struct FixturePackedPair {
  uint8_t tag;
  uint32_t value;
};
struct FixturePackedFloats {
  float x, y;
};
union FixturePackedLanes {
  struct FixturePackedFloats pair;
  float lanes[2];
};
#pragma pack(pop)

FIXTURE_API int32_t fixture_packed_float_tag(struct FixturePackedFloats pair, int32_t tag) {
  (void)pair;
  return tag;
}
FIXTURE_API struct FixturePackedFloats fixture_packed_float_make(float x, float y) {
  struct FixturePackedFloats pair = {x, y};
  return pair;
}
FIXTURE_API int32_t fixture_packed_float_callback(int32_t (*cb)(struct FixturePackedFloats, int32_t, int32_t)) {
  struct FixturePackedFloats pair = {1, 2};
  return cb(pair, 37, 59);
}
struct FixturePackedBlock {
  union FixturePackedLanes rows[2];
};
FIXTURE_API double fixture_packed_float_block(struct FixturePackedBlock block, int32_t tag) {
  return tag + block.rows[0].lanes[0] + 2 * block.rows[0].lanes[1] + 3 * block.rows[1].lanes[0] +
         4 * block.rows[1].lanes[1];
}

#ifndef _MSC_VER
struct __attribute__((aligned(8))) FixtureAlignedFloats {
  float x, y;
};
#pragma pack(push, 1)
struct FixturePackedThreeFloats {
  float head;
  struct FixtureAlignedFloats pair;
};
#pragma pack(pop)
FIXTURE_API int32_t fixture_packed_three_float_tag(struct FixturePackedThreeFloats v, int32_t tag) {
  (void)v;
  return tag;
}
#endif

struct FixturePackedRows {
  struct FixturePackedPair rows[2];
};
union FixturePackedOverlay {
  struct FixturePackedPair rows[2];
  uint8_t bytes[sizeof(struct FixturePackedRows)];
};

static uint32_t packed_rows_sum(const struct FixturePackedPair rows[2]) {
  return rows[0].value + rows[1].value + 2u * rows[0].tag + 3u * rows[1].tag;
}
FIXTURE_API uint32_t fixture_packed_rows(struct FixturePackedRows value) {
  return packed_rows_sum(value.rows);
}
FIXTURE_API uint32_t fixture_packed_overlay(union FixturePackedOverlay value) {
  return packed_rows_sum(value.rows);
}
FIXTURE_API uint32_t fixture_packed_rows_reference(const uint8_t* bytes, bool overlay) {
  if (overlay) {
    union FixturePackedOverlay value;
    memcpy(&value, bytes, sizeof(value));
    uint32_t (*volatile call)(union FixturePackedOverlay) = fixture_packed_overlay;
    return call(value);
  }
  struct FixturePackedRows value;
  memcpy(&value, bytes, sizeof(value));
  uint32_t (*volatile call)(struct FixturePackedRows) = fixture_packed_rows;
  return call(value);
}

struct FixtureFloatCell {
  float value;
};
struct FixtureFloatMatrix {
  struct FixtureFloatCell rows[2][2];
};
struct FixtureIntCell {
  int32_t value;
};
struct FixtureIntMatrix {
  struct FixtureIntCell rows[2][2];
};
struct FixturePackedMatrix {
  struct FixturePackedPair rows[2][2];
};

FIXTURE_API double fixture_float_matrix_read(struct FixtureFloatMatrix m) {
  return m.rows[0][0].value + 2 * m.rows[0][1].value + 3 * m.rows[1][0].value + 4 * m.rows[1][1].value;
}
FIXTURE_API struct FixtureFloatMatrix fixture_float_matrix_make(void) {
  struct FixtureFloatMatrix m = {{{{1.25f}, {-2.5f}}, {{4.0f}, {8.5f}}}};
  return m;
}
FIXTURE_API double fixture_int_matrix_read(struct FixtureIntMatrix m) {
  return m.rows[0][0].value + 2.0 * m.rows[0][1].value + 3.0 * m.rows[1][0].value + 4.0 * m.rows[1][1].value;
}
FIXTURE_API struct FixtureIntMatrix fixture_int_matrix_make(void) {
  struct FixtureIntMatrix m = {{{{13}, {-29}}, {{411}, {-876}}}};
  return m;
}
FIXTURE_API double fixture_packed_matrix_read(struct FixturePackedMatrix m) {
  double sum = 0;
  for (size_t r = 0; r < 2; ++r) {
    for (size_t c = 0; c < 2; ++c) {
      sum += (1 + 2 * r + c) * (m.rows[r][c].value + 257.0 * m.rows[r][c].tag);
    }
  }
  return sum;
}
FIXTURE_API struct FixturePackedMatrix fixture_packed_matrix_make(void) {
  struct FixturePackedMatrix m = {{{{3, 0x123456}, {17, 0x456789}}, {{9, 0xabcdef}, {41, 0xfedcba}}}};
  return m;
}

struct FixtureShortCell {
  uint8_t tag;
  uint16_t value;
};
#pragma pack(push, 1)
struct FixturePackedShortCell {
  uint8_t tag;
  uint16_t value;
};
#pragma pack(pop)

/* Both matrices fit in two SysV eightbytes. Only the packed one has
   unaligned fields, so equal bytes are not enough to prove the ABI. */
#define SHORT_MATRIX(name, cell, matrix)                                            \
  struct matrix {                                                                   \
    struct cell rows[2][2];                                                         \
  };                                                                                \
  FIXTURE_API double fixture_##name##_matrix_read(struct matrix m) {                \
    double sum = 0;                                                                 \
    for (size_t r = 0; r < 2; ++r)                                                  \
      for (size_t c = 0; c < 2; ++c)                                                \
        sum += (1 + 2 * r + c) * (m.rows[r][c].value + 257.0 * m.rows[r][c].tag);   \
    return sum;                                                                     \
  }                                                                                 \
  FIXTURE_API struct matrix fixture_##name##_matrix_make(void) {                    \
    struct matrix m = {{{{3, 0x1234}, {17, 0x4567}}, {{9, 0xabcd}, {41, 0xfedc}}}}; \
    return m;                                                                       \
  }
SHORT_MATRIX(short, FixtureShortCell, FixtureShortMatrix)
SHORT_MATRIX(packed_short, FixturePackedShortCell, FixturePackedShortMatrix)
#undef SHORT_MATRIX

/* A typed C caller supplies both the result bytes and the argument checksum
   without requiring the FFI caller itself to pass or return an aggregate. */
#define MATRIX_REFERENCE(name, type)                                     \
  FIXTURE_API double fixture_##name##_matrix_reference(void* bytes) {    \
    struct type (*volatile make)(void) = fixture_##name##_matrix_make;   \
    double (*volatile read)(struct type) = fixture_##name##_matrix_read; \
    struct type m = make();                                              \
    memcpy(bytes, &m, sizeof(m));                                        \
    return read(m);                                                      \
  }
MATRIX_REFERENCE(float, FixtureFloatMatrix)
MATRIX_REFERENCE(int, FixtureIntMatrix)
MATRIX_REFERENCE(packed, FixturePackedMatrix)
MATRIX_REFERENCE(short, FixtureShortMatrix)
MATRIX_REFERENCE(packed_short, FixturePackedShortMatrix)
#undef MATRIX_REFERENCE

FIXTURE_API double fixture_packed_sum(struct FixturePacked value) {
  return value.a + value.b + value.c + value.d;
}

FIXTURE_API struct FixturePacked fixture_packed_make(uint8_t a, uint32_t b, double c, uint16_t d) {
  struct FixturePacked value = {a, b, c, d};
  return value;
}

FIXTURE_API size_t fixture_packed_size(void) {
  return sizeof(struct FixturePacked);
}

/* Bit field in the first eightbyte, float and tail padding in the second: on
   x86-64 SysV the float travels in an SSE register. */

struct FixtureBitsFloat {
  uint64_t bits : 60;
  float f;
};

FIXTURE_API float fixture_bits_float_get(struct FixtureBitsFloat value) {
  return value.f + (float)value.bits;
}

FIXTURE_API struct FixtureBitsFloat fixture_bits_float_make(uint64_t bits, float f) {
  struct FixtureBitsFloat value;
  value.bits = bits;
  value.f = f;
  return value;
}

FIXTURE_API size_t fixture_bits_float_size(void) {
  return sizeof(struct FixtureBitsFloat);
}

/* Pointer output parameter (T**): byref(p) passes the pointer's own memory. */

static int32_t fixture_static_value = 42;

FIXTURE_API void fixture_point_to_static(int32_t** out) {
  *out = &fixture_static_value;
}

/* use_errno: errno as seen by (and left by) the called function. */

FIXTURE_API int32_t fixture_errno_get(void) {
  return errno;
}

FIXTURE_API void fixture_errno_set(int32_t value) {
  errno = value;
}

struct FixtureErrnoBox {
  int32_t code;
};

FIXTURE_API struct FixtureErrnoBox fixture_errno_struct_get(void) {
  struct FixtureErrnoBox out = {errno};
  return out;
}

FIXTURE_API void fixture_errno_struct_set(struct FixtureErrnoBox value) {
  errno = value.code;
}

FIXTURE_API int32_t fixture_errno_exchange(int32_t value, int32_t* previous) {
  *previous = errno;
  errno = value;
  return *previous;
}

/* Unions by value: on x86-64 System V the class of each eightbyte merges all
 * the members (union { double; int64_t; } is INTEGER, not SSE). */

union FixtureNumber {
  double d;
  int64_t i;
};

FIXTURE_API int64_t fixture_number_bits(union FixtureNumber value) {
  return value.i;
}

FIXTURE_API union FixtureNumber fixture_number_from_bits(int64_t bits) {
  union FixtureNumber value;
  value.i = bits;
  return value;
}

union FixtureFloats {
  float f[2];
  double d;
};

FIXTURE_API double fixture_floats_sum(union FixtureFloats value) {
  return (double)value.f[0] + (double)value.f[1];
}

struct FixtureTagged {
  int32_t tag;
  union {
    float f;
    int32_t i;
  } value;
};

FIXTURE_API int32_t fixture_tagged_int(struct FixtureTagged value, double scale) {
  return value.tag == 0 ? value.value.i : (int32_t)(value.value.f * scale);
}

FIXTURE_API struct FixtureTagged fixture_tagged_make(int32_t tag, int32_t i) {
  struct FixtureTagged value;
  value.tag = tag;
  value.value.i = i;
  return value;
}

/* An indirect aggregate (larger than 16 bytes) after the integer registers and
   one 8-byte stack slot: its pointer takes an 8-byte, 8-aligned slot, not one
   aligned like the aggregate (libffi before 3.8.1 used 16 here on aarch64). */
struct FIXTURE_TYPE_ALIGN16 FixtureAligned32 {
  int64_t a;
  int64_t b, c, d;
};

FIXTURE_API int64_t fixture_aligned_after_registers(int64_t a0,
                                                    int64_t a1,
                                                    int64_t a2,
                                                    int64_t a3,
                                                    int64_t a4,
                                                    int64_t a5,
                                                    int64_t a6,
                                                    int64_t a7,
                                                    int64_t stacked,
                                                    struct FixtureAligned32 value) {
  return a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + stacked * 100000 + value.a + value.b * 10 + value.c * 100 +
         value.d * 1000;
}

static int64_t fixture_sum_bytes24(const struct FixtureBytes24* value) {
  int64_t sum = 0;
  for (int i = 0; i < 24; i++) {
    sum += (int64_t)(i + 1) * value->values[i];
  }
  return sum;
}

/* Unlike _align_ on the outer type, a 16-aligned member gives the argument
   copy a natural alignment of 16 on AAPCS64. */
struct FixtureAlignedMember {
  struct FixtureAligned fields;
};

/* Several indirect aggregates (> 16 bytes) after the integer registers,
   interleaved with 16-aligned stack aggregates: libffi before 3.8.2 could
   reserve too little AArch64 stack for them (GHSA-wc36-xxj4-cxh5). */
FIXTURE_API int64_t fixture_many_large_aligned(struct FixtureBytes24 b0,
                                               struct FixtureBytes24 b1,
                                               struct FixtureBytes24 b2,
                                               struct FixtureBytes24 b3,
                                               struct FixtureBytes24 b4,
                                               struct FixtureBytes24 b5,
                                               struct FixtureBytes24 b6,
                                               struct FixtureBytes24 b7,
                                               struct FixtureBytes24 b8,
                                               struct FixtureAlignedMember a0,
                                               struct FixtureBytes24 b9,
                                               struct FixtureAlignedMember a1,
                                               struct FixtureAlignedMember a2,
                                               struct FixtureBytes24 b10,
                                               struct FixtureAligned32 big,
                                               struct FixtureAlignedMember a3,
                                               int64_t tail) {
  const struct FixtureBytes24* bs[11] = {&b0, &b1, &b2, &b3, &b4, &b5, &b6, &b7, &b8, &b9, &b10};
  const struct FixtureAligned* as[4] = {&a0.fields, &a1.fields, &a2.fields, &a3.fields};
  int64_t sum = 0;
  for (int i = 0; i < 11; i++) {
    sum += (int64_t)(i + 1) * fixture_sum_bytes24(bs[i]);
  }
  for (int i = 0; i < 4; i++) {
    sum += (int64_t)(i + 12) * ((int64_t)as[i]->a * 1000 + (int64_t)as[i]->b);
  }
  sum += 16 * (big.a + 10 * big.b + 100 * big.c + 1000 * big.d);
  sum += 17 * tail;
  return sum;
}

#ifndef _MSC_VER
/* A by-value aggregate aligned beyond the stack alignment (32 bytes) after an
   odd stack slot, in a call, a return and a callback: libffi before 3.8.2
   misplaced it (GHSA-rwpw-56v4-44r3). MSVC cannot pass such aggregates by
   value. */
struct FixtureOverAligned32 {
  _Alignas(32) int64_t a;
  int64_t b, c, d;
};

FIXTURE_API int64_t fixture_overaligned32_call(int64_t a0,
                                               int64_t a1,
                                               int64_t a2,
                                               int64_t a3,
                                               int64_t a4,
                                               int64_t a5,
                                               int64_t a6,
                                               int64_t a7,
                                               int8_t odd,
                                               struct FixtureOverAligned32 v,
                                               struct FixtureBytes24 trio,
                                               int32_t tail) {
  if (((uintptr_t)&v & 31u) != 0) {
    return -1;
  }
  int64_t sum = a0 + 2 * a1 + 3 * a2 + 5 * a3 + 7 * a4 + 11 * a5 + 13 * a6 + 17 * a7;
  sum += (int64_t)odd * 19;
  sum += v.a * 23 + v.b * 29 + v.c * 31 + v.d * 37;
  for (int i = 0; i < 24; i++) {
    sum += (int64_t)trio.values[i] * (41 + i);
  }
  sum += (int64_t)tail * 67;
  return sum;
}

FIXTURE_API struct FixtureOverAligned32 fixture_overaligned32_make(int64_t seed) {
  struct FixtureOverAligned32 v = {seed + 1, seed + 2, seed + 3, seed + 4};
  return v;
}

FIXTURE_API int64_t fixture_overaligned32_callback(int64_t (*cb)(int64_t,
                                                                 int64_t,
                                                                 int64_t,
                                                                 int64_t,
                                                                 int64_t,
                                                                 int64_t,
                                                                 int64_t,
                                                                 int64_t,
                                                                 int8_t,
                                                                 struct FixtureOverAligned32,
                                                                 struct FixtureBytes24,
                                                                 int32_t),
                                                   int64_t seed) {
  struct FixtureOverAligned32 v = {seed + 10, seed + 20, seed + 30, seed + 40};
  struct FixtureBytes24 trio;
  for (int i = 0; i < 24; i++) {
    trio.values[i] = (uint8_t)((seed + i) & 255);
  }
  return cb(1, -2, 3, -4, 5, -6, 7, -8, -19, v, trio, 12345);
}
#endif

/* Stores the address of its first argument at that address. Declared as
   returning an aggregate in memory, it receives the hidden return pointer as
   the first argument on x86-64 (SysV and Windows) and so reports where the
   caller placed the return buffer. */
FIXTURE_API void fixture_store_own_address(uintptr_t* out) {
  out[0] = (uintptr_t)out;
}

/* A call of known duration with a string argument: keeps the calling thread
 * busy for `microseconds`, then returns the length of `text` (read after the
 * wait). */
FIXTURE_API size_t fixture_busy_wait_strlen(const char* text, uint32_t microseconds) {
  fixture_busy_wait_us(microseconds);
  return text == NULL ? 0 : strlen(text);
}

/* fixture_callback_loop, then sets `*done` to 1: shows whether the call ran
 * to completion (for example before a worker finished terminating). */
FIXTURE_API int64_t fixture_callback_loop_done(int32_t (*callback)(int32_t), int32_t count, int32_t* done) {
  const int64_t result = fixture_callback_loop(callback, count);
  *done = 1;
  return result;
}

/* Keeps the calling thread busy for `microseconds`, then fills `size` bytes of
 * `target` with `value` and sets `*done` to 1. */
FIXTURE_API void fixture_busy_fill(uint8_t* target, int32_t value, size_t size, uint32_t microseconds, int32_t* done) {
  fixture_busy_wait_us(microseconds);
  memset(target, value, size);
  *done = 1;
}

/* Wide results of an int32 argument (core direct entries for non-int32 results). */
FIXTURE_API int64_t fixture_widen_i64(int32_t value) {
  return value;
}

FIXTURE_API uint64_t fixture_widen_u64(int32_t value) {
  return (uint64_t)(int64_t)value;
}

/* An export named like a CDLL member (lib.func): reached through item access. */
FIXTURE_API int32_t func(int32_t value) {
  return value * 3;
}

/* Native memory of the fixture C runtime (malloc/free of the same CRT). */
FIXTURE_API void* fixture_alloc(size_t size) {
  return calloc(1, size);
}

FIXTURE_API void fixture_free(void* pointer) {
  free(pointer);
}

/* ── CPython _ctypes_test parity exports ──────────────────────────────────────── */

FIXTURE_API int an_integer = 42;
FIXTURE_API int get_an_integer(void) {
  return an_integer;
}

static long long cpy_last_tf_arg_s = 0;
static unsigned long long cpy_last_tf_arg_u = 0;

FIXTURE_API long long get_last_tf_arg_s(void) {
  return cpy_last_tf_arg_s;
}

FIXTURE_API unsigned long long get_last_tf_arg_u(void) {
  return cpy_last_tf_arg_u;
}

FIXTURE_API signed char tf_b(signed char c) {
  cpy_last_tf_arg_s = c;
  return (signed char)(c / 3);
}
FIXTURE_API signed char tf_bb(signed char a, signed char c) {
  (void)a;
  cpy_last_tf_arg_s = c;
  return (signed char)(c / 3);
}
FIXTURE_API unsigned char tf_B(unsigned char c) {
  cpy_last_tf_arg_u = c;
  return (unsigned char)(c / 3);
}
FIXTURE_API unsigned char tf_bB(signed char a, unsigned char c) {
  (void)a;
  cpy_last_tf_arg_u = c;
  return (unsigned char)(c / 3);
}
FIXTURE_API short tf_h(short c) {
  cpy_last_tf_arg_s = c;
  return (short)(c / 3);
}
FIXTURE_API short tf_bh(signed char a, short c) {
  (void)a;
  cpy_last_tf_arg_s = c;
  return (short)(c / 3);
}
FIXTURE_API unsigned short tf_H(unsigned short c) {
  cpy_last_tf_arg_u = c;
  return (unsigned short)(c / 3);
}
FIXTURE_API unsigned short tf_bH(signed char a, unsigned short c) {
  (void)a;
  cpy_last_tf_arg_u = c;
  return (unsigned short)(c / 3);
}
FIXTURE_API int tf_i(int c) {
  cpy_last_tf_arg_s = c;
  return c / 3;
}
FIXTURE_API int tf_bi(signed char a, int c) {
  (void)a;
  cpy_last_tf_arg_s = c;
  return c / 3;
}
FIXTURE_API unsigned int tf_I(unsigned int c) {
  cpy_last_tf_arg_u = c;
  return c / 3;
}
FIXTURE_API unsigned int tf_bI(signed char a, unsigned int c) {
  (void)a;
  cpy_last_tf_arg_u = c;
  return c / 3;
}
FIXTURE_API long tf_l(long c) {
  cpy_last_tf_arg_s = c;
  return c / 3;
}
FIXTURE_API long tf_bl(signed char a, long c) {
  (void)a;
  cpy_last_tf_arg_s = c;
  return c / 3;
}
FIXTURE_API unsigned long tf_L(unsigned long c) {
  cpy_last_tf_arg_u = c;
  return c / 3;
}
FIXTURE_API unsigned long tf_bL(signed char a, unsigned long c) {
  (void)a;
  cpy_last_tf_arg_u = c;
  return c / 3;
}
FIXTURE_API long long tf_q(long long c) {
  cpy_last_tf_arg_s = c;
  return c / 3;
}
FIXTURE_API long long tf_bq(signed char a, long long c) {
  (void)a;
  cpy_last_tf_arg_s = c;
  return c / 3;
}
FIXTURE_API unsigned long long tf_Q(unsigned long long c) {
  cpy_last_tf_arg_u = c;
  return c / 3;
}
FIXTURE_API unsigned long long tf_bQ(signed char a, unsigned long long c) {
  (void)a;
  cpy_last_tf_arg_u = c;
  return c / 3;
}
FIXTURE_API float tf_f(float c) {
  cpy_last_tf_arg_s = (long long)c;
  return c / 3.0f;
}
FIXTURE_API float tf_bf(signed char a, float c) {
  (void)a;
  cpy_last_tf_arg_s = (long long)c;
  return c / 3.0f;
}
FIXTURE_API double tf_d(double c) {
  cpy_last_tf_arg_s = (long long)c;
  return c / 3.0;
}
FIXTURE_API double tf_bd(signed char a, double c) {
  (void)a;
  cpy_last_tf_arg_s = (long long)c;
  return c / 3.0;
}
FIXTURE_API long double tf_D(long double c) {
  cpy_last_tf_arg_s = (long long)c;
  return c / 3.0L;
}
FIXTURE_API long double tf_bD(signed char a, long double c) {
  (void)a;
  cpy_last_tf_arg_s = (long long)c;
  return c / 3.0L;
}
FIXTURE_API void tv_i(int c) {
  cpy_last_tf_arg_s = c;
}

FIXTURE_API int _testfunc_i_bhilfd(signed char b, short h, int i, long l, float f, double d) {
  return (int)(b + h + i + l + f + d);
}
FIXTURE_API float _testfunc_f_bhilfd(signed char b, short h, int i, long l, float f, double d) {
  return (float)(b + h + i + l + f + d);
}
FIXTURE_API double _testfunc_d_bhilfd(signed char b, short h, int i, long l, float f, double d) {
  return (double)(b + h + i + l + f + d);
}
FIXTURE_API long double _testfunc_D_bhilfD(signed char b, short h, int i, long l, float f, long double D) {
  return (long double)(b + h + i + l + f + D);
}

/* long double (c_longdouble) through every marshalling path: aggregates by
   value, pointers, variadic arguments and callbacks. */
typedef struct {
  signed char c;
  long double d;
} LDStruct;
typedef union {
  long double d;
} LDUnion;
typedef union {
  long double d;
  int i;
} LDMixUnion;

FIXTURE_API LDStruct tf_ld_struct(LDStruct s) {
  s.c += 1;
  s.d *= 2;
  return s;
}
FIXTURE_API LDUnion tf_ld_union(LDUnion u) {
  u.d *= 2;
  return u;
}
FIXTURE_API LDMixUnion tf_ld_mix_union(LDMixUnion u) {
  u.d += 1;
  return u;
}
FIXTURE_API size_t ld_struct_offset(void) {
  return offsetof(LDStruct, d);
}
FIXTURE_API size_t ld_struct_size(void) {
  return sizeof(LDStruct);
}
FIXTURE_API void ld_store(long double* p, long double v) {
  *p = v;
}
FIXTURE_API long double ld_load(const long double* p) {
  return *p;
}
FIXTURE_API long double ld_sum(int n, ...) {
  va_list ap;
  long double s = 0;
  va_start(ap, n);
  for (int k = 0; k < n; k++) {
    s += va_arg(ap, long double);
  }
  va_end(ap);
  return s;
}
FIXTURE_API long double ld_callback(long double (*fn)(signed char, long double), long double x) {
  return fn(2, x) + 1;
}

FIXTURE_API long long _testfunc_q_bhilfd(signed char b, short h, int i, long l, float f, double d) {
  return (long long)(b + h + i + l + f + d);
}
FIXTURE_API long long _testfunc_q_bhilfdq(signed char b, short h, int i, long l, float f, double d, long long q) {
  return (long long)(b + h + i + l + f + d + q);
}

FIXTURE_API void _testfunc_v(int a, int b, int* presult) {
  *presult = a + b;
}
FIXTURE_API void* _testfunc_p_p(void* s) {
  return s;
}
FIXTURE_API char* _testfunc_c_p_p(int* argc, char** argv) {
  if (!argc || *argc <= 0 || !argv) {
    return NULL;
  }
  return argv[*argc - 1];
}
FIXTURE_API int* _testfunc_ai8(int a[8]) {
  return a;
}
FIXTURE_API double my_sqrt(double a) {
  return sqrt(a);
}
FIXTURE_API char* my_strchr(const char* s, int c) {
  return strchr(s, c);
}
FIXTURE_API void* get_strchr(void) {
  return (void*)&my_strchr;
}
FIXTURE_API char* my_strtok(char* token, const char* delim) {
  return strtok(token, delim);
}
FIXTURE_API void my_qsort(void* base, size_t num, size_t width, int (*compare)(const void*, const void*)) {
  qsort(base, num, width, compare);
}
FIXTURE_API char* my_strdup(const char* src) {
  size_t len = strlen(src);
  char* dst = (char*)malloc(len + 1);
  if (dst != NULL) {
    memcpy(dst, src, len + 1);
  }
  return dst;
}
FIXTURE_API wchar_t* my_wcsdup(const wchar_t* src) {
  size_t len = wcslen(src);
  wchar_t* dst = (wchar_t*)malloc((len + 1) * sizeof(wchar_t));
  if (dst != NULL) {
    memcpy(dst, src, (len + 1) * sizeof(wchar_t));
  }
  return dst;
}
FIXTURE_API size_t my_wcslen(const wchar_t* src) {
  return wcslen(src);
}
FIXTURE_API void my_free(void* ptr) {
  free(ptr);
}

FIXTURE_API double integrate(double a, double b, double (*f)(double), long nstep) {
  double dx = (b - a) / (double)nstep;
  double sum = 0.5 * (f(a) + f(b));
  for (long i = 1; i < nstep; i++) {
    sum += f(a + (double)i * dx);
  }
  return sum * dx;
}

typedef struct {
  int x;
  int y;
} CpyPoint;

FIXTURE_API int _testfunc_byval(CpyPoint in, CpyPoint* pout) {
  if (pout) {
    *pout = in;
  }
  return in.x + in.y;
}

typedef struct {
  short x;
  short y;
} CpyS2H;

FIXTURE_API CpyS2H ret_2h_func(CpyS2H inp) {
  inp.x *= 2;
  inp.y *= 3;
  return inp;
}

typedef struct {
  int a, b, c, d, e, f, g, h;
} CpyS8I;

FIXTURE_API CpyS8I ret_8i_func(CpyS8I inp) {
  inp.a *= 2;
  inp.b *= 3;
  inp.c *= 4;
  inp.d *= 5;
  inp.e *= 6;
  inp.f *= 7;
  inp.g *= 8;
  inp.h *= 9;
  return inp;
}

FIXTURE_API int _testfunc_callback_i_if(int value, int (*func)(int)) {
  int sum = 0;
  while (value != 0) {
    sum += func(value);
    value /= 2;
  }
  return sum;
}

FIXTURE_API long long _testfunc_callback_q_qf(long long value, long long (*func)(long long)) {
  long long sum = 0;
  while (value != 0) {
    sum += func(value);
    value /= 2;
  }
  return sum;
}

FIXTURE_API int _testfunc_callback_with_pointer(int (*func)(int*)) {
  int table[] = {1, 2, 3, 4, 5, 6, 7, 8, 9, 10};
  return func(table);
}

FIXTURE_API int _testfunc_cbk_reg_int(int a, int b, int c, int d, int e, int (*func)(int, int, int, int, int)) {
  return func(a * a, b * b, c * c, d * d, e * e);
}

FIXTURE_API double _testfunc_cbk_reg_double(double a,
                                            double b,
                                            double c,
                                            double d,
                                            double e,
                                            double (*func)(double, double, double, double, double)) {
  return func(a * a, b * b, c * c, d * d, e * e);
}

typedef struct {
  unsigned long first;
  unsigned long second;
  unsigned long third;
} CpyLargeStruct;

FIXTURE_API void _testfunc_cbk_large_struct(CpyLargeStruct s, void (*func)(CpyLargeStruct)) {
  func(s);
}

FIXTURE_API void _testfunc_large_struct_update_value(CpyLargeStruct s) {
  s.first = 0x0badf00dUL;
  s.second = 0x0badf00dUL;
  s.third = 0x0badf00dUL;
}

typedef struct {
  unsigned int first;
  unsigned int second;
} CpyRegStruct;

static CpyRegStruct cpy_last_tfrsuv_arg = {0, 0};

FIXTURE_API void _testfunc_reg_struct_update_value(CpyRegStruct s) {
  cpy_last_tfrsuv_arg = s;
  s.first = 0x0badf00dU;
  s.second = 0x0badf00dU;
}

FIXTURE_API CpyRegStruct get_last_tfrsuv_arg(void) {
  return cpy_last_tfrsuv_arg;
}

typedef struct {
  unsigned char data[16];
} CpyTest2;
typedef struct {
  float data[2];
  float more_data[2];
} CpyTest3A;
typedef struct {
  double data[2];
} CpyTest3B;
typedef struct {
  double data[4];
} CpyTest3C;
typedef struct {
  double data[8];
} CpyTest3D;
typedef struct {
  double data[9];
} CpyTest3E;

FIXTURE_API int _testfunc_array_in_struct2(CpyTest2 s) {
  int sum = 0;
  for (int i = 0; i < 16; i++) {
    sum += s.data[i];
  }
  return sum;
}
FIXTURE_API double _testfunc_array_in_struct3A(CpyTest3A s) {
  return s.data[0] + s.data[1] + s.more_data[0] + s.more_data[1];
}
FIXTURE_API double _testfunc_array_in_struct3B(CpyTest3B s) {
  double sum = 0;
  for (int i = 0; i < 2; i++) {
    sum += s.data[i];
  }
  return sum;
}
FIXTURE_API CpyTest3B _testfunc_array_in_struct3B_set_defaults(void) {
  CpyTest3B s;
  for (int i = 0; i < 2; i++) {
    s.data[i] = i + 1;
  }
  return s;
}
FIXTURE_API double _testfunc_array_in_struct3C(CpyTest3C s) {
  double sum = 0;
  for (int i = 0; i < 4; i++) {
    sum += s.data[i];
  }
  return sum;
}
FIXTURE_API CpyTest3C _testfunc_array_in_struct3C_set_defaults(void) {
  CpyTest3C s;
  for (int i = 0; i < 4; i++) {
    s.data[i] = i + 1;
  }
  return s;
}
FIXTURE_API double _testfunc_array_in_struct3D(CpyTest3D s) {
  double sum = 0;
  for (int i = 0; i < 8; i++) {
    sum += s.data[i];
  }
  return sum;
}
FIXTURE_API CpyTest3D _testfunc_array_in_struct3D_set_defaults(void) {
  CpyTest3D s;
  for (int i = 0; i < 8; i++) {
    s.data[i] = i + 1;
  }
  return s;
}
FIXTURE_API double _testfunc_array_in_struct3E(CpyTest3E s) {
  double sum = 0;
  for (int i = 0; i < 9; i++) {
    sum += s.data[i];
  }
  return sum;
}
FIXTURE_API CpyTest3E _testfunc_array_in_struct3E_set_defaults(void) {
  CpyTest3E s;
  for (int i = 0; i < 9; i++) {
    s.data[i] = i + 1;
  }
  return s;
}

typedef struct {
  int an_int;
  int another_int;
} CpyNested1;
typedef union {
  long a_long;
  CpyNested1 a_struct;
} CpyTest4;
typedef struct {
  int an_int;
  CpyTest4 a_union;
} CpyNested2;
typedef struct {
  int an_int;
  CpyNested2 nested;
  int another_int;
} CpyTest5;

FIXTURE_API long _testfunc_union_by_reference1(CpyTest4* s) {
  long v = s->a_long;
  memset(s, 0, sizeof(*s));
  return v;
}
FIXTURE_API long _testfunc_union_by_reference2(CpyTest4* s) {
  long v = s->a_struct.an_int + s->a_struct.another_int;
  memset(s, 0, sizeof(*s));
  return v;
}
FIXTURE_API long _testfunc_union_by_reference3(CpyTest5* s) {
  long v = s->an_int + s->nested.an_int + s->another_int;
  memset(s, 0, sizeof(*s));
  return v;
}

typedef struct {
  int A : 1;
  int B : 2;
  int C : 3;
  int D : 2;
} CpyTest6;
typedef struct {
  unsigned int A : 1;
  unsigned int B : 2;
  unsigned int C : 3;
  unsigned int D : 2;
} CpyTest7;

FIXTURE_API long _testfunc_bitfield_by_reference1(CpyTest6* s) {
  long v = s->A + s->B + s->C + s->D;
  s->A = s->B = s->C = s->D = 0;
  return v;
}
FIXTURE_API long _testfunc_bitfield_by_reference2(CpyTest7* s) {
  long v = s->A + s->B + s->C + s->D;
  s->A = s->B = s->C = s->D = 0;
  return v;
}

typedef struct {
  int A : 1;
  int B : 2;
  int C : 3;
  int D : 4;
  int E : 5;
  int F : 6;
  int G : 7;
  int H : 8;
  int I : 9;
  short M : 1;
  short N : 2;
  short O : 3;
  short P : 4;
  short Q : 5;
  short R : 6;
  short S : 7;
} CpyBits;

FIXTURE_API int unpack_bitfields(CpyBits* b, char name) {
  switch (name) {
    case 'A':
      return b->A;
    case 'B':
      return b->B;
    case 'C':
      return b->C;
    case 'D':
      return b->D;
    case 'E':
      return b->E;
    case 'F':
      return b->F;
    case 'G':
      return b->G;
    case 'H':
      return b->H;
    case 'I':
      return b->I;
    case 'M':
      return b->M;
    case 'N':
      return b->N;
    case 'O':
      return b->O;
    case 'P':
      return b->P;
    case 'Q':
      return b->Q;
    case 'R':
      return b->R;
    case 'S':
      return b->S;
    default:
      return 999;
  }
}

#ifdef _MSC_VER
FIXTURE_API int unpack_bitfields_msvc(CpyBits* b, char name) {
  return unpack_bitfields(b, name);
}
int fixture_ordinal_1(int value) {
  return value + 1;
}
#ifndef _M_IX86
#pragma comment(linker, "/EXPORT:fixture_ordinal_1,@1")
#else
#pragma comment(linker, "/EXPORT:fixture_ordinal_4242=_fixture_ordinal_1,@1")
#endif
#endif

#ifdef _WIN32
FIXTURE_API CpyS2H __stdcall s_ret_2h_func(CpyS2H inp) {
  return ret_2h_func(inp);
}

FIXTURE_API CpyS8I __stdcall s_ret_8i_func(CpyS8I inp) {
  return ret_8i_func(inp);
}
#ifdef _M_IX86
#pragma comment(linker, "/EXPORT:s_ret_2h_func=_s_ret_2h_func@4")
#pragma comment(linker, "/EXPORT:s_ret_8i_func=_s_ret_8i_func@32")
#endif
#endif

FIXTURE_API long left = 10;
FIXTURE_API long top = 20;
FIXTURE_API long right = 30;
FIXTURE_API long bottom = 40;

typedef struct {
  long x;
  long y;
} CpyPointL;

typedef struct {
  long left;
  long top;
  long right;
  long bottom;
} CpyRect;

FIXTURE_API int PointInRect(CpyRect* prc, CpyPointL pt) {
  if (pt.x < prc->left || pt.x > prc->right) {
    return 0;
  }
  if (pt.y < prc->top || pt.y > prc->bottom) {
    return 0;
  }
  return 1;
}

FIXTURE_API CpyRect
ReturnRect(int i, CpyRect ar, CpyRect* br, CpyPointL cp, CpyRect dr, CpyRect* er, CpyPointL fp, CpyRect gr) {
  (void)cp;
  (void)fp;
  switch (i) {
    case 0:
      ar.left =
        (br && ar.left == br->left && ar.left == dr.left && ar.left == er->left && ar.left == gr.left) ? ar.left : 100;
      return ar;
    case 1:
      return *br;
    case 2:
      return dr;
    default:
      return gr;
  }
}

#define FIXTURE_TEST_SIZE(n, ...)            \
  typedef struct {                           \
    char data[n];                            \
  } CpySize##n;                              \
  FIXTURE_API CpySize##n TestSize##n(void) { \
    CpySize##n s = {{__VA_ARGS__}};          \
    return s;                                \
  }

FIXTURE_TEST_SIZE(1, 'a')
FIXTURE_TEST_SIZE(2, 'a', 'b')
FIXTURE_TEST_SIZE(3, 'a', 'b', 'c')
FIXTURE_TEST_SIZE(4, 'a', 'b', 'c', 'd')
FIXTURE_TEST_SIZE(5, 'a', 'b', 'c', 'd', 'e')
FIXTURE_TEST_SIZE(6, 'a', 'b', 'c', 'd', 'e', 'f')
FIXTURE_TEST_SIZE(7, 'a', 'b', 'c', 'd', 'e', 'f', 'g')
FIXTURE_TEST_SIZE(8, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h')
FIXTURE_TEST_SIZE(9, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i')
FIXTURE_TEST_SIZE(10, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j')
#undef FIXTURE_TEST_SIZE

/* ============================================================================
 * AOT FFI ABI regression fixtures:
 * 1. Outgoing stack 16-byte alignment (zero-stack and spilled-stack calls,
 *    with aligned 128-bit SSE2 store on x86-64).
 * 2. 16-byte over-aligned single-field structs (SysV (SSE, NO_CLASS) and
 *    (INTEGER, NO_CLASS) — trailing padding eightbyte must not consume or
 *    clobber gp[0]).
 * 3. 16-byte over-aligned single-double union (ARM64 non-HFA composite due to
 *    8 bytes of tail padding: GP X0/X1, not FP D0/D1).
 * 4. 32-byte over-aligned spilled HFA on POSIX x64 / ARM64.
 * 5. > 16-argument callback dispatch (heap scratch path) and f64 callback loop
 *    for concurrent worker teardown testing.
 * ============================================================================ */

struct FixtureLocalAlign16 {
  FIXTURE_ALIGN16 int32_t lanes[4];
};

FIXTURE_API int32_t fixture_stack_align16_zero_stack(int32_t seed) {
  volatile struct FixtureLocalAlign16 box;
  if (((uintptr_t)&box & 15u) != 0) {
    return -1;
  }
#if defined(__x86_64__) || defined(_M_X64)
  __m128i vec = _mm_set_epi32(seed + 3, seed + 2, seed + 1, seed);
  _mm_store_si128((__m128i*)&box, vec);
#else
  box.lanes[0] = seed;
  box.lanes[1] = seed + 1;
  box.lanes[2] = seed + 2;
  box.lanes[3] = seed + 3;
#endif
  return box.lanes[0] + box.lanes[3];
}

FIXTURE_API int64_t fixture_stack_align16_spilled(int64_t a0,
                                                  int64_t a1,
                                                  int64_t a2,
                                                  int64_t a3,
                                                  int64_t a4,
                                                  int64_t a5,
                                                  int64_t a6,
                                                  int64_t a7,
                                                  int32_t seed) {
  const int32_t pair = fixture_stack_align16_zero_stack(seed);
  if (pair < 0) {
    return -1;
  }
  return a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + pair;
}

#if defined(_MSC_VER) && !defined(__clang__)
typedef __declspec(align(16)) struct {
  double d;
} FixtureAligned16Double;
typedef __declspec(align(16)) struct {
  int32_t x;
} FixtureAligned16Int;
typedef __declspec(align(16)) union {
  double a;
  double b;
} FixtureAligned16DoubleUnion;
typedef __declspec(align(16)) struct {
  float v[4];
} FixtureAligned16HfaF32x4;
#else
typedef struct __attribute__((aligned(16))) {
  double d;
} FixtureAligned16Double;
typedef struct __attribute__((aligned(16))) {
  int32_t x;
} FixtureAligned16Int;
typedef union __attribute__((aligned(16))) {
  double a;
  double b;
} FixtureAligned16DoubleUnion;
typedef struct __attribute__((aligned(16))) {
  float v[4];
} FixtureAligned16HfaF32x4;
#endif

FIXTURE_API double fixture_aligned16_double_after_int(int32_t tag, FixtureAligned16Double v) {
  return (double)tag * 100.0 + v.d;
}

FIXTURE_API FixtureAligned16Double fixture_aligned16_double_make(double d) {
  FixtureAligned16Double v;
  memset(&v, 0, sizeof(v));
  v.d = d;
  return v;
}

FIXTURE_API double fixture_aligned16_double_callback(double (*cb)(int32_t, FixtureAligned16Double),
                                                     int32_t tag,
                                                     double d) {
  FixtureAligned16Double v;
  memset(&v, 0, sizeof(v));
  v.d = d;
  return cb(tag, v);
}

FIXTURE_API int64_t fixture_aligned16_int_after_int(int32_t tag, FixtureAligned16Int v) {
  return (int64_t)tag * 1000 + v.x;
}

FIXTURE_API FixtureAligned16Int fixture_aligned16_int_make(int32_t x) {
  FixtureAligned16Int v;
  memset(&v, 0, sizeof(v));
  v.x = x;
  return v;
}

FIXTURE_API int64_t fixture_aligned16_int_callback(int64_t (*cb)(int32_t, FixtureAligned16Int),
                                                   int32_t tag,
                                                   int32_t x) {
  FixtureAligned16Int v;
  memset(&v, 0, sizeof(v));
  v.x = x;
  return cb(tag, v);
}

FIXTURE_API int64_t fixture_aligned16_union_double_abi(FixtureAligned16DoubleUnion u,
                                                       int64_t gp_after,
                                                       double fp_after) {
  return (int64_t)(u.a * 10.0) + gp_after * 100 + (int64_t)(fp_after * 1000.0);
}

FIXTURE_API int64_t fixture_aligned16_union_double_abi_ref(double a, int64_t gp_after, double fp_after) {
  FixtureAligned16DoubleUnion u;
  memset(&u, 0, sizeof(u));
  u.a = a;
  int64_t (*volatile call)(FixtureAligned16DoubleUnion, int64_t, double) = fixture_aligned16_union_double_abi;
  return call(u, gp_after, fp_after);
}

FIXTURE_API FixtureAligned16DoubleUnion fixture_aligned16_union_double_make(double a) {
  FixtureAligned16DoubleUnion u;
  memset(&u, 0, sizeof(u));
  u.a = a;
  return u;
}

FIXTURE_API int64_t fixture_aligned16_union_double_callback(int64_t (*cb)(FixtureAligned16DoubleUnion, int64_t, double),
                                                            double a,
                                                            int64_t gp_after,
                                                            double fp_after) {
  FixtureAligned16DoubleUnion u;
  memset(&u, 0, sizeof(u));
  u.a = a;
  return cb(u, gp_after, fp_after);
}

FIXTURE_API double fixture_aligned16_hfa_spilled(double d0,
                                                 double d1,
                                                 double d2,
                                                 double d3,
                                                 double d4,
                                                 double d5,
                                                 double d6,
                                                 double d7,
                                                 float odd,
                                                 FixtureAligned16HfaF32x4 h,
                                                 double tail) {
  return d0 + d1 + d2 + d3 + d4 + d5 + d6 + d7 + (double)odd + (double)h.v[0] * 2.0 + (double)h.v[1] * 3.0 +
         (double)h.v[2] * 5.0 + (double)h.v[3] * 7.0 + tail * 10.0;
}

FIXTURE_API double fixture_aligned16_hfa_spilled_ref(void) {
  FixtureAligned16HfaF32x4 h = {{1.5f, 2.5f, 3.5f, 4.5f}};
  double (*volatile call)(double, double, double, double, double, double, double, double, float,
                          FixtureAligned16HfaF32x4, double) = fixture_aligned16_hfa_spilled;
  return call(1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 0.5f, h, 9.0);
}

#ifndef _MSC_VER
struct FixtureOverAligned32Hfa {
  _Alignas(32) double v[4];
};

FIXTURE_API double fixture_overaligned32_hfa_spilled(double d0,
                                                     double d1,
                                                     double d2,
                                                     double d3,
                                                     double d4,
                                                     double d5,
                                                     double d6,
                                                     double d7,
                                                     float odd,
                                                     struct FixtureOverAligned32Hfa h) {
  if (((uintptr_t)&h & 31u) != 0) {
    return -1.0;
  }
  return d0 + d1 + d2 + d3 + d4 + d5 + d6 + d7 + odd + h.v[0] * 2.0 + h.v[1] * 3.0 + h.v[2] * 5.0 + h.v[3] * 7.0;
}
#endif

FIXTURE_API int64_t fixture_callback_20_args(int64_t (*cb)(int32_t,
                                                           int32_t,
                                                           int32_t,
                                                           int32_t,
                                                           int32_t,
                                                           int32_t,
                                                           int32_t,
                                                           int32_t,
                                                           int32_t,
                                                           int32_t,
                                                           double,
                                                           double,
                                                           double,
                                                           double,
                                                           double,
                                                           double,
                                                           double,
                                                           double,
                                                           double,
                                                           double),
                                             int32_t base) {
  return cb(base + 1, base + 2, base + 3, base + 4, base + 5, base + 6, base + 7, base + 8, base + 9, base + 10, 0.5,
            1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5);
}

FIXTURE_API double fixture_callback_f64_loop(double (*cb)(int32_t), int32_t count) {
  double sum = 0.0;
  for (int32_t i = 0; i < count; ++i) {
    sum += cb(i);
  }
  return sum;
}

typedef int32_t (*fixture_bg_cb_fn)(int32_t);
static fixture_bg_cb_fn g_bg_cb = NULL;
static int g_bg_running = 0;

#ifdef _WIN32
static volatile LONG g_bg_stop = 0;
static volatile LONG64 g_bg_calls = 0;
static HANDLE g_bg_thread = NULL;

static DWORD WINAPI fixture_bg_thread_proc(LPVOID unused) {
  (void)unused;
  fixture_bg_cb_fn cb = g_bg_cb;
  for (int32_t i = 1; InterlockedCompareExchange(&g_bg_stop, 0, 0) == 0; ++i) {
    (void)cb(i);
    InterlockedIncrement64(&g_bg_calls);
    if ((i & 63) == 0) {
      Sleep(1);
    } else {
      SwitchToThread();
    }
  }
  return 0;
}

FIXTURE_API int64_t fixture_bg_callback_calls(void) {
  return (int64_t)InterlockedCompareExchange64(&g_bg_calls, 0, 0);
}

FIXTURE_API int64_t fixture_bg_callback_stop(void) {
  if (g_bg_running && g_bg_thread != NULL) {
    InterlockedExchange(&g_bg_stop, 1);
    WaitForSingleObject(g_bg_thread, INFINITE);
    CloseHandle(g_bg_thread);
    g_bg_thread = NULL;
    g_bg_running = 0;
    g_bg_cb = NULL;
  }
  return fixture_bg_callback_calls();
}

FIXTURE_API int32_t fixture_bg_callback_start(fixture_bg_cb_fn cb) {
  if (cb == NULL) {
    return -1;
  }
  (void)fixture_bg_callback_stop();
  g_bg_cb = cb;
  InterlockedExchange(&g_bg_stop, 0);
  InterlockedExchange64(&g_bg_calls, 0);
  g_bg_thread = CreateThread(NULL, 0, fixture_bg_thread_proc, NULL, 0, NULL);
  if (g_bg_thread == NULL) {
    g_bg_cb = NULL;
    return -1;
  }
  g_bg_running = 1;
  return 0;
}
#else
static int g_bg_stop = 0;
static int64_t g_bg_calls = 0;
static pthread_t g_bg_thread;

static void* fixture_bg_thread_proc(void* unused) {
  (void)unused;
  fixture_bg_cb_fn cb = g_bg_cb;
  struct timespec pause;
  pause.tv_sec = 0;
  pause.tv_nsec = 500000;
  for (int32_t i = 1; __atomic_load_n(&g_bg_stop, __ATOMIC_ACQUIRE) == 0; ++i) {
    (void)cb(i);
    __atomic_add_fetch(&g_bg_calls, 1, __ATOMIC_ACQ_REL);
    nanosleep(&pause, NULL);
  }
  return NULL;
}

FIXTURE_API int64_t fixture_bg_callback_calls(void) {
  return __atomic_load_n(&g_bg_calls, __ATOMIC_ACQUIRE);
}

FIXTURE_API int64_t fixture_bg_callback_stop(void) {
  if (g_bg_running) {
    __atomic_store_n(&g_bg_stop, 1, __ATOMIC_RELEASE);
    pthread_join(g_bg_thread, NULL);
    g_bg_running = 0;
    g_bg_cb = NULL;
  }
  return fixture_bg_callback_calls();
}

FIXTURE_API int32_t fixture_bg_callback_start(fixture_bg_cb_fn cb) {
  if (cb == NULL) {
    return -1;
  }
  (void)fixture_bg_callback_stop();
  g_bg_cb = cb;
  __atomic_store_n(&g_bg_stop, 0, __ATOMIC_RELEASE);
  __atomic_store_n(&g_bg_calls, 0, __ATOMIC_RELEASE);
  if (pthread_create(&g_bg_thread, NULL, fixture_bg_thread_proc, NULL) != 0) {
    g_bg_cb = NULL;
    return -1;
  }
  g_bg_running = 1;
  return 0;
}
#endif

#include "ctypes_test_generated.h"
