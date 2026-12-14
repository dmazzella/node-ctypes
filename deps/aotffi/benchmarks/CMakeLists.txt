if(NOT TARGET aotffi_c_fixture)
    enable_language(C)
    add_library(aotffi_bench_c_fixture STATIC ../tests/c_fixture.c ../tests/matrix_fixture.c)
    set_target_properties(
        aotffi_bench_c_fixture
        PROPERTIES POSITION_INDEPENDENT_CODE ON
                   C_STANDARD 11
                   C_STANDARD_REQUIRED ON
                   C_EXTENSIONS OFF)
    if(MSVC)
        target_compile_options(aotffi_bench_c_fixture PRIVATE /W4 /utf-8)
    else()
        target_compile_options(aotffi_bench_c_fixture PRIVATE -Wall -Wextra)
    endif()
    set(_AOTFFI_BENCH_FIXTURE aotffi_bench_c_fixture)
else()
    set(_AOTFFI_BENCH_FIXTURE aotffi_c_fixture)
endif()

add_executable(aotffi_bench bench_aotffi.cc)
set_target_properties(aotffi_bench PROPERTIES CXX_EXTENSIONS OFF)
target_include_directories(aotffi_bench PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/../tests")
target_link_libraries(aotffi_bench PRIVATE aotffi::aotffi ${_AOTFFI_BENCH_FIXTURE})
if(MSVC)
    target_compile_options(aotffi_bench PRIVATE /W4 /permissive- /Zc:__cplusplus /utf-8)
else()
    target_compile_options(aotffi_bench PRIVATE -Wall -Wextra -pedantic-errors)
endif()
