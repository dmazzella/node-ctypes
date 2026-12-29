cmake_minimum_required(VERSION 3.15 FATAL_ERROR)

project(ctypes)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
# C++20 standard (-std=c++20, /std:c++20), senza estensioni del compilatore.
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS TRUE)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

# ============================================================================
# Release optimization: LTO/IPO (cross-file inlining). Applied only in Release / RelWithDebInfo (default for cmake-js).
# ============================================================================

if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE
        "Release"
        CACHE STRING "" FORCE)
endif()

if(CMAKE_BUILD_TYPE STREQUAL "Release" OR CMAKE_BUILD_TYPE STREQUAL "RelWithDebInfo")
    include(CheckIPOSupported)
    check_ipo_supported(RESULT CTYPES_IPO_OK OUTPUT CTYPES_IPO_MSG)
    if(CTYPES_IPO_OK)
        set(CMAKE_INTERPROCEDURAL_OPTIMIZATION TRUE)
        message(STATUS "[ctypes] LTO/IPO enabled")
    else()
        message(STATUS "[ctypes] LTO/IPO not supported: ${CTYPES_IPO_MSG}")
    endif()
endif()

# ============================================================================
# Determina architettura (64-bit x64 / ARM64)
# ============================================================================

if(DEFINED FFI_ARCHITECTURE)
    if(FFI_ARCHITECTURE STREQUAL "aarch64" OR FFI_ARCHITECTURE STREQUAL "arm64")
        if(WIN32)
            set(FFI_ARCH "arm64")
        else()
            set(FFI_ARCH "aarch64")
        endif()
    elseif(FFI_ARCHITECTURE STREQUAL "x86_64" OR FFI_ARCHITECTURE STREQUAL "amd64")
        if(WIN32)
            set(FFI_ARCH "amd64")
        else()
            set(FFI_ARCH "x86_64")
        endif()
    endif()
endif()

if(NOT DEFINED FFI_ARCH)
    if(WIN32)
        if(CMAKE_VS_PLATFORM_NAME)
            if(CMAKE_VS_PLATFORM_NAME STREQUAL "ARM64")
                set(FFI_ARCH "arm64")
            elseif(CMAKE_VS_PLATFORM_NAME STREQUAL "x64")
                set(FFI_ARCH "amd64")
            endif()
        elseif(NODE_ARCH STREQUAL "arm64")
            set(FFI_ARCH "arm64")
        elseif(NODE_ARCH STREQUAL "x64")
            set(FFI_ARCH "amd64")
        elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "ARM64|aarch64")
            set(FFI_ARCH "arm64")
        elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "AMD64|x86_64")
            set(FFI_ARCH "amd64")
        endif()
    else()
        if(APPLE AND CMAKE_OSX_ARCHITECTURES)
            list(GET CMAKE_OSX_ARCHITECTURES 0 _OSX_ARCH)
            if(_OSX_ARCH STREQUAL "arm64")
                set(FFI_ARCH "aarch64")
            elseif(_OSX_ARCH STREQUAL "x86_64")
                set(FFI_ARCH "x86_64")
            endif()
        endif()
        if(NOT DEFINED FFI_ARCH)
            if(NODE_ARCH STREQUAL "arm64")
                set(FFI_ARCH "aarch64")
            elseif(NODE_ARCH STREQUAL "x64")
                set(FFI_ARCH "x86_64")
            elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "aarch64|arm64")
                set(FFI_ARCH "aarch64")
            elseif(CMAKE_SYSTEM_PROCESSOR MATCHES "x86_64|amd64")
                set(FFI_ARCH "x86_64")
            endif()
        endif()
    endif()
endif()

if(NOT DEFINED FFI_ARCH)
    message(FATAL_ERROR "[ctypes] Unsupported target architecture (expected 64-bit x64 or ARM64)")
endif()
message(STATUS "Target architecture: ${FFI_ARCH}")

# ============================================================================
# CRT ibrido su MSVC: vcruntime statico (/MT, come Node e cmake-js), Universal
# CRT dinamica (ucrtbase.dll, parte di Windows 10+). errno e lo stato del CRT
# sono quelli di ucrtbase, condivisi con le DLL che la usano, come in CPython
# (UCRT dinamica): use_errno vede l'errno scritto da ucrtbase.dll e dalle DLL
# compilate con /MD. Nessuna dipendenza dal redistributable di Visual C++
# (vcruntime140.dll). Con il CRT dinamico (/MD, il default di CMake) la UCRT è
# già ucrtbase.dll.
# ============================================================================

