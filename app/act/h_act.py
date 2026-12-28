"""Moves a slider by AT-SPI value, which desktop/ does not offer. Usage: h_act.py <control ref> <+1|-1>"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "desktop"))


def nudge(ref, direction):
    """Moves a slider by a tenth of its range."""
    import h_atspi

    node, role = h_atspi._resolve(ref)
    value = node.get_value_iface()
    if role != "slider" or not value:
        raise RuntimeError("That control is not a slider")
    atspi = h_atspi.Atspi.Value
    low, high = atspi.get_minimum_value(value), atspi.get_maximum_value(value)
    before = atspi.get_current_value(value)
    atspi.set_current_value(value, min(high, max(low, before + int(direction) * (high - low) / 10)))
    node.clear_cache()
    return {"before": before, "after": atspi.get_current_value(node.get_value_iface())}


if __name__ == "__main__":
    try:
        print(json.dumps({"result": nudge(*sys.argv[1:])}))
    except Exception as e:
        print(json.dumps({"error": str(e)}))
