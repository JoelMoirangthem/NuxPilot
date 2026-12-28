"""Window list from KWin. A short KWin script calls back to us over D-Bus."""
import json
import os
import secrets
import tempfile
import time

from gi.repository import Gio, GLib

from h_common import unsupported

PATH, IFACE = "/org/nuslinux/Helper", "org.nuslinux.Helper"
XML = f"""<node><interface name="{IFACE}"><method name="Windows">
<arg type="s" direction="in"/><arg type="s" direction="in"/></method></interface></node>"""

_bus = None
_replies = {}


def bus():
    global _bus
    if _bus is None:
        _bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        node = Gio.DBusNodeInfo.new_for_xml(XML)
        _bus.register_object(PATH, node.interfaces[0], _on_call, None, None)
    return _bus


def _dbus(dest, path, iface, method, args=None):
    return _bus.call_sync(dest, path, iface, method, args, None, Gio.DBusCallFlags.NONE, 5000, None)


def _on_call(_conn, sender, _path, _iface, _method, params, invocation):
    token, payload = params.unpack()
    owner = _dbus("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
                  "GetNameOwner", GLib.Variant("(s)", ("org.kde.KWin",))).unpack()[0]
    # Only KWin, answering a request we are waiting on.
    if sender == owner and token in _replies:
        _replies[token] = payload
    invocation.return_value(None)


def _scripting(method, args=None):
    return _dbus("org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting", method, args)


def _query(exclude_pid, activate):
    """Returns normal windows, bottom to top. With activate, raises the topmost one."""
    connection = bus()
    token = "nus-" + secrets.token_hex(12)
    script = f"""
const list = workspace.stackingOrder.filter((w) => (w.normalWindow || w.dialog) && !w.minimized && w.pid !== {int(exclude_pid)});
if ({'true' if activate else 'false'} && list.length) workspace.activeWindow = list[list.length - 1];
callDBus({json.dumps(connection.get_unique_name())}, "{PATH}", "{IFACE}", "Windows", "{token}", JSON.stringify(list.map((w) => ({{
  id: String(w.internalId), pid: w.pid, title: w.caption, app: String(w.resourceClass), active: w === workspace.activeWindow,
  rect: {{x: w.clientGeometry.x, y: w.clientGeometry.y, w: w.clientGeometry.width, h: w.clientGeometry.height}}}}))));
"""
    _replies[token] = None
    try:
        with tempfile.TemporaryDirectory(prefix="nus-") as folder:
            file = os.path.join(folder, "windows.js")
            with open(file, "w") as out:
                out.write(script)
            _scripting("loadScript", GLib.Variant("(ss)", (file, token)))
            try:
                _scripting("start")
                context, end = GLib.MainContext.default(), time.monotonic() + 3
                while _replies[token] is None:
                    if time.monotonic() > end:
                        raise RuntimeError("KWin did not answer")
                    if not context.iteration(False):
                        time.sleep(0.005)
                return json.loads(_replies[token])
            finally:
                _scripting("unloadScript", GLib.Variant("(s)", (token,)))
    finally:
        _replies.pop(token, None)


def _public(window):
    return {k: v for k, v in window.items() if k != "active"}


def window_list(params):
    return [_public(w) for w in _query(params.get("excludePid", -1), False)]


def window_active(params):
    """The topmost normal window that is not excludePid, or null."""
    windows = _query(params.get("excludePid", -1), bool(params.get("activate")))
    if not windows:
        return None
    if params.get("activate"):
        return _public(windows[-1])
    return _public(next((w for w in windows if w["active"]), windows[-1]))


METHODS = {"window.list": window_list, "window.active": window_active,
           "cursor.position": unsupported("cursor.position")}
