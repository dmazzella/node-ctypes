enable_language(C)

find_package(Threads REQUIRED)

add_library(aotffi_c_fixture STATIC "${CMAKE_CURRENT_SOURCE_DIR}/c_fixture.c")
set_target_properties(
    aotffi_c_fixture
    PROPERTIES POSITION_INDEPENDENT_CODE ON
               C_STANDARD 11
               C_STANDARD_REQUIRED ON
               C_EXTENSIONS OFF)
if(MSVC)
    target_compile_options(aotffi_c_fixture PRIVATE /W4 /utf-8)
else()
    target_compile_options(aotffi_c_fixture PRIVATE -Wall -Wextra)
endif()

function(aotffi_add_test target_name source_file)
    add_executable(${target_name} "${CMAKE_CURRENT_SOURCE_DIR}/${source_file}")
    # Intentionally omit CXX_STANDARD on test targets so CMake must propagate
    # PUBLIC cxx_std_20 directly from aotffi::aotffi.
    set_target_properties(${target_name} PROPERTIES CXX_EXTENSIONS OFF)
    target_link_libraries(${target_name} PRIVATE aotffi::aotffi aotffi_c_fixture Threads::Threads)
    if(MSVC)
        target_compile_options(${target_name} PRIVATE /W4 /permissive- /Zc:__cplusplus /utf-8)
    else()
        target_compile_options(${target_name} PRIVATE -Wall -Wextra -pedantic-errors)
    endif()
    add_test(NAME ${target_name} COMMAND ${target_name})
endfunction()

aotffi_add_test(aotffi_test_classify test_classify.cc)
aotffi_add_test(aotffi_test_calls test_calls.cc)
aotffi_add_test(aotffi_test_callbacks test_callbacks.cc)

# Consumer target without any CXX_STANDARD property, hardened with /guard:cf on MSVC.
add_executable(aotffi_test_cfg_consumer "${CMAKE_CURRENT_SOURCE_DIR}/test_cfg_consumer.cc")
target_link_libraries(aotffi_test_cfg_consumer PRIVATE aotffi::aotffi)
if(MSVC)
    target_compile_options(aotffi_test_cfg_consumer PRIVATE /W4 /permissive- /Zc:__cplusplus /utf-8 /guard:cf)
    target_link_options(aotffi_test_cfg_consumer PRIVATE /guard:cf)
else()
    target_compile_options(aotffi_test_cfg_consumer PRIVATE -Wall -Wextra -pedantic-errors)
endif()
add_test(NAME aotffi_test_cfg_consumer COMMAND aotffi_test_cfg_consumer)
