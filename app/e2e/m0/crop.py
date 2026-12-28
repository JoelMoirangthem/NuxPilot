# usage: crop.py FULL OUT X Y W H [X Y R] -> crops; with a circle, prints how many ring-red pixels lie on it
import sys, gi
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf

full, out, x, y, w, h = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:7])
image = GdkPixbuf.Pixbuf.new_from_file(full)
x, y = max(x, 0), max(y, 0)
part = image.new_subpixbuf(x, y, min(w, image.get_width() - x), min(h, image.get_height() - y))
part.savev(out, "png", [], [])
if len(sys.argv) > 7:
    cx, cy, radius = map(float, sys.argv[7:10])
    data, stride, n, red = part.get_pixels(), part.get_rowstride(), part.get_n_channels(), 0
    for py in range(part.get_height()):
        for px in range(part.get_width()):
            d = ((px + x - cx) ** 2 + (py + y - cy) ** 2) ** 0.5
            if radius - 6 <= d <= radius + 1:
                r, g, b = data[py * stride + px * n: py * stride + px * n + 3]
                red += r > 230 and 30 < g < 90 and 20 < b < 80
    print(red)
