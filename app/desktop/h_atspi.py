"""Controls, text, password rects and actions of windows, through AT-SPI."""
import hashlib
import re

import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi, GLib  # noqa: E402

from h_common import Refused  # noqa: E402

ROLES = {"button", "push button", "toggle button", "radio button", "check box", "menu item",
         "check menu item", "radio menu item", "menu", "page tab", "link", "combo box",
         "entry", "list item", "tree item", "slider", "spin button", "password text"}
STATES = ("enabled", "sensitive", "focused", "focusable", "checked", "selected", "expanded", "editable")
PASSWORD = "password text"


def frames(window):
    """[(index, node)] for every top-level window of the window's process."""
    desktop = Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(i)
        try:
            if app and app.get_process_id() == window["pid"]:
                app.clear_cache()
                found = [(j, app.get_child_at_index(j)) for j in range(app.get_child_count())]
                return [(j, w) for j, w in found if w]
        except GLib.Error:
            continue
    return []


def toplevels(window):
    """Title matches, else all of the process. For safety checks, where more is safer."""
    found = frames(window)
    return [(j, w) for j, w in found if w.get_name() == window.get("title")] or found


def _size_matches(node, rect):
    try:
        r = node.get_component_iface().get_extents(Atspi.CoordType.WINDOW)
        return abs(r.width - rect["w"]) <= 2 and abs(r.height - rect["h"]) <= 2
    except (GLib.Error, AttributeError, KeyError):
        return False


def targeted(window):
    """[(index, node)] of the one window asked for, or [] when it cannot be told apart from a
    sibling. Reads never fall back to the app's other windows."""
    found = frames(window)
    titles = {window.get("title"), re.sub(r" <\d+>$", "", window.get("title") or "")}
    pool = [(j, w) for j, w in found if w.get_name() in titles] or found
    for test in (lambda w: _size_matches(w, window.get("rect") or {}),
                 lambda w: w.get_state_set().contains(Atspi.StateType.ACTIVE)):
        if len(pool) > 1:
            pool = [(j, w) for j, w in pool if test(w)] or pool
    return pool if len(pool) == 1 else []


def walk(node, path, visit, depth=0, budget=None, need=Atspi.StateType.SHOWING):
    """Calls visit(node, path, state, role) on showing nodes. False if the tree was cut short."""
    budget = budget if budget is not None else [20000]
    budget[0] -= 1
    if node is None:
        return True
    if depth > 60 or budget[0] < 0:
        return False
    complete = True
    try:
        state, role = node.get_state_set(), node.get_role_name()
        if depth and not state.contains(need):
            return True
        visit(node, path, state, role)
        count = node.get_child_count()
        for i in range(min(count, 1000)):
            complete &= walk(node.get_child_at_index(i), f"{path}.{i}", visit, depth + 1, budget, need)
        return complete and count <= 1000
    except GLib.Error:
        return False


def _name(node, role):
    name = re.sub(r"<[^>]+>", "", node.get_name() or "").strip()[:60]
    return name or ("Password field" if role == PASSWORD else "")


def _tag(role, name):
    return hashlib.sha256(f"{role}\0{name}".encode()).hexdigest()[:8]


def _rect(node, origin):
    r = node.get_component_iface().get_extents(Atspi.CoordType.WINDOW)
    if r.width <= 0 or r.height <= 0:
        return None
    return {"x": origin["x"] + r.x, "y": origin["y"] + r.y, "w": r.width, "h": r.height}


def controls(params):
    """params.window = {pid, title, rect}. Rects come back in screen logical pixels.
    params.labels also lists plain text on screen, so that it can be marked."""
    window = params["window"]
    labels = {"label", "heading", "paragraph", "static"} if params.get("labels") else ()
    out = []

    def visit(node, path, state, role):
        # GTK 3 entries have the role "text".
        known = role in ROLES or role in labels or (role == "text" and state.contains(Atspi.StateType.EDITABLE))
        if not known or len(out) >= 150:
            return
        name = _name(node, role)
        if not name and role in labels and node.get_text_iface():
            name = Atspi.Text.get_text(node.get_text_iface(), 0, 60).replace("\ufffc", "").strip()
        rect = name and _rect(node, window["rect"])
        if rect:
            out.append({
                "ref": f"{window['pid']}:{path}:{_tag(role, name)}", "role": role, "name": name, "rect": rect,
                "states": [s for s in STATES if state.contains(getattr(Atspi.StateType, s.upper()))],
                "sensitive": role == PASSWORD,
            })

    for index, top in targeted(window):
        walk(top, str(index), visit)
    return out


