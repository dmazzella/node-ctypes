#include "test_runner.h"

#include <cstdio>
#include <cstdlib>
#include <string>

namespace aotffi::test {
namespace {

struct {
  const char* group;
  std::string name;
  std::size_t sample;
  std::size_t cases;
} current{};

void RunGroup(const Group& group) {
  current = {group.name, {}, 0, 0};
  group.run();
  if (current.cases) {
    std::printf("aotffi %s/%s: %zu cases passed\n", suite.name, group.name, current.cases);
  } else {
    std::printf("aotffi %s/%s: passed\n", suite.name, group.name);
  }
}

}  // namespace

void BeginCase(std::string_view name) {
  current.name = name;
  current.sample = 0;
  ++current.cases;
}

void SetSample(std::size_t index) noexcept {
  current.sample = index;
}

[[noreturn]] void Fail(const char* expression, const char* file, int line) noexcept {
  if (current.cases) {
    std::fprintf(stderr, "%s/%s/%s [sample=%zu] CHECK FAILED at %s:%d: %s\n", suite.name, current.group,
                 current.name.c_str(), current.sample, file, line, expression);
  } else {
    std::fprintf(stderr, "%s/%s CHECK FAILED at %s:%d: %s\n", suite.name, current.group, file, line, expression);
  }
  std::abort();
}

}  // namespace aotffi::test

int main(int argc, char** argv) {
  using namespace aotffi::test;
  if (argc == 1) {
    for (const auto& group : suite.groups) {
      RunGroup(group);
    }
    return EXIT_SUCCESS;
  }
  if (argc == 2) {
    const std::string_view arg = argv[1];
    if (arg == "--list") {
      for (const auto& group : suite.groups) {
        std::puts(group.name);
      }
      return EXIT_SUCCESS;
    }
    for (const auto& group : suite.groups) {
      if (arg == group.name) {
        RunGroup(group);
        return EXIT_SUCCESS;
      }
    }
  }
  std::fprintf(stderr, "Usage: %s [--list | GROUP]\nAvailable groups:", argv[0]);
  for (const auto& group : suite.groups) {
    std::fprintf(stderr, " %s", group.name);
  }
  std::fputc('\n', stderr);
  return EXIT_FAILURE;
}
