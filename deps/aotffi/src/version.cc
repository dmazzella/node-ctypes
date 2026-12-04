#include "aotffi/aotffi.h"

namespace aotffi {

std::string_view GetVersion() noexcept {
  return AOTFFI_VERSION_STRING;
}

}  // namespace aotffi
