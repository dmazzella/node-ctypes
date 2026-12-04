#pragma once

#include <string_view>

#include "aotffi/call.h"
#include "aotffi/callback.h"
#include "aotffi/classify.h"
#include "aotffi/frame.h"
#include "aotffi/types.h"

namespace aotffi {

[[nodiscard]] std::string_view GetVersion() noexcept;

}  // namespace aotffi
