#pragma once

#include <cstddef>
#include <cstdint>
#include <span>
#include <string_view>

#define AOTFFI_CHECK(expr)                             \
  do {                                                 \
    if (!(expr)) {                                     \
      ::aotffi::test::Fail(#expr, __FILE__, __LINE__); \
    }                                                  \
  } while (false)

namespace aotffi::test {

struct Group {
  const char* name;
  void (*run)();
};

struct Suite {
  const char* name;
  std::span<const Group> groups;
};

extern const Suite suite;

// Il thread del test imposta il contesto prima di avviare i worker e lo cambia solo dopo il join.
void BeginCase(std::string_view name);
void SetSample(std::size_t index) noexcept;
[[noreturn]] void Fail(const char* expression, const char* file, int line) noexcept;

template <class Exception, class F>
bool Throws(F&& action) {
  try {
    action();
  } catch (const Exception&) {
    return true;
  }
  return false;
}

struct GuardedWord {
  std::uint64_t before = 0x7f9abd0123456789ULL;
  std::uint64_t result = 0xa5a5a5a5a5a5a5a5ULL;
  std::uint64_t after = before;
  void CheckBounds() const { AOTFFI_CHECK(before == 0x7f9abd0123456789ULL && after == 0x7f9abd0123456789ULL); }
};

}  // namespace aotffi::test
