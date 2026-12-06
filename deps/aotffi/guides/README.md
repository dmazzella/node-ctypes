---
title: Guides
children:
  - ./getting-started.md
  - ./types-and-layouts.md
  - ./calls.md
  - ./callbacks.md
  - ./abi-and-security.md
  - ./testing.md
---

# Guides

- [Getting started](getting-started.md) — CMake integration, build options, supported platforms and versioning
- [Types and layouts](types-and-layouts.md) — `TypeKind`, data models, `StructLayout`, `ArrayLayout`, packing and alignment
- [Forward calls](calls.md) — `ExecuteCall`, the `DirectCallFrame` fast path, variadic calls and scratch memory
- [Callbacks](callbacks.md) — static trampoline pool, `SlotHandle` lifetime, multithreading and error isolation
- [ABIs and security](abi-and-security.md) — frame layouts, platform calling conventions, cross-ABI classification and CFI hardening
- [Testing and coverage](testing.md) — standalone CTest suites, ABI matrix groups and native line coverage

See [README.md](../README.md) for minimal examples and [CHANGELOG.md](../CHANGELOG.md) for release notes.
