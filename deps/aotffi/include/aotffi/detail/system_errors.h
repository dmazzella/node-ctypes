#pragma once

#include <cerrno>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

namespace aotffi::detail {

class PreserveSystemErrors {
 public:
  PreserveSystemErrors() noexcept { Capture(); }
  ~PreserveSystemErrors() noexcept { Restore(); }
  PreserveSystemErrors(const PreserveSystemErrors&) = delete;
  PreserveSystemErrors& operator=(const PreserveSystemErrors&) = delete;

  void Capture() noexcept {
#ifdef _WIN32
    last_error_ = ::GetLastError();
#endif
    error_ = errno;
  }
  void Restore() const noexcept {
    errno = error_;
#ifdef _WIN32
    ::SetLastError(last_error_);
#endif
  }

 private:
  int error_;
#ifdef _WIN32
  DWORD last_error_;
#endif
};

}  // namespace aotffi::detail
