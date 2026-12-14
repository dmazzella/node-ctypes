cmake_minimum_required(VERSION 3.15 FATAL_ERROR)

project(aotffi VERSION 0.2.0 LANGUAGES CXX)

if(CMAKE_CURRENT_SOURCE_DIR STREQUAL CMAKE_SOURCE_DIR)
    set(AOTFFI_IS_TOP_LEVEL TRUE)
    if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
        set(CMAKE_BUILD_TYPE "Release" CACHE STRING "Build type" FORCE)
    endif()
else()
    set(AOTFFI_IS_TOP_LEVEL FALSE)
endif()

if(NOT DEFINED AOTFFI_MAX_CALLBACKS)
    set(AOTFFI_MAX_CALLBACKS 4096)
endif()
if(AOTFFI_IS_TOP_LEVEL)
    set(AOTFFI_MAX_CALLBACKS "${AOTFFI_MAX_CALLBACKS}" CACHE STRING "Maximum number of simultaneous static AOT callback slots (1..65535)")
endif()
if(NOT AOTFFI_MAX_CALLBACKS MATCHES "^[0-9]+$"
   OR AOTFFI_MAX_CALLBACKS LESS 1
   OR AOTFFI_MAX_CALLBACKS GREATER 65535)
    message(FATAL_ERROR "[aotffi] AOTFFI_MAX_CALLBACKS must be an integer in 1..65535 (got '${AOTFFI_MAX_CALLBACKS}')")
endif()

# ============================================================================
# Target architecture detection (64-bit x86-64 / ARM64)
# ============================================================================

if(CMAKE_CXX_BYTE_ORDER STREQUAL "BIG_ENDIAN")
    message(FATAL_ERROR "[aotffi] Call and callback frames require a little-endian target")
endif()

unset(_AOTFFI_ARCH)
set(_AOTFFI_ARCH_HINT "${AOTFFI_ARCHITECTURE}")
if(NOT _AOTFFI_ARCH_HINT AND DEFINED FFI_ARCHITECTURE)
    set(_AOTFFI_ARCH_HINT "${FFI_ARCHITECTURE}")
endif()

if(_AOTFFI_ARCH_HINT)
    if(_AOTFFI_ARCH_HINT STREQUAL "aarch64" OR _AOTFFI_ARCH_HINT STREQUAL "arm64")
        if(WIN32)
            set(_AOTFFI_ARCH "arm64")
        else()
            set(_AOTFFI_ARCH "aarch64")
        endif()
    elseif(_AOTFFI_ARCH_HINT STREQUAL "x86_64" OR _AOTFFI_ARCH_HINT STREQUAL "amd64")
        if(WIN32)
            set(_AOTFFI_ARCH "amd64")
        else()
            set(_AOTFFI_ARCH "x86_64")
        endif()
    else()
        message(FATAL_ERROR "[aotffi] Unsupported architecture override '${_AOTFFI_ARCH_HINT}' (expected little-endian x64 or ARM64)")
    endif()
endif()

if(NOT DEFINED _AOTFFI_ARCH)
    if(WIN32)
        if(CMAKE_VS_PLATFORM_NAME STREQUAL "ARM64")
            set(_AOTFFI_ARCH "arm64")
        elseif(CMAKE_VS_PLATFORM_NAME STREQUAL "x64")
            set(_AOTFFI_ARCH "amd64")
        elseif(NODE_ARCH STREQUAL "arm64")
            set(_AOTFFI_ARCH "arm64")
        elseif(NODE_ARCH STREQUAL "x64")
            set(_AOTFFI_ARCH "amd64")
        elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "ARM64|aarch64")
            set(_AOTFFI_ARCH "arm64")
        elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "AMD64|x86_64")
            set(_AOTFFI_ARCH "amd64")
        endif()
    else()
        if(APPLE AND CMAKE_OSX_ARCHITECTURES)
            list(GET CMAKE_OSX_ARCHITECTURES 0 _AOTFFI_OSX_ARCH)
            if(_AOTFFI_OSX_ARCH STREQUAL "arm64")
                set(_AOTFFI_ARCH "aarch64")
            elseif(_AOTFFI_OSX_ARCH STREQUAL "x86_64")
                set(_AOTFFI_ARCH "x86_64")
            endif()
        endif()
        if(NOT DEFINED _AOTFFI_ARCH)
            if(NODE_ARCH STREQUAL "arm64")
                set(_AOTFFI_ARCH "aarch64")
            elseif(NODE_ARCH STREQUAL "x64")
                set(_AOTFFI_ARCH "x86_64")
            elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "aarch64|arm64")
                set(_AOTFFI_ARCH "aarch64")
            elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "x86_64|amd64")
                set(_AOTFFI_ARCH "x86_64")
            endif()
        endif()
    endif()
