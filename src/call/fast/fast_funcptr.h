#pragma once

#include "call/call_types.h"

namespace ctypes {

[[nodiscard]] napi_callback SelectFastFuncPtrTrampoline(CType return_type,
                                                        std::span<const CType> arg_types,
                                                        bool is_fixed,
                                                        bool scalar_as_buffer,
                                                        bool capture_errors) noexcept;

}  // namespace ctypes