function(ctypes_use_shared_ucrt target)
    if(NOT MSVC)
        return()
    endif()
    get_target_property(_runtime ${target} MSVC_RUNTIME_LIBRARY)
    if(_runtime AND NOT _runtime MATCHES "DLL")
        target_link_options(${target} PRIVATE $<$<CONFIG:Debug>:/NODEFAULTLIB:libucrtd.lib>
                            $<$<NOT:$<CONFIG:Debug>>:/NODEFAULTLIB:libucrt.lib>)
        target_link_libraries(${target} PRIVATE $<$<CONFIG:Debug>:ucrtd.lib> $<$<NOT:$<CONFIG:Debug>>:ucrt.lib>)
    endif()
endfunction()

# ============================================================================
# Standalone AOT backend
# ============================================================================

set(_ctypes_default_capacity 4096)
if(DEFINED AOTFFI_MAX_CALLBACKS)
    if(DEFINED CTYPES_MAX_CALLBACKS AND NOT "${CTYPES_MAX_CALLBACKS}" STREQUAL "${AOTFFI_MAX_CALLBACKS}")
        # Le build precedenti forzavano una copia con HELPSTRING vuota nella cache.
        get_property(_alias_help CACHE AOTFFI_MAX_CALLBACKS PROPERTY HELPSTRING)
        if(NOT (DEFINED CACHE{aotffi_BINARY_DIR} AND DEFINED CACHE{AOTFFI_MAX_CALLBACKS} AND _alias_help STREQUAL ""))
            message(FATAL_ERROR "[ctypes] Conflicting callback capacity: CTYPES_MAX_CALLBACKS=${CTYPES_MAX_CALLBACKS} "
                                "vs AOTFFI_MAX_CALLBACKS=${AOTFFI_MAX_CALLBACKS}")
        endif()
    endif()
    set(_ctypes_default_capacity "${AOTFFI_MAX_CALLBACKS}")
    unset(AOTFFI_MAX_CALLBACKS CACHE)
endif()
set(CTYPES_MAX_CALLBACKS "${_ctypes_default_capacity}" CACHE STRING "Maximum number of simultaneous AOT callbacks")
set(AOTFFI_MAX_CALLBACKS "${CTYPES_MAX_CALLBACKS}")
if(DEFINED FFI_ARCHITECTURE)
    set(AOTFFI_ARCHITECTURE "${FFI_ARCHITECTURE}")
endif()
add_subdirectory(deps/aotffi)

# ============================================================================
# node-ctypes module
# ============================================================================

# node-addon-api
execute_process(
    COMMAND node -p "require('node-addon-api').include"
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}
    OUTPUT_VARIABLE NODE_ADDON_API_DIR
    OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
add_library(${PROJECT_NAME} SHARED ${CMAKE_JS_SRC})
target_sources(${PROJECT_NAME} PRIVATE
    src/runtime/addon.cc src/runtime/library.cc src/runtime/memory_ops.cc src/runtime/module.cc
    src/abi/call_plan.cc
    src/call/executor.cc src/call/function.cc src/call/function_async.cc src/call/function_marshal.cc
    src/call/signature.cc
    src/call/fast/fast_dispatch.cc src/call/fast/fast_funcptr.cc src/call/fast/fast_pointers.cc
    src/call/fast/fast_scalars.cc
    src/callback/callback.cc src/callback/callback_threadsafe.cc src/callback/closure_binding.cc
    src/types/array.cc src/types/layout.cc src/types/struct.cc src/types/types.cc)

set_target_properties(${PROJECT_NAME} PROPERTIES PREFIX "" SUFFIX ".node")
target_compile_features(${PROJECT_NAME} PRIVATE cxx_std_20)
# NODE_ADDON_API_CPP_EXCEPTIONS_ALL: anche un'eccezione C++ che non è un Napi::Error (es. std::runtime_error, std::bad_alloc)
# diventa un errore JS invece di terminare il processo.
# NODE_API_SWALLOW_UNTHROWABLE_EXCEPTIONS: durante la chiusura dell'environment
# (es. worker.terminate()) napi_throw fallisce; senza, node-addon-api solleva un
# Napi::Error vuoto fuori dal callback e il processo termina (std::terminate).
target_compile_definitions(
    ${PROJECT_NAME}
    PRIVATE NAPI_VERSION=10
            NAPI_CPP_EXCEPTIONS
            NODE_ADDON_API_CPP_EXCEPTIONS_ALL
            NODE_API_SWALLOW_UNTHROWABLE_EXCEPTIONS)

if(MSVC)
    target_compile_options(${PROJECT_NAME} PRIVATE $<$<COMPILE_LANGUAGE:CXX>:/W4 /permissive- /Zc:__cplusplus /guard:cf>)
    target_link_options(${PROJECT_NAME} PRIVATE /guard:cf)