endif()

if(NOT DEFINED _AOTFFI_ARCH)
    message(FATAL_ERROR "[aotffi] Unsupported target architecture (expected 64-bit x64 or ARM64)")
endif()

# ============================================================================
# Platform AOT assembly selection
# ============================================================================

set(AOTFFI_ASM_SOURCES "")
if(WIN32 AND MSVC)
    if(_AOTFFI_ARCH STREQUAL "amd64")
        enable_language(ASM_MASM)
        list(APPEND AOTFFI_ASM_SOURCES "${CMAKE_CURRENT_SOURCE_DIR}/src/asm/aot_win64.asm")
    elseif(_AOTFFI_ARCH STREQUAL "arm64")
        if(CMAKE_VERSION VERSION_LESS 3.26)
            message(FATAL_ERROR "[aotffi] Windows ARM64 requires CMake 3.26 or later for ASM_MARMASM")
        endif()
        enable_language(ASM_MARMASM)
        list(APPEND AOTFFI_ASM_SOURCES "${CMAKE_CURRENT_SOURCE_DIR}/src/asm/aot_win_arm64.asm")
    else()
        message(FATAL_ERROR "[aotffi] Unsupported Windows AOT architecture: ${_AOTFFI_ARCH}")
    endif()
elseif(WIN32)
    message(FATAL_ERROR "[aotffi] Windows requires an MSVC-compatible toolchain; MinGW is not supported")
else()
    enable_language(ASM)
    if(_AOTFFI_ARCH STREQUAL "amd64" OR _AOTFFI_ARCH STREQUAL "x86_64")
        list(APPEND AOTFFI_ASM_SOURCES "${CMAKE_CURRENT_SOURCE_DIR}/src/asm/aot_sysv_x64.S")
    elseif(_AOTFFI_ARCH STREQUAL "arm64" OR _AOTFFI_ARCH STREQUAL "aarch64")
        list(APPEND AOTFFI_ASM_SOURCES "${CMAKE_CURRENT_SOURCE_DIR}/src/asm/aot_aarch64_posix.S")
    else()
        message(FATAL_ERROR "[aotffi] Unsupported POSIX AOT architecture: ${_AOTFFI_ARCH}")
    endif()
endif()

# ============================================================================
# Windows CFG callback stub tables (generated at configure time for 1..65535)
# ============================================================================

set(_AOTFFI_GEN_DIR "${CMAKE_CURRENT_BINARY_DIR}/generated")
if(WIN32 AND MSVC)
    file(MAKE_DIRECTORY "${_AOTFFI_GEN_DIR}")
    math(EXPR _AOTFFI_LAST_CB "${AOTFFI_MAX_CALLBACKS} - 1")

    set(_CXX_DECL_PART "extern \"C\" {\n")
    set(_CXX_PTR_PART "")
    foreach(_IDX RANGE 0 ${_AOTFFI_LAST_CB})
        string(APPEND _CXX_DECL_PART "void aotffi_cb_stub_${_IDX}() noexcept;\n")
        string(APPEND _CXX_PTR_PART "  &aotffi_cb_stub_${_IDX},\n")
    endforeach()
    set(_CXX_INC_CONTENT
        "${_CXX_DECL_PART}}  // extern \"C\"\n\nnamespace aotffi::detail {\nusing RawStubFn = void (*)() noexcept;\ninline constexpr RawStubFn kWinCfgCallbackStubs[${AOTFFI_MAX_CALLBACKS}] = {\n${_CXX_PTR_PART}};\n}  // namespace aotffi::detail\n")
    file(WRITE "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_cxx.inc.tmp" "${_CXX_INC_CONTENT}")
    execute_process(COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                            "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_cxx.inc.tmp"
                            "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_cxx.inc")
    file(REMOVE "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_cxx.inc.tmp")

    if(_AOTFFI_ARCH STREQUAL "amd64")
        set(_WIN64_INC_CONTENT "")
        foreach(_IDX RANGE 0 ${_AOTFFI_LAST_CB})
            string(APPEND _WIN64_INC_CONTENT "EmitCbStub ${_IDX}\n")
        endforeach()
        file(WRITE "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_win64.inc.tmp" "${_WIN64_INC_CONTENT}")
        execute_process(COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                                "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_win64.inc.tmp"
                                "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_win64.inc")
        file(REMOVE "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_win64.inc.tmp")
    elseif(_AOTFFI_ARCH STREQUAL "arm64")
        set(_ARM64_EXP_PART "")
        set(_ARM64_PROC_PART "    ALIGN 16\naotffi_cb_table\n")
        foreach(_IDX RANGE 0 ${_AOTFFI_LAST_CB})
            string(APPEND _ARM64_EXP_PART "    EXPORT aotffi_cb_stub_${_IDX}\n")
            string(APPEND _ARM64_PROC_PART "aotffi_cb_stub_${_IDX} PROC\n    CB_STUB ${_IDX}\n    ENDP\n")
        endforeach()
        set(_ARM64_INC_CONTENT "${_ARM64_EXP_PART}\n${_ARM64_PROC_PART}")
        file(WRITE "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_arm64.inc.tmp" "${_ARM64_INC_CONTENT}")
        execute_process(COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                                "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_arm64.inc.tmp"
                                "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_arm64.inc")
        file(REMOVE "${_AOTFFI_GEN_DIR}/aotffi_cb_stubs_arm64.inc.tmp")
    endif()
