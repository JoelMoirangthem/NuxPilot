# usage: inputshape.py WINDOW_ID -> total area of the window's input region (0 or 1 px means click-through)
import ctypes, sys
x, ext = ctypes.CDLL("libX11.so.6"), ctypes.CDLL("libXext.so.6")
x.XOpenDisplay.restype = ctypes.c_void_p
ext.XShapeGetRectangles.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_int)]
d = x.XOpenDisplay(None)
count, order = ctypes.c_int(-1), ctypes.c_int()
class R(ctypes.Structure):
    _fields_ = [("x", ctypes.c_short), ("y", ctypes.c_short), ("w", ctypes.c_ushort), ("h", ctypes.c_ushort)]
ext.XShapeGetRectangles.restype = ctypes.POINTER(R)
r = ext.XShapeGetRectangles(d, int(sys.argv[1], 0), 2, ctypes.byref(count), ctypes.byref(order))
print(" ".join(f"{r[i].x},{r[i].y},{r[i].w},{r[i].h}" for i in range(count.value)) or "none")
