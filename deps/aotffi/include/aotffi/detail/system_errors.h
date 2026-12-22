#pragma once

#include <cerrno>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

namespace aotffi::detail {

struct SystemErrorSnapshot {
  int error = 0;
#ifdef _WIN32
  DWORD last_error = 0;
#endif

  void Capture() noexcept {
#ifdef _WIN32
    last_error = ::GetLastError();
#endif
    error = errno;
  }

  void Restore() const noexcept {
    errno = error;
#ifdef _WIN32
    ::SetLastError(last_error);
#endif
  }
};

class PreserveSystemErrors {
 public:
  PreserveSystemErrors() noexcept { snapshot_.Capture(); }
  ~PreserveSystemErrors() noexcept { snapshot_.Restore(); }
  PreserveSystemErrors(const PreserveSystemErrors&) = delete;
  PreserveSystemErrors& operator=(const PreserveSystemErrors&) = delete;

  void Capture() noexcept { snapshot_.Capture(); }
  void Restore() const noexcept { snapshot_.Restore(); }

 private:
  SystemErrorSnapshot snapshot_;
};

}  // namespace aotffi::detail
