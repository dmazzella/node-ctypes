#pragma once

#include <string_view>

#include "aotffi/call.h"
#include "aotffi/callback.h"
#include "aotffi/classify.h"
#include "aotffi/frame.h"
#include "aotffi/types.h"

#define AOTFFI_VERSION_MAJOR 0
#define AOTFFI_VERSION_MINOR 2
#define AOTFFI_VERSION_PATCH 0

namespace aotffi {

[[nodiscard]] std::string_view GetVersion() noexcept;

}  // namespace aotffi