def text(params):
    """Visible text of one window, or with params.whole also what is scrolled out of view.
    Password fields are left out."""
    window = params["window"]
    parts, size = [], 0

    def visit(node, _path, _state, role):
        nonlocal size
        if role == PASSWORD or size > 20000:
            return
        value = ""
        iface = node.get_text_iface()
        if iface:
            count = Atspi.Text.get_character_count(iface)
            value = Atspi.Text.get_text(iface, 0, min(count, 20000)) if count > 0 else ""
        if not value.replace("\ufffc", "").strip() and role in ("label", "heading", "link", "table cell", "list item"):
            value = node.get_name() or ""
        value = value.replace("\ufffc", "").strip()
        if value:
            parts.append(value)
            size += len(value) + 1

    tops = targeted(window)
    if not tops:
        raise RuntimeError("This window does not expose its text")
    need = Atspi.StateType.VISIBLE if params.get("whole") else Atspi.StateType.SHOWING
    complete = all([walk(top, str(i), visit, need=need) for i, top in tops])
    joined = "\n".join(parts)
    return {"text": joined[:20000], "truncated": not complete or len(joined) > 20000}


def password_rects(window):
    """(rects, checked). checked is False when the app cannot be inspected."""
    rects, whole = [], False

    def visit(node, _path, _state, role):
        if role == PASSWORD:
            rect = _rect(node, window["rect"])
            if rect:
                rects.append(rect)

    tops = toplevels(window)
    for index, top in tops:
        whole |= not walk(top, str(index), visit)
    if whole:  # part of the tree was not seen: hide the whole window
        rects.append(window["rect"])
    return rects, bool(tops)


def focused_is_password(window):
    found = []

    def visit(_node, _path, state, role):
        if role == PASSWORD and state.contains(Atspi.StateType.FOCUSED):
            found.append(True)

    for index, top in frames(window):
        walk(top, str(index), visit)
    return bool(found)


def _resolve(ref):
    try:
        pid, path, tag = str(ref).split(":")
        pid, indexes = int(pid), [int(i) for i in path.split(".")]
    except ValueError:
        raise ValueError("Bad control reference") from None
    desktop = Atspi.get_desktop(0)
    for i in range(desktop.get_child_count()):
        node = desktop.get_child_at_index(i)
        if node and node.get_process_id() == pid:
            node.clear_cache()
            for index in indexes:
                node = node.get_child_at_index(index) if node and index < node.get_child_count() else None
            if node:
                role = node.get_role_name()
                if _tag(role, _name(node, role)) == tag:
                    return node, role
    raise RuntimeError("That control has changed. Look at the window again.")


def act(params):
    """action: press (default action), focus, or set (value: string for text, number for sliders)."""
    action = params.get("action")
    if action not in ("press", "focus", "set"):
        raise ValueError("action must be press, focus or set")
    node, role = _resolve(params.get("ref"))
    if role == PASSWORD:
        raise Refused("NuxPilot does not touch password fields")
    state = node.get_state_set()
    if not state.contains(Atspi.StateType.SHOWING) or not state.contains(Atspi.StateType.SENSITIVE):
        raise RuntimeError("That control is hidden or disabled")
    if action == "focus":
        ok = node.get_component_iface().grab_focus()
    elif action == "set":
        value = params.get("value")
        if node.get_editable_text_iface() and isinstance(value, str):
            ok = Atspi.EditableText.set_text_contents(node.get_editable_text_iface(), value)
        elif node.get_value_iface() and isinstance(value, (int, float)):
            ok = Atspi.Value.set_current_value(node.get_value_iface(), value)
        else:
            raise RuntimeError("That control does not accept this value")
    else:
        iface = node.get_action_iface()
        count = Atspi.Action.get_n_actions(iface) if iface else 0
        if not count:
            raise RuntimeError("That control cannot be pressed this way")
        names = [Atspi.Action.get_action_name(iface, i).lower() for i in range(count)]
        best = next((names.index(n) for n in ("press", "click", "activate", "toggle", "jump") if n in names), 0)
        ok = Atspi.Action.do_action(iface, best)
    if not ok:
        raise RuntimeError("The app did not accept the action")
    return {"ok": True}


METHODS = {"controls": controls, "text": text, "control.act": act}
