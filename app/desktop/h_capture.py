"""Silent screenshot with password fields blacked out. spectacle needs no permission dialog."""
import os
import subprocess
import tempfile

import gi

gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf  # noqa: E402

import h_atspi  # noqa: E402
import h_kwin  # noqa: E402


def _overlap(a, b):
    x, y = max(a["x"], b["x"]), max(a["y"], b["y"])
    w, h = min(a["x"] + a["w"], b["x"] + b["w"]) - x, min(a["y"] + a["h"], b["y"] + b["h"]) - y
    return {"x": x, "y": y, "w": w, "h": h} if w > 0 and h > 0 else None


def _secrets(windows):
    rects, unchecked = [], []
    for w in windows:
        found, checked = h_atspi.password_rects(w)
        rects += found
        if not checked:
            unchecked.append(w["id"])
    return rects, unchecked


def _black(image, rect, origin, scale, pad):
    x0 = max(0, int((rect["x"] - origin["x"] - pad) * scale))
    y0 = max(0, int((rect["y"] - origin["y"] - pad) * scale))
    x1 = min(image.get_width(), int((rect["x"] - origin["x"] + rect["w"] + pad) * scale + 1))
    y1 = min(image.get_height(), int((rect["y"] - origin["y"] + rect["h"] + pad) * scale + 1))
    if x1 > x0 and y1 > y0:
        image.new_subpixbuf(x0, y0, x1 - x0, y1 - y0).fill(0x000000FF)


def capture(params):
    """params.window = {id, rect} crops to it and hides windows above it. The caller deletes the file."""
    wanted = params.get("window")
    if wanted is not None and not (isinstance(wanted, dict) and wanted.get("id")):
        raise ValueError("window must be an entry from window.list")
    before = h_kwin.scene()
    screen = before["screen"]
    hidden, unchecked = _secrets(before["windows"])
    base = os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()
    with tempfile.TemporaryDirectory(prefix="nuxpilot-raw-", dir=base) as folder:  # mode 0700
        raw = os.path.join(folder, "screen.png")
        subprocess.run(["spectacle", "-b", "-n", "-f", "-o", raw], check=True, timeout=15,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        image = GdkPixbuf.Pixbuf.new_from_file(raw)
    # Windows may have moved while the picture was taken: mask old and new places.
    after = h_kwin.scene()
    later, unchecked_later = _secrets(after["windows"])
    scale = image.get_width() / screen["w"]
    for rect in hidden + later:
        _black(image, rect, screen, scale, 3)
    area = screen
    unchecked = set(unchecked + unchecked_later)
    if wanted:
        index = next((i for i, w in enumerate(after["windows"]) if w["id"] == wanted["id"]), None)
        if index is None:
            raise RuntimeError("That window is gone")
        target = after["windows"][index]
        area = _overlap(target["rect"], screen)
        if not area:
            raise RuntimeError("That window is off screen")
        for above in after["windows"][index + 1:]:
            cover = above["pid"] != target["pid"] and _overlap(above["rect"], area)
            if cover:
                _black(image, cover, screen, scale, 0)
        unchecked &= {wanted["id"]}
        image = image.new_subpixbuf(int((area["x"] - screen["x"]) * scale), int((area["y"] - screen["y"]) * scale),
                                    int(area["w"] * scale), int(area["h"] * scale))
    handle, path = tempfile.mkstemp(prefix="nuxpilot-", suffix=".png", dir=base)  # mode 0600
    os.close(handle)
    image.savev(path, "png", [], [])
    # unchecked: windows whose app exposes no accessibility tree, so passwords could not be located.
    return {"path": path, "scale": scale, "origin": {"x": area["x"], "y": area["y"]},
            "unchecked": sorted(unchecked)}


METHODS = {"capture": capture}
