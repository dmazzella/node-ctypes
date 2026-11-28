import unittest
from ctypes import Structure, c_int


class InitTest(unittest.TestCase):
    def test_get(self):
        class X(Structure):
            _fields_ = [("a", c_int), ("b", c_int)]
            init_called = False

            def __init__(self):
                super().__init__()
                self.a = 9
                self.b = 12
                self.init_called = True

        class Y(Structure):
            _fields_ = [("x", X)]

        y = Y()
        self.assertEqual((y.x.a, y.x.b), (0, 0))
        self.assertEqual(y.x.init_called, False)

        x = X()
        self.assertEqual((x.a, x.b), (9, 12))
        self.assertEqual(x.init_called, True)

        y.x = x
        self.assertEqual((y.x.a, y.x.b), (9, 12))
        self.assertEqual(y.x.init_called, False)
