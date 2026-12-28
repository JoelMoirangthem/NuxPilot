"""Window list from KWin. A short KWin script calls back to us over D-Bus."""
import json
import os
import secrets
import tempfile
import time

from gi.repository import Gio, GLib

from h_common import emit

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
    elif sender == owner and token == "watch" and _watching:
        emit("window.changed", json.loads(payload))
    invocation.return_value(None)


def _scripting(method, args=None):
    return _dbus("org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting", method, args)


def _run(body, exclude_pid=-1):
    """Runs a one-off KWin script; body calls reply(value)."""
    connection = bus()
    token = "nus-" + secrets.token_hex(12)
    script = f"""
const reply = (v) => callDBus({json.dumps(connection.get_unique_name())}, "{PATH}", "{IFACE}", "Windows", "{token}", JSON.stringify(v));
const excludePid = {int(exclude_pid)};
{body}
"""
    _replies[token] = None
    try:
        with tempfile.TemporaryDirectory(prefix="nus-") as folder:
            file = os.path.join(folder, "query.js")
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


DESCRIBE = """const describe = (w) => ({id: String(w.internalId), pid: w.pid, title: w.caption, app: String(w.resourceClass),
  active: w === workspace.activeWindow,
  rect: {x: w.clientGeometry.x, y: w.clientGeometry.y, w: w.clientGeometry.width, h: w.clientGeometry.height}});"""


def _query(exclude_pid, activate):
    """Returns normal windows, bottom to top. With activate, raises the topmost one."""
    return _run(DESCRIBE + f"""
const list = workspace.stackingOrder.filter((w) => !w.deleted && (w.normalWindow || w.dialog) && !w.minimized && w.pid !== excludePid);
if ({'true' if activate else 'false'} && list.length) workspace.activeWindow = list[list.length - 1];
reply(list.map(describe));""", exclude_pid)


def scene():
    """For capture: every visible window bottom to top (docks and popups too) and the screen area."""
    return _run(DESCRIBE + """
const g = workspace.virtualScreenGeometry;
reply({screen: {x: g.x, y: g.y, w: g.width, h: g.height},
  windows: workspace.stackingOrder.filter((w) => !w.deleted && !w.minimized && !w.desktopWindow).map(describe)});""")


def activate(params):
    """Raises the window with this id. -> {ok}"""
    return {"ok": _run(f"""
const w = workspace.stackingOrder.find((x) => String(x.internalId) === {json.dumps(str(params.get("id")))});
if (w) workspace.activeWindow = w;
reply(!!w);""")}


def every_window(_params):
    """Every visible window, popups and click-through ones included."""
    return scene()["windows"]


def cursor_position(_params):
    return _run("reply({x: Math.round(workspace.cursorPos.x), y: Math.round(workspace.cursorPos.y)});")


WATCH = "nuxpilot-watch"  # fixed, so a script left by a killed helper is replaced
_watching = False


def watch(_params):
    """Emits window.changed when windows are activated, added, removed, moved or resized."""
    global _watching
    if _watching:
        return {"ok": True}
    connection = bus()
    script = DESCRIBE + f"""
const tell = () => {{
  const w = workspace.activeWindow;
  callDBus({json.dumps(connection.get_unique_name())}, "{PATH}", "{IFACE}", "Windows", "watch", JSON.stringify(w ? describe(w) : null));
}};
const hook = (w) => w.frameGeometryChanged.connect(tell);
workspace.stackingOrder.forEach(hook);
workspace.windowAdded.connect((w) => {{ hook(w); tell(); }});
workspace.windowRemoved.connect(tell);
workspace.windowActivated.connect(tell);
"""
    _scripting("unloadScript", GLib.Variant("(s)", (WATCH,)))
    with tempfile.TemporaryDirectory(prefix="nus-") as folder:
        file = os.path.join(folder, "watch.js")
        with open(file, "w") as out:
            out.write(script)
        _scripting("loadScript", GLib.Variant("(ss)", (file, WATCH)))
        _scripting("start")
        time.sleep(0.2)  # KWin reads the file asynchronously
    _watching = True
    return {"ok": True}


def cleanup():
    if _watching:
        _scripting("unloadScript", GLib.Variant("(s)", (WATCH,)))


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
           "window.watch": watch, "window.activate": activate, "window.scene": every_window, "cursor.position": cursor_position}
