"""
Test Windows API - Platform Specific
Tests Windows-specific functions, types, and calling conventions
"""

import unittest
import sys
import os
import ctypes as c

from ctypes import (
    Structure, c_uint16, sizeof, byref, create_unicode_buffer,
    POINTER, c_void_p, c_size_t, c_int32
)
from ctypes.wintypes import DWORD, WORD, LPCWSTR, LPWSTR, HMODULE, HANDLE, BOOL

@unittest.skipUnless(sys.platform == 'win32', "Windows only")
class TestWindowsAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.kernel32 = c.WinDLL('kernel32')
        cls.user32 = c.WinDLL('user32')
    
    def test_get_set_last_error(self):
        """Test GetLastError / SetLastError"""
        c.set_last_error(0)
        self.assertEqual(c.get_last_error(), 0)
        
        c.set_last_error(123)
        self.assertEqual(c.get_last_error(), 123)
        
        c.set_last_error(5)
        self.assertEqual(c.get_last_error(), 5)

    def test_last_error_is_a_signed_c_int(self):
        old = c.set_last_error(-2147024891)
        try:
            self.assertEqual(c.get_last_error(), -2147024891)
            self.assertEqual(c.set_last_error(-(2**31)), -2147024891)
            for value in (0x80070005, 2**31, -(2**31) - 1, 2**64):
                with self.assertRaisesRegex(OverflowError, "^Python int too large to convert to C long$"):
                    c.set_last_error(value)
            self.assertEqual(c.get_last_error(), -(2**31))
            with self.assertRaisesRegex(TypeError, "^'float' object cannot be interpreted as an integer$"):
                c.set_last_error(1.5)
            with self.assertRaisesRegex(TypeError, "^'NoneType' object cannot be interpreted as an integer$"):
                c.set_last_error(None)
        finally:
            c.set_last_error(old)

    def test_native_get_set_last_error(self):
        set_error = self.kernel32.SetLastError
        set_error.argtypes = [c.c_uint32]
        set_error.restype = None
        get_error = self.kernel32.GetLastError
        get_error.argtypes = []
        get_error.restype = c.c_uint32
        for value in [126, 123, 0xdeadbeef, 0]:
            set_error(value)
            self.assertEqual(get_error(), value)
    
    def test_get_module_handle(self):
        """Test GetModuleHandleW"""
        GetModuleHandleW = self.kernel32.GetModuleHandleW
        GetModuleHandleW.argtypes = [LPCWSTR]
        GetModuleHandleW.restype = HMODULE
        
        handle = GetModuleHandleW('kernel32.dll')
        self.assertIsNotNone(handle)
        self.assertNotEqual(handle, 0, 'Module handle should not be null')
    
    def test_get_module_handle_nonexistent(self):
        """Test GetModuleHandleW for non-existent module"""
        GetModuleHandleW = self.kernel32.GetModuleHandleW
        GetModuleHandleW.argtypes = [LPCWSTR]
        GetModuleHandleW.restype = HMODULE
        # Clear any errcheck from global scope
        if hasattr(GetModuleHandleW, 'errcheck'):
            del GetModuleHandleW.errcheck
        
        handle = GetModuleHandleW('NonExistentModule99999.dll')
        self.assertIsNone(handle, 'Should return None for non-existent module')
    
    def test_get_current_process_id(self):
        """Test GetCurrentProcessId"""
        GetCurrentProcessId = self.kernel32.GetCurrentProcessId
        GetCurrentProcessId.argtypes = []
        GetCurrentProcessId.restype = DWORD
        
        pid = GetCurrentProcessId()
        self.assertGreater(pid, 0, 'Process ID should be positive')
        self.assertEqual(pid, os.getpid())
    
    def test_get_current_thread_id(self):
        """Test GetCurrentThreadId"""
        GetCurrentThreadId = self.kernel32.GetCurrentThreadId
        GetCurrentThreadId.argtypes = []
        GetCurrentThreadId.restype = DWORD
        
        tid = GetCurrentThreadId()
        self.assertGreater(tid, 0, 'Thread ID should be positive')
    
    def test_get_tick_count(self):
        """Test GetTickCount"""
        GetTickCount = self.kernel32.GetTickCount
        GetTickCount.argtypes = []
        GetTickCount.restype = DWORD
        
        tick1 = GetTickCount()
        self.assertGreater(tick1, 0, 'Tick count should be positive')
        
        # Wait a bit
        import time
        time.sleep(0.05)
        
        tick2 = GetTickCount()
        self.assertGreaterEqual(tick2, tick1, 'Tick count should increase')
    
    def test_systemtime_structure(self):
        """Test SYSTEMTIME structure with GetLocalTime"""
        class SYSTEMTIME(Structure):
            _fields_ = [
                ("wYear", WORD),
                ("wMonth", WORD),
                ("wDayOfWeek", WORD),
                ("wDay", WORD),
                ("wHour", WORD),
                ("wMinute", WORD),
                ("wSecond", WORD),
                ("wMilliseconds", WORD)
            ]
        
        GetLocalTime = self.kernel32.GetLocalTime
        GetLocalTime.argtypes = [POINTER(SYSTEMTIME)]
        GetLocalTime.restype = None
        
        st = SYSTEMTIME()
        GetLocalTime(byref(st))
        
        self.assertGreaterEqual(st.wYear, 2020, 'Year should be reasonable')
        self.assertGreaterEqual(st.wMonth, 1)
        self.assertLessEqual(st.wMonth, 12, 'Month should be 1-12')
        self.assertGreaterEqual(st.wDay, 1)
        self.assertLessEqual(st.wDay, 31, 'Day should be 1-31')
        self.assertGreaterEqual(st.wHour, 0)
        self.assertLess(st.wHour, 24, 'Hour should be 0-23')
        self.assertGreaterEqual(st.wMinute, 0)
        self.assertLess(st.wMinute, 60, 'Minute should be 0-59')
        self.assertGreaterEqual(st.wSecond, 0)
        self.assertLess(st.wSecond, 60, 'Second should be 0-59')
    
    def test_virtual_alloc_free(self):
        """Test VirtualAlloc/VirtualFree"""
        VirtualAlloc = self.kernel32.VirtualAlloc
        VirtualAlloc.argtypes = [c_void_p, c_size_t, DWORD, DWORD]
        VirtualAlloc.restype = c_void_p
        
        VirtualFree = self.kernel32.VirtualFree
        VirtualFree.argtypes = [c_void_p, c_size_t, DWORD]
        VirtualFree.restype = c_int32
        
        MEM_COMMIT = 0x1000
        MEM_RESERVE = 0x2000
        MEM_RELEASE = 0x8000
        PAGE_READWRITE = 0x04
        
        ptr = VirtualAlloc(None, 4096, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE)
        self.assertIsNotNone(ptr)
        self.assertNotEqual(ptr, 0, 'VirtualAlloc should succeed')
        
        result = VirtualFree(ptr, 0, MEM_RELEASE)
        self.assertNotEqual(result, 0, 'VirtualFree should succeed')
    
    def test_wide_strings(self):
        """Test wide string parameters"""
        GetEnvironmentVariableW = self.kernel32.GetEnvironmentVariableW
        GetEnvironmentVariableW.argtypes = [LPCWSTR, LPWSTR, DWORD]
        GetEnvironmentVariableW.restype = DWORD
        
        buf = create_unicode_buffer(1024)
        length = GetEnvironmentVariableW('TEMP', buf, 1024)
        
        self.assertGreater(length, 0, 'Should find TEMP environment variable')
        self.assertGreater(len(buf.value), 0, 'TEMP should not be empty')
        self.assertIn('\\', buf.value, 'TEMP should contain backslashes')
        self.assertEqual(c.wstring_at(buf), buf.value)

    def test_message_box_definition(self):
        function = self.user32.MessageBoxW
        function.argtypes = [c_void_p, LPCWSTR, LPCWSTR, c.c_uint32]
        function.restype = c_int32
        self.assertTrue(callable(function))
    
    def test_get_computer_name(self):
        """Test GetComputerNameW"""
        GetComputerNameW = self.kernel32.GetComputerNameW
        GetComputerNameW.argtypes = [LPWSTR, POINTER(DWORD)]
        GetComputerNameW.restype = BOOL
        
        buf = create_unicode_buffer(256)
        size = DWORD(256)
        
        result = GetComputerNameW(buf, byref(size))
        self.assertNotEqual(result, 0, 'GetComputerNameW should succeed')
        self.assertGreater(len(buf.value), 0, 'Computer name should not be empty')
        self.assertEqual(c.wstring_at(buf), buf.value)
    
    def test_errcheck_with_windows_api(self):
        """Test errcheck with Windows API"""
        GetModuleHandleW = self.kernel32.GetModuleHandleW
        GetModuleHandleW.argtypes = [LPCWSTR]
        GetModuleHandleW.restype = HMODULE
        
        errcheck_called = []
        
        def check_handle(result, func, args):
            errcheck_called.append(True)
            if result is None or result == 0:
                raise c.WinError(c.get_last_error())
            return result
        
        GetModuleHandleW.errcheck = check_handle
        
        try:
            handle = GetModuleHandleW('kernel32.dll')
            self.assertTrue(errcheck_called, 'errcheck should have been called')
            self.assertIsNotNone(handle)
            self.assertNotEqual(handle, 0, 'Should return valid handle')
            errcheck_called.clear()
            with self.assertRaises(OSError):
                GetModuleHandleW('NonExistentModule99999.dll')
            self.assertTrue(errcheck_called)
        finally:
            del GetModuleHandleW.errcheck

