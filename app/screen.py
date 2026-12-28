# usage: screen.py PID TITLE -> JSON list of visible controls, rects relative to the window
import sys, json, re, gi
gi.require_version("Atspi", "2.0")
from gi.repository import Atspi

pid, title = int(sys.argv[1]), sys.argv[2]
ROLES = {"button", "push button", "toggle button", "radio button", "check box", "menu item",
         "check menu item", "radio menu item", "menu", "page tab", "link", "combo box",
         "entry", "list item", "tree item", "slider", "spin button"}
out, seen = [], 0

def walk(node, depth=0):
    global seen
    seen += 1
    if node is None or depth > 30 or seen > 4000 or len(out) >= 150:
        return
    try:
        state, role = node.get_state_set(), node.get_role_name()
        if depth and not state.contains(Atspi.StateType.SHOWING):
            return
        name = re.sub(r"<[^>]+>", "", node.get_name() or "").strip()[:60]
        if name and role in ROLES:
            r = node.get_component_iface().get_extents(Atspi.CoordType.WINDOW)
            if r.width > 0 and r.height > 0:
                out.append({"id": len(out), "type": role, "name": name,
                            "x": r.x, "y": r.y, "width": r.width, "height": r.height})
        for i in range(min(node.get_child_count(), 300)):
            walk(node.get_child_at_index(i), depth + 1)
    except gi.repository.GLib.Error:
        return

desktop = Atspi.get_desktop(0)
for i in range(desktop.get_child_count()):
    app = desktop.get_child_at_index(i)
    if app and app.get_process_id() == pid:
        windows = [w for w in (app.get_child_at_index(j) for j in range(app.get_child_count())) if w]
        match = [w for w in windows if w.get_name() == title] or windows
        if match:
            walk(match[0])
print(json.dumps(out))