endif()

# ============================================================================
# Static library target: aotffi (aotffi::aotffi)
# ============================================================================

add_library(
    aotffi STATIC
    "${CMAKE_CURRENT_SOURCE_DIR}/src/classify.cc"
    "${CMAKE_CURRENT_SOURCE_DIR}/src/callback.cc"
    "${CMAKE_CURRENT_SOURCE_DIR}/src/version.cc"
    ${AOTFFI_ASM_SOURCES})
add_library(aotffi::aotffi ALIAS aotffi)

set_source_files_properties(src/version.cc PROPERTIES COMPILE_DEFINITIONS "AOTFFI_VERSION_STRING=\"${PROJECT_VERSION}\"")
target_compile_features(aotffi PUBLIC cxx_std_20)

set_target_properties(
    aotffi
    PROPERTIES VERSION "${PROJECT_VERSION}"
               POSITION_INDEPENDENT_CODE ON
               CXX_VISIBILITY_PRESET hidden
               VISIBILITY_INLINES_HIDDEN ON
               CXX_STANDARD 20
               CXX_STANDARD_REQUIRED ON
               CXX_EXTENSIONS OFF)

include(GNUInstallDirs)

target_include_directories(
    aotffi
    PUBLIC "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>"
           "$<INSTALL_INTERFACE:${CMAKE_INSTALL_INCLUDEDIR}>")

if(WIN32 AND MSVC)
    target_include_directories(aotffi PRIVATE "${_AOTFFI_GEN_DIR}")
endif()

target_compile_definitions(
    aotffi
    PUBLIC $<$<NOT:$<COMPILE_LANGUAGE:ASM_MARMASM>>:AOTFFI_MAX_CALLBACKS=${AOTFFI_MAX_CALLBACKS}>)

if(MSVC)
    # Compile C++ translation units with /guard:cf so .gfids$y entries for all
    # callback stubs and aotffi_call are always present when linked into a CFG binary.
    target_compile_options(aotffi PRIVATE $<$<COMPILE_LANGUAGE:CXX>:/W4 /permissive- /Zc:__cplusplus /utf-8 /guard:cf>)
else()
    target_compile_options(aotffi PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-Wall -Wextra -pedantic-errors>)
    if(UNIX AND NOT APPLE)
        include(CheckCXXCompilerFlag)
        if(_AOTFFI_ARCH STREQUAL "x86_64" OR _AOTFFI_ARCH STREQUAL "amd64")
            check_cxx_compiler_flag("-fcf-protection=branch" AOTFFI_HAS_FCF_PROTECTION)
            if(AOTFFI_HAS_FCF_PROTECTION)
                target_compile_options(aotffi PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-fcf-protection=branch>)
            endif()
        elseif(_AOTFFI_ARCH STREQUAL "aarch64" OR _AOTFFI_ARCH STREQUAL "arm64")
            check_cxx_compiler_flag("-mbranch-protection=bti" AOTFFI_HAS_BTI)
            if(AOTFFI_HAS_BTI)
                # Default only: an explicit toolchain/configuration policy (e.g. bti+gcs) wins.
                string(PREPEND CMAKE_CXX_FLAGS "-mbranch-protection=bti ")
            endif()
        endif()
    endif()
endif()

# ============================================================================
# Optional CMake package install rules (enabled when top-level or via -DAOTFFI_INSTALL=ON)
# ============================================================================