else()
    target_compile_options(${PROJECT_NAME} PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-Wall -Wextra -pedantic-errors>)
    if(UNIX AND NOT APPLE)
        include(CheckCXXCompilerFlag)
        if(FFI_ARCH STREQUAL "x86_64")
            check_cxx_compiler_flag("-fcf-protection=branch" CTYPES_HAS_FCF_PROTECTION)
            if(CTYPES_HAS_FCF_PROTECTION)
                target_compile_options(${PROJECT_NAME} PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-fcf-protection=branch>)
                target_link_options(${PROJECT_NAME} PRIVATE "-fcf-protection=branch")
            endif()
        elseif(FFI_ARCH STREQUAL "aarch64")
            check_cxx_compiler_flag("-mbranch-protection=bti" CTYPES_HAS_BTI)
            if(CTYPES_HAS_BTI)
                # Applies at compile and link time, before explicit toolchain/configuration flags.
                string(PREPEND CMAKE_CXX_FLAGS "-mbranch-protection=bti ")
            endif()
        endif()
        if(CMAKE_SYSTEM_NAME STREQUAL "Linux")
            target_link_options(${PROJECT_NAME} PRIVATE "-Wl,-z,relro,-z,now,-z,nodelete")
        endif()
    endif()
endif()

if(NODE_ADDON_API_DIR)
    string(REGEX REPLACE "[\r\n\"]" "" NODE_ADDON_API_DIR "${NODE_ADDON_API_DIR}")
    # SYSTEM: header esterni, senza i loro warning (MSVC: /external:I + /external:W0).
    target_include_directories(${PROJECT_NAME} SYSTEM PRIVATE ${NODE_ADDON_API_DIR})
endif()

# Include directories
if(CMAKE_JS_INC)
    target_include_directories(${PROJECT_NAME} SYSTEM PRIVATE ${CMAKE_JS_INC})
endif()

# Project headers
target_include_directories(${PROJECT_NAME} PRIVATE ${CMAKE_SOURCE_DIR}/src)

# Link
target_link_libraries(${PROJECT_NAME} PRIVATE aotffi::aotffi)
if(CMAKE_JS_LIB)
    target_link_libraries(${PROJECT_NAME} PRIVATE ${CMAKE_JS_LIB})
endif()

if(MSVC)
    target_compile_options(${PROJECT_NAME} PRIVATE $<$<COMPILE_LANGUAGE:CXX>:/utf-8 /bigobj>)
    ctypes_use_shared_ucrt(${PROJECT_NAME})
    if(CMAKE_JS_NODELIB_DEF AND CMAKE_JS_NODELIB_TARGET)
        execute_process(COMMAND ${CMAKE_AR} /def:${CMAKE_JS_NODELIB_DEF} /out:${CMAKE_JS_NODELIB_TARGET}
                                ${CMAKE_STATIC_LINKER_FLAGS})
    endif()
endif()

# ============================================================================
# Test fixture (tests/fixtures): libreria C per i test, fuori dalla build normale (EXCLUDE_FROM_ALL). `npm run build:test-fixture`
# la compila in build/fixture/ctypes_test_fixture.{dll,dylib,so}.
# ============================================================================

add_library(ctypes_test_fixture SHARED EXCLUDE_FROM_ALL ${CMAKE_SOURCE_DIR}/tests/fixtures/ctypes_test_fixture.c)
set_target_properties(
    ctypes_test_fixture
    PROPERTIES PREFIX ""
               C_STANDARD 11
               C_STANDARD_REQUIRED ON
               C_VISIBILITY_PRESET hidden
               # $<1:...>: nessuna sottocartella per configurazione (generatori multi-config)
               LIBRARY_OUTPUT_DIRECTORY "$<1:${CMAKE_BINARY_DIR}/fixture>"
               RUNTIME_OUTPUT_DIRECTORY "$<1:${CMAKE_BINARY_DIR}/fixture>")
if(MSVC)
    # cmake-js passa /DELAYLOAD:NODE.EXE a tutte le librerie condivise: la fixture non importa nulla da node.exe (LNK4199).
    target_link_options(ctypes_test_fixture PRIVATE /IGNORE:4199)
else()
    find_package(Threads REQUIRED)
    target_link_libraries(ctypes_test_fixture PRIVATE Threads::Threads)
endif()
# Lo stesso errno di ucrtbase dell'addon e di CPython (test_use_errno).
ctypes_use_shared_ucrt(ctypes_test_fixture)

# ============================================================================
# Info
# ============================================================================

message(STATUS "")
message(STATUS "=== node-ctypes ===")
message(STATUS "  Platform: ${CMAKE_SYSTEM_NAME}")
message(STATUS "  Architecture: ${FFI_ARCH}")
message(STATUS "  FFI backend: aotffi")
message(STATUS "===================")
