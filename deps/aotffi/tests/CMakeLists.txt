enable_language(C)

find_package(Threads REQUIRED)

add_library(aotffi_c_fixture STATIC c_fixture.c matrix_fixture.c)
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
    add_executable(${target_name} ${source_file} test_runner.cc)
    # Intentionally omit CXX_STANDARD on test targets so CMake must propagate
    # PUBLIC cxx_std_20 directly from aotffi::aotffi.
    set_target_properties(${target_name} PROPERTIES CXX_EXTENSIONS OFF)
    target_link_libraries(${target_name} PRIVATE aotffi::aotffi)
    if(MSVC)
        target_compile_options(${target_name} PRIVATE /W4 /permissive- /Zc:__cplusplus /utf-8)
    else()
        target_compile_options(${target_name} PRIVATE -Wall -Wextra -pedantic-errors)
    endif()
    if(ARGN)
        foreach(group IN LISTS ARGN)
            add_test(NAME ${target_name}.${group} COMMAND ${target_name} ${group})
        endforeach()
    else()
        add_test(NAME ${target_name} COMMAND ${target_name})
    endif()
endfunction()

aotffi_add_test(aotffi_test_classify test_classify.cc)
aotffi_add_test(aotffi_test_calls test_calls.cc)
target_link_libraries(aotffi_test_calls PRIVATE aotffi_c_fixture)
aotffi_add_test(aotffi_test_callbacks test_callbacks.cc)
target_link_libraries(aotffi_test_callbacks PRIVATE aotffi_c_fixture Threads::Threads)
if(CMAKE_SYSTEM_NAME STREQUAL "Linux" AND CMAKE_CXX_COMPILER_ID MATCHES "^(GNU|Clang)$")
    target_compile_definitions(aotffi_test_callbacks PRIVATE AOTFFI_TEST_WRAP_NEW=1)
    target_link_options(aotffi_test_callbacks PRIVATE "LINKER:--wrap=_Znwm" "LINKER:--wrap=_ZnwmSt11align_val_tRKSt9nothrow_t")
endif()
aotffi_add_test(aotffi_test_matrix test_abi_matrix.cc scalar fixed bytes hfa mixed layout variadic var-aggregates plans lifetime)
target_link_libraries(aotffi_test_matrix PRIVATE aotffi_c_fixture Threads::Threads)
set_tests_properties(aotffi_test_matrix.lifetime PROPERTIES TIMEOUT 60)

# Keep the consumer independent of fixtures and test-only link dependencies.
aotffi_add_test(aotffi_test_cfg_consumer test_cfg_consumer.cc)
target_compile_definitions(aotffi_test_cfg_consumer PRIVATE "AOTFFI_EXPECTED_VERSION=\"$<TARGET_PROPERTY:aotffi::aotffi,VERSION>\"")
if(MSVC)
    target_compile_options(aotffi_test_cfg_consumer PRIVATE /guard:cf)
    target_link_options(aotffi_test_cfg_consumer PRIVATE /guard:cf)
endif()
