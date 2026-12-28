"""Pointer and keyboard through the RemoteDesktop portal. The first use shows a KDE permission
dialog; the restore token saved afterwards is meant to skip it next time."""
import os
import secrets
import time

from gi.repository import Gio, GLib

import h_atspi
import h_kwin
import h_portal
from h_common import Refused, Unsupported

PORTAL, OBJECT = "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop"
REMOTE, CAST = "org.freedesktop.portal.RemoteDesktop", "org.freedesktop.portal.ScreenCast"
BUTTONS = {"left": 0x110, "right": 0x111, "middle": 0x112, "none": None}
NAMED = {"enter": 0xFF0D, "return": 0xFF0D, "tab": 0xFF09, "escape": 0xFF1B, "esc": 0xFF1B, "backspace": 0xFF08,
         "delete": 0xFFFF, "space": 0x20, "home": 0xFF50, "left": 0xFF51, "up": 0xFF52, "right": 0xFF53,
         "down": 0xFF54, "pageup": 0xFF55, "pagedown": 0xFF56, "end": 0xFF57,
         "ctrl": 0xFFE3, "shift": 0xFFE1, "alt": 0xFFE9, "meta": 0xFFEB,
         **{f"f{i}": 0xFFBD + i for i in range(1, 13)}}
_session = None  # (handle, streams)
# Stop: the reader thread raises `cancelled` while a request is still waiting or typing.
current, cancelled = 0, 0  # id of the request being served; ids up to `cancelled` are dead


def cancel(up_to):
    global cancelled
    cancelled = max(cancelled, int(up_to))


def _check():
    if current and current <= cancelled:
        raise Refused("Stopped")


def token_file():
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
    return os.path.join(base, "NuxPilot", "portal-token")


def keysym(char):
    if char in "\n\t":
        return NAMED["enter" if char == "\n" else "tab"]
    code = ord(char)
    if code < 0x20 or 0x7F <= code < 0xA0:
        raise ValueError("Text contains a control character")
    return code if code < 0x100 else 0x01000000 | code


def chord_keys(chord):
    parts = [p.strip() for p in str(chord).split("+")]
    keys = [NAMED.get(p.lower()) or (keysym(p.lower()) if len(p) == 1 else None) for p in parts]
    if None in keys:
        raise ValueError(f"Unknown key in: {chord}")
    return keys


def _call(iface, method, signature, args, path=OBJECT):
    return h_kwin.bus().call_sync(PORTAL, path, iface, method, GLib.Variant(signature, args) if signature else None,
                                  None, Gio.DBusCallFlags.NONE, 10000, None)


def _request(iface, method, signature, args, options, wait):
    """Calls a portal method that answers through a Request object's Response signal."""
    bus = h_kwin.bus()
    token = "nux" + secrets.token_hex(8)
    sender = bus.get_unique_name()[1:].replace(".", "_")
    path = f"{OBJECT}/request/{sender}/{token}"
    answer = []
    sub = bus.signal_subscribe(PORTAL, "org.freedesktop.portal.Request", "Response", path, None,
                               Gio.DBusSignalFlags.NONE, lambda *a: answer.append(a[5].unpack()))
    try:
        _call(iface, method, signature, (*args, {**options, "handle_token": GLib.Variant("s", token)}))
        context, end = GLib.MainContext.default(), time.monotonic() + wait
        while not answer:
            if current and current <= cancelled:
                _call_close(path)
                _check()
            if time.monotonic() > end:
                _call_close(path)
                raise RuntimeError("Nobody answered the permission dialog")
            if not context.iteration(False):
                time.sleep(0.01)
    finally:
        bus.signal_unsubscribe(sub)
    code, results = answer[0]
    if code != 0:
        raise RuntimeError("Permission to control the pointer and keyboard was not given")
    return results


def _call_close(path):
    try:
        _call("org.freedesktop.portal.Request", "Close", None, None, path)  # closes the dialog
    except GLib.Error:
        pass


def _closed(*_args):
    global _session
    _session = None


