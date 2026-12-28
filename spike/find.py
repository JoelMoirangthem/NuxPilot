# usage: find.py APP_NAME BUTTON_NAME -> JSON with the button rect relative to its window
import sys, json, gi
gi.require_version("Atspi", "2.0")
from gi.repository import Atspi

app_name, label = sys.argv[1].lower(), sys.argv[2].lower()

def walk(node, depth=0):
    if node is None or depth > 25:
        return None
    st = node.get_state_set()
    if (node.get_name() or "").lower() == label and st.contains(Atspi.StateType.SHOWING) \
            and "button" in node.get_role_name():
        return node
    for i in range(min(node.get_child_count(), 200)):
        hit = walk(node.get_child_at_index(i), depth + 1)
        if hit:
            return hit

desktop = Atspi.get_desktop(0)
for i in range(desktop.get_child_count()):
    app = desktop.get_child_at_index(i)
    if app and app_name in (app.get_name() or "").lower():
        hit = walk(app)
        if hit:
            r = hit.get_component_iface().get_extents(Atspi.CoordType.WINDOW)
            print(json.dumps({"pid": app.get_process_id(), "role": hit.get_role_name(),
                              "x": r.x, "y": r.y, "width": r.width, "height": r.height}))
            sys.exit(0)
sys.exit("button not found")