@unittest.skipUnless(sys.platform == 'win32', "Windows only")
class TestSystemLastError(unittest.TestCase):
    def setUp(self):
        k = c.WinDLL("kernel32")
        self.set_error = k.SetLastError
        self.set_error.argtypes = [c.c_uint32]
        self.set_error.restype = None
        self.close_handle = k.CloseHandle
        self.close_handle.argtypes = [c.c_void_p]
        self.close_handle.restype = c.c_int

    def tearDown(self):
        c.set_last_error(0)

    def test_getlasterror_reads_system_value(self):
        c.set_last_error(5)
        self.set_error(87)
        self.assertEqual(c.GetLastError(), 87)
        self.assertEqual(c.get_last_error(), 5)

    def test_winerror_default_uses_system_last_error(self):
        c.set_last_error(87)
        self.set_error(5)
        e = c.WinError()
        self.assertEqual(e.winerror, 5)
        self.assertEqual(e.strerror, c.FormatError(5))
        self.assertEqual(c.get_last_error(), 87)

    def test_formaterror_default_uses_system_last_error(self):
        c.set_last_error(5)
        self.set_error(0)
        self.assertEqual(c.FormatError(), c.FormatError(0))

    def test_failed_call_sets_system_last_error(self):
        self.close_handle(0x1234)
        self.assertEqual(c.WinError().winerror, 6)
        self.close_handle(0x1234)
        self.assertEqual(c.GetLastError(), 6)

    def test_high_bit_system_last_error_is_signed(self):
        self.set_error(0x80070005)
        self.assertEqual(c.GetLastError(), -0x7FF8FFFB)
        self.set_error(0x80070005)
        e = c.WinError()
        self.assertEqual(e.winerror, -0x7FF8FFFB)
        self.assertEqual(e.errno, 13)  # EACCES: FACILITY_WIN32 HRESULT of ERROR_ACCESS_DENIED
        self.assertEqual(e.strerror, c.FormatError(5))
        self.assertTrue(str(e).startswith("[WinError -2147024891] "))
        self.set_error(0x80070005)
        self.assertEqual(c.FormatError(), c.FormatError(-0x7FF8FFFB))


