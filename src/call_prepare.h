#pragma once

#include <bit>
#include <span>

#include "call_fixed.h"
#include "call_plan.h"

namespace ctypes::abi {

// I layout sono già finalizzati dal chiamante: servono solo durante la
// classificazione. Il piano non trattiene né descrittori né valori JS.
template <typename Layout, typename LayoutPtr>
[[nodiscard]] CallPlan PrepareCall(bool default_abi,
                                   CType result,
                                   std::span<const CType> args,
                                   const Layout* return_layout,
                                   std::span<const LayoutPtr> arg_layouts) {
  CallPlan plan;
  if (default_abi && sizeof(void*) == 8 && std::endian::native == std::endian::little) {
    plan.fixed = direct::Select(result, args, return_layout, arg_layouts);
    if (!plan.fixed) {
      plan.frame.Prepare(result, args);
    }
  }
  return plan;
}

}  // namespace ctypes::abi
