#!/usr/bin/env python3
"""A window with one slider. Prints its value on every change."""
import json

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk  # noqa: E402

window = Gtk.Window(title="NuxPilot slider fixture")
window.set_default_size(360, 120)
scale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1)
scale.get_accessible().set_name("Volume")
scale.set_value(40)
scale.connect("value-changed", lambda s: print(json.dumps(s.get_value()), flush=True))
window.add(scale)
window.connect("destroy", Gtk.main_quit)
window.show_all()
GLib.timeout_add_seconds(60, Gtk.main_quit)
Gtk.main()