@unittest.skipUnless(sys.platform == 'win32', "Windows only")
class TestWinError(unittest.TestCase):
    def test_fields(self):
        err = c.WinError(2)
        self.assertEqual(err.winerror, 2)
        self.assertEqual(err.errno, 2)  # ENOENT
        self.assertIsInstance(err.strerror, str)
        self.assertTrue(str(err).startswith("[WinError 2] "))
        self.assertEqual(c.WinError(5).errno, 13)
        self.assertEqual(c.WinError(87, "bad").strerror, "bad")

    def test_formaterror_strips_trailing_whitespace(self):
        for code in (5, 87, 334, 360, 445):
            message = c.FormatError(code)
            self.assertEqual(message, message.rstrip())
            self.assertEqual(c.WinError(code).strerror, message)

    def test_formaterror_unknown_code_has_no_description(self):
        self.assertEqual(c.FormatError(0x12345), "<no description>")

    def test_error_code_must_fit_c_long(self):
        for code in (0x8000500D, -(2**31) - 1, 2**40):
            with self.assertRaisesRegex(OverflowError, "^Python int too large to convert to C long$"):
                c.WinError(code)
            with self.assertRaisesRegex(OverflowError, "^Python int too large to convert to C long$"):
                c.WinError(code, "x")
            with self.assertRaisesRegex(OverflowError, "^Python int too large to convert to C long$"):
                c.FormatError(code)
        self.assertEqual(c.WinError(-0x7FFFAFF3).winerror, -0x7FFFAFF3)
        self.assertEqual(c.WinError(2**31 - 1).winerror, 2**31 - 1)
        with self.assertRaisesRegex(TypeError, "^'float' object cannot be interpreted as an integer$"):
            c.FormatError(1.5)

    def test_zero_code_formats_the_system_last_error(self):
        set_error = c.WinDLL("kernel32.dll").SetLastError
        set_error.argtypes = [c.c_uint32]
        set_error.restype = None
        set_error(5)
        self.assertEqual(c.FormatError(0), c.FormatError(5))
        set_error(5)
        error = c.WinError(0)
        self.assertEqual(error.winerror, 0)
        self.assertEqual(error.strerror, c.FormatError(5))
        with self.assertRaisesRegex(TypeError, "^'NoneType' object cannot be interpreted as an integer$"):
            c.FormatError(None)
        self.assertIsNone(c.WinError(5).filename)
        self.assertIsNone(c.WinError(5).filename2)


if __name__ == '__main__':
    unittest.main()
