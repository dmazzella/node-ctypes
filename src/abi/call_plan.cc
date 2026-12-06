#include "abi/call_plan.h"

#include "abi/call_fixed.h"

namespace ctypes::abi {

bool CallPlan::Prepare(aotffi::TypeDesc result, std::span<const aotffi::TypeDesc> args, size_t declared) {
  fixed = nullptr;
  if (declared > args.size()) {
    return false;
  }
  // Anche senza prefisso o su Windows gli extra dedotti non usano l'invoker fisso.
  if (declared == args.size() && args.size() <= kMaxDirectArgs && std::endian::native == std::endian::little) {
    std::array<CType, kMaxDirectArgs> types;
    std::array<const aotffi::StructLayout*, kMaxDirectArgs> layouts;
    for (size_t i = 0; i < args.size(); ++i) {
      types[i] = static_cast<CType>(args[i].type);
      layouts[i] = args[i].struct_info;
    }
    fixed = direct::Select(static_cast<CType>(result.type), std::span<const CType>(types).first(args.size()),
                           result.struct_info, std::span(std::as_const(layouts)).first(args.size()));
    if (fixed) {
      return true;
    }
  }
  const bool variadic = kVariadicExtras && declared != 0 && declared < args.size();
  return aotffi::ClassifyCall(result, args, variadic ? declared : args.size(), variadic, signature);
}

}  // namespace ctypes::abi
