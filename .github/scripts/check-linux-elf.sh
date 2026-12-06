#!/bin/sh
# Inspect final linked addons, not the assembly objects or linker flags.
set -eu
export LC_ALL=C
for addon do
  segments=$(readelf --wide --program-headers "$addon")
  dynamic=$(readelf --wide --dynamic "$addon")
  symbols=$(readelf --wide --dyn-syms --demangle "$addon")
  if printf '%s\n' "$symbols" | grep -Eq '[[:space:]](aotffi_(call|cb_dispatch|cb_table)(@[^ ]*)?$|aotffi::(AllocateCallbackSlot|ActivateCallbackSlot|ClassifyCall|ClassifyCallback|SlotHandle::(adopt|reset|code_ptr))\()'; then
    echo "$addon: an internal aotffi symbol is dynamically visible" >&2
    exit 1
  fi
  notes=$(readelf --wide --notes "$addon")
  printf '%s\n' "$segments" | grep -Eq 'GNU_STACK .* RW ' &&
    printf '%s\n' "$segments" | grep -q 'GNU_RELRO' &&
    printf '%s\n' "$dynamic" | grep -Eq 'BIND_NOW|\(FLAGS_1\).*Flags:.* NOW' || {
      echo "$addon: expected non-executable stack, GNU_RELRO and immediate binding" >&2
      exit 1
    }
  printf '%s: non-executable stack, full RELRO; ' "$addon"
  if printf '%s\n' "$notes" | grep -Eq 'AArch64 feature:.*\bBTI\b|x86 feature:.*\bIBT\b'; then
    printf '%s\n' "$notes" | grep -E 'AArch64 feature:|x86 feature:'
  else
    echo 'no final BTI/IBT property (not claimed)'
  fi
done