option(AOTFFI_INSTALL "Generate CMake install rules for aotffi" ${AOTFFI_IS_TOP_LEVEL})
if(AOTFFI_INSTALL)
    include(CMakePackageConfigHelpers)

    install(TARGETS aotffi
            EXPORT aotffiTargets
            ARCHIVE DESTINATION "${CMAKE_INSTALL_LIBDIR}"
            LIBRARY DESTINATION "${CMAKE_INSTALL_LIBDIR}"
            RUNTIME DESTINATION "${CMAKE_INSTALL_BINDIR}")
    install(DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/include/aotffi"
            DESTINATION "${CMAKE_INSTALL_INCLUDEDIR}")
    install(EXPORT aotffiTargets
            FILE aotffiTargets.cmake
            NAMESPACE aotffi::
            DESTINATION "${CMAKE_INSTALL_LIBDIR}/cmake/aotffi")

    configure_package_config_file(
        "${CMAKE_CURRENT_SOURCE_DIR}/cmake/aotffiConfig.cmake.in"
        "${CMAKE_CURRENT_BINARY_DIR}/aotffiConfig.cmake"
        INSTALL_DESTINATION "${CMAKE_INSTALL_LIBDIR}/cmake/aotffi")
    write_basic_package_version_file(
        "${CMAKE_CURRENT_BINARY_DIR}/aotffiConfigVersion.cmake"
        VERSION "${PROJECT_VERSION}"
        COMPATIBILITY SameMinorVersion)
    install(FILES
            "${CMAKE_CURRENT_BINARY_DIR}/aotffiConfig.cmake"
            "${CMAKE_CURRENT_BINARY_DIR}/aotffiConfigVersion.cmake"
            DESTINATION "${CMAKE_INSTALL_LIBDIR}/cmake/aotffi")

    set(_aotffi_pc "${CMAKE_CURRENT_BINARY_DIR}/aotffi.pc")
    set(_aotffi_pc_output "${_aotffi_pc}")
    if(IS_ABSOLUTE "${CMAKE_INSTALL_LIBDIR}")
        # A fixed libdir cannot locate headers moved by cmake --install --prefix.
        set(AOTFFI_PC_PREFIX "@AOTFFI_PC_INSTALL_PREFIX@")
        set(_aotffi_pc_output "${_aotffi_pc}.in")
        install(CODE [[string(REPLACE " " "\\ " AOTFFI_PC_INSTALL_PREFIX "${CMAKE_INSTALL_PREFIX}")]])
        install(CODE "configure_file([[${_aotffi_pc_output}]] [[${_aotffi_pc}]] @ONLY)")
    else()
        file(RELATIVE_PATH _aotffi_pc_to_prefix "${CMAKE_INSTALL_PREFIX}/${CMAKE_INSTALL_LIBDIR}/pkgconfig"
                           "${CMAKE_INSTALL_PREFIX}")
        string(REGEX REPLACE "/$" "" _aotffi_pc_to_prefix "${_aotffi_pc_to_prefix}")
        set(AOTFFI_PC_PREFIX "\${pcfiledir}/${_aotffi_pc_to_prefix}")
    endif()
    if(IS_ABSOLUTE "${CMAKE_INSTALL_INCLUDEDIR}")
        set(AOTFFI_PC_INCLUDEDIR "${CMAKE_INSTALL_INCLUDEDIR}")
    else()
        set(AOTFFI_PC_INCLUDEDIR "\${prefix}/${CMAKE_INSTALL_INCLUDEDIR}")
    endif()
    string(REPLACE " " "\\ " AOTFFI_PC_INCLUDEDIR "${AOTFFI_PC_INCLUDEDIR}")
    configure_file(
        "${CMAKE_CURRENT_SOURCE_DIR}/cmake/aotffi.pc.in"
        "${_aotffi_pc_output}"
        @ONLY)
    install(FILES "${_aotffi_pc}"
            DESTINATION "${CMAKE_INSTALL_LIBDIR}/pkgconfig")
endif()

# ============================================================================
# Standalone test suite (enabled automatically when top-level or via -DAOTFFI_BUILD_TESTS=ON)
# ============================================================================

option(AOTFFI_BUILD_TESTS "Build the aotffi standalone CTest suite" ${AOTFFI_IS_TOP_LEVEL})
if(AOTFFI_BUILD_TESTS)
    enable_testing()
    add_subdirectory(tests)
endif()

option(AOTFFI_BUILD_BENCHMARKS "Build optional native C++ aotffi microbenchmarks" OFF)
if(AOTFFI_BUILD_BENCHMARKS)
    add_subdirectory(benchmarks)
endif()
