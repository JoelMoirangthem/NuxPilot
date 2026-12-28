"""Visible named controls of one window, through AT-SPI."""
import re

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib  # noqa: E402

from h_common import unsupported  # noqa: E402

ROLES = {"button", "push button", "toggle button", "radio button", "check box", "menu item",
         "check menu item", "radio menu item", "menu", "page tab", "link", "combo box",
         "entry", "list item", "tree item", "slider", "spin button", "password text"}
STATES = ("enabled", "sensitive", "focused", "focusable", "checked", "selected", "expanded", "editable")


def controls(params):
    """params.window = {pid, title, rect}. Rects come back in screen logical pixels."""
    window = params["window"]
    origin = window["rect"]
    out, seen = [], 0

    def walk(node, path, depth):
        nonlocal seen
        seen += 1
        if node is None or depth > 30 or seen > 4000 or len(out) >= 150:
            return
        try:
            state, role = node.get_state_set(), node.get_role_name()
            if depth and not state.contains(Atspi.StateType.SHOWING):
                return
            sensitive = role == "password text"
            name = re.sub(r"<[^>]+>", "", node.get_name() or "").strip()[:60]
            if sensitive:
                name = name or "Password field"
            if name and role in ROLES:
                r = node.get_component_iface().get_extents(Atspi.CoordType.WINDOW)
                if r.width > 0 and r.height > 0:
                    out.append({
                        "ref": f"{window['pid']}:{path}", "role": role, "name": name,
                        "rect": {"x": origin["x"] + r.x, "y": origin["y"] + r.y, "w": r.width, "h": r.height},
                        "states": [s for s in STATES if state.contains(getattr(Atspi.StateType, s.upper()))],
                        "sensitive": sensitive,
                    })
            for i in range(min(node.get_child_count(), 300)):
                walk(node.get_child_at_index(i), f"{path}.{i}", depth + 1)
        except GLib.Error:
            return

    desktop = Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(i)
        if app and app.get_process_id() == window["pid"]:
            found = [(j, app.get_child_at_index(j)) for j in range(app.get_child_count())]
            found = [(j, w) for j, w in found if w]
            match = [(j, w) for j, w in found if w.get_name() == window.get("title")] or found
            if match:
                walk(match[0][1], str(match[0][0]), 0)
    return out


METHODS = {"controls": controls, "text": unsupported("text")}