def session():
    global _session
    if _session:
        return _session
    if os.environ.get("NUXPILOT_NO_PORTAL"):
        raise Unsupported("Portal input is switched off (NUXPILOT_NO_PORTAL)")
    created = _request(REMOTE, "CreateSession", "(a{sv})", (),
                       {"session_handle_token": GLib.Variant("s", "nux" + secrets.token_hex(8))}, 10)
    handle = created["session_handle"]
    try:
        options = {"types": GLib.Variant("u", 3), "persist_mode": GLib.Variant("u", 2)}
        try:
            with open(token_file()) as saved:
                options["restore_token"] = GLib.Variant("s", saved.read().strip())
        except FileNotFoundError:
            pass
        _request(REMOTE, "SelectDevices", "(oa{sv})", (handle,), options, 10)
        # Absolute pointer positions are given relative to a screen stream.
        _request(CAST, "SelectSources", "(oa{sv})", (handle,),
                 {"types": GLib.Variant("u", 1), "multiple": GLib.Variant("b", True)}, 10)
        started = _request(REMOTE, "Start", "(osa{sv})", (handle, ""), {}, 90)
    except Exception:
        _close(handle)
        raise
    if started.get("restore_token"):  # each token works once
        os.makedirs(os.path.dirname(token_file()), mode=0o700, exist_ok=True)
        fd = os.open(token_file(), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as out:
            out.write(started["restore_token"])
    h_kwin.bus().signal_subscribe(PORTAL, "org.freedesktop.portal.Session", "Closed", handle, None,
                                  Gio.DBusSignalFlags.NONE, _closed)
    _session = (handle, started.get("streams", []))
    return _session


def _close(handle):
    try:
        _call("org.freedesktop.portal.Session", "Close", None, None, handle)
    except GLib.Error:
        pass


def cleanup():
    if _session:
        _close(_session[0])


def _notify(method, signature, *args):
    _call(REMOTE, method, signature, (session()[0], {}, *args))


def _press(keys):
    held = []
    try:
        for key in keys:
            _notify("NotifyKeyboardKeysym", "(oa{sv}iu)", key, 1)
            held.append(key)
    finally:
        for key in reversed(held):
            _notify("NotifyKeyboardKeysym", "(oa{sv}iu)", key, 0)


def _guard_password():
    front = h_kwin.window_active({})
    if front and h_atspi.focused_is_password(front):
        raise Refused("NuxPilot does not type into password fields")


def _ready():
    """Opens the session. A queued request that was stopped, or whose window lost the front
    while the permission dialog was up, sends nothing."""
    _check()
    opening = _session is None
    front = h_kwin.window_active({}) if opening else None
    session()
    _check()
    if front:
        for _ in range(20):  # the dialog takes a moment to hand focus back
            now = h_kwin.window_active({})
            if now and now["id"] == front["id"]:
                return
            time.sleep(0.05)
        raise Refused("The front window changed while waiting for permission, so nothing was sent")


def pointer(params):
    x, y, button = params.get("x"), params.get("y"), params.get("button", "left")
    if not all(isinstance(v, (int, float)) for v in (x, y)) or button not in BUTTONS:
        raise ValueError("input.pointer needs numbers x, y and button left, right, middle or none")
    _ready()
    _move(x, y)
    if BUTTONS[button] is not None:
        time.sleep(0.05)
        _notify("NotifyPointerButton", "(oa{sv}iu)", BUTTONS[button], 1)
        _notify("NotifyPointerButton", "(oa{sv}iu)", BUTTONS[button], 0)
    return {"ok": True}


def _move(x, y):
    for node, info in session()[1]:
        left, top = info.get("position", (0, 0))
        width, height = info.get("size", (0, 0))
        if left <= x < left + width and top <= y < top + height:
            _notify("NotifyPointerMotionAbsolute", "(oa{sv}udd)", node, float(x - left), float(y - top))
            return
    raise RuntimeError("That point is not on a shared screen")


def drag(params):
    """Holds the left button from (x, y) to (toX, toY)."""
    points = [params.get(k) for k in ("x", "y", "toX", "toY")]
    if not all(isinstance(v, (int, float)) for v in points):
        raise ValueError("input.drag needs numbers x, y, toX and toY")
    x, y, to_x, to_y = points
    _ready()
    _move(x, y)
    time.sleep(0.05)
    _check()
    _notify("NotifyPointerButton", "(oa{sv}iu)", BUTTONS["left"], 1)
    try:
        for i in range(1, 11):  # apps need to see the pointer travel
            time.sleep(0.02)
            _check()
            _move(x + (to_x - x) * i / 10, y + (to_y - y) * i / 10)
        time.sleep(0.05)
    finally:
        _notify("NotifyPointerButton", "(oa{sv}iu)", BUTTONS["left"], 0)
    return {"ok": True}


def key(params):
    keys = chord_keys(params.get("chord"))
    _ready()
    _guard_password()
    _check()
    if NAMED["escape"] in keys:  # our own Esc must reach the app, not the Stop shortcut
        with h_portal.released("stop"):
            _press(keys)
    else:
        _press(keys)
    return {"ok": True}


def text(params):
    value = params.get("text")
    if not isinstance(value, str) or not value or len(value) > 2000:
        raise ValueError("input.text needs 1 to 2000 characters")
    keys = [keysym(c) for c in value]
    _ready()
    _guard_password()
    for i, symbol in enumerate(keys):
        _check()
        _press([symbol])
        time.sleep(0.005)
        if symbol in (NAMED["tab"], NAMED["enter"]):  # these can move the focus
            time.sleep(0.15)
            if i + 1 < len(keys):
                _guard_password()
    return {"ok": True}


METHODS = {"input.pointer": pointer, "input.drag": drag, "input.key": key, "input.text": text}
