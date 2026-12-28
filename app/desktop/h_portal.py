"""Global shortcut through KGlobalAccel: no permission dialog, and it has a release signal."""
import contextlib
import time

from gi.repository import Gio, GLib

import h_kwin
from h_common import emit

COMPONENT, NAME = "nuxpilot", "NuxPilot"
ACCEL = ("org.kde.kglobalaccel", "/kglobalaccel", "org.kde.KGlobalAccel")
MODIFIERS = {"shift": 0x02000000, "ctrl": 0x04000000, "alt": 0x08000000, "meta": 0x10000000}
KEYS = {"space": 0x20, "escape": 0x01000000, **{f"f{i}": 0x0100002F + i for i in range(1, 13)}}
_registered = {}
_subscribed = False


def _accel(method, signature, *args):
    return h_kwin.bus().call_sync(*ACCEL, method, GLib.Variant(signature, args), None,
                                  Gio.DBusCallFlags.NONE, 5000, None).unpack()


def qt_key(chord):
    *mods, key = [p.strip().lower() for p in str(chord).split("+")]
    code = KEYS.get(key) or (ord(key.upper()) if len(key) == 1 and key.isalnum() else None)
    # Only Esc may be bare: it is held just while a task runs.
    if code is None or (not mods and key != "escape") or any(m not in MODIFIERS for m in mods):
        raise ValueError(f"Unsupported shortcut: {chord}")
    return code | sum(MODIFIERS[m] for m in set(mods))


def _on_signal(_conn, _sender, _path, _iface, signal, params):
    component, ident = params.unpack()[:2]
    if component == COMPONENT and ident in _registered:
        emit("hotkey.down" if signal == "globalShortcutPressed" else "hotkey.up", {"id": ident})


def _action(ident):
    return [COMPONENT, ident, NAME, f"{NAME}: {ident}"]


def register(params):
    """{id, preferred: 'Ctrl+Space'}. Events hotkey.down and hotkey.up carry {id}."""
    global _subscribed
    ident = str(params.get("id") or "")
    if not ident.replace("-", "").replace("_", "").isalnum():
        raise ValueError("id must be letters, digits, - or _")
    chord = params.get("preferred") or "Ctrl+Space"
    key = qt_key(chord)
    if not _subscribed:
        for signal in ("globalShortcutPressed", "globalShortcutReleased"):
            h_kwin.bus().signal_subscribe(ACCEL[0], "org.kde.kglobalaccel.Component", signal,
                                          f"/component/{COMPONENT}", None, Gio.DBusSignalFlags.NONE, _on_signal)
        _subscribed = True
    action = _action(ident)
    _accel("doRegister", "(as)", action)
    # SetPresent | NoAutoloading: use the chord we were asked for. Another app's chord is not taken over.
    got = _accel("setShortcut", "(asaiu)", action, [key], 2 | 4)[0]
    if key not in got:
        _accel("unregister", "(ss)", COMPONENT, ident)
        raise RuntimeError(f"{chord} is already used by another shortcut")
    _registered[ident] = chord
    return {"shortcut": chord}


def unregister(params):
    ident = str(params.get("id") or "")
    if ident not in _registered:
        return {"ok": False}
    del _registered[ident]
    return {"ok": _accel("unregister", "(ss)", COMPONENT, ident)[0]}


@contextlib.contextmanager
def released(ident):
    """Gives the keys back for a moment, so a key we send ourselves reaches the app."""
    chord = _registered.get(ident)
    if chord:
        unregister({"id": ident})
    try:
        yield
    finally:
        if chord:
            time.sleep(0.05)
            register({"id": ident, "preferred": chord})


def cleanup():
    # A shortcut left behind would keep swallowing the keys after we are gone.
    for ident in list(_registered):
        unregister({"id": ident})


METHODS = {"hotkey.register": register, "hotkey.unregister": unregister}
