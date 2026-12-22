#include "abi/call_plan.h"

#include "abi/call_fixed.h"

namespace ctypes::abi {

bool CallPlan::Prepare(aotffi::TypeDesc result, std::span<const aotffi::TypeDesc> args, size_t declared) {
  fixed = nullptr;
  if (declared > args.size()) {
    return false;
  }
  // Anche senza prefisso o su Windows gli extra dedotti non usano l'invoker fisso.
  if (declared == args.size() && std::endian::native == std::endian::little) {
    if (args.size() <= kMaxDirectArgs) {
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
    } else if (args.size() <= direct::kMaxHomogeneousInt32Args && result.struct_info == nullptr) {
      std::array<CType, direct::kMaxHomogeneousInt32Args> types;
      bool all_scalars = true;
      for (size_t i = 0; i < args.size(); ++i) {
        if (args[i].struct_info != nullptr) {
          all_scalars = false;
          break;
        }
        types[i] = static_cast<CType>(args[i].type);
      }
      if (all_scalars) {
        fixed = direct::SelectHomogeneousInt32(static_cast<CType>(result.type),
                                               std::span<const CType>(types).first(args.size()));
        if (fixed) {
          return true;
        }
      }
    }
  }
  const bool variadic = kVariadicExtras && declared != 0 && declared < args.size();
  return aotffi::ClassifyCall(result, args, variadic ? declared : args.size(), variadic, signature);
}

}  // namespace ctypes::abi
