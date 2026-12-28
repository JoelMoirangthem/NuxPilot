#!/usr/bin/env python3
"""Test window: buttons (one called Delete), a name entry and a password field.
Prints one JSON line per event. Usage: window.py [title] [extra label]"""
import json
import sys

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk  # noqa: E402


def say(event, **data):
    print(json.dumps({"event": event, **data}), flush=True)


window = Gtk.Window(title=sys.argv[1] if len(sys.argv) > 1 else "NuxPilot fixture")
window.set_default_size(420, 260)
box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10, margin=16)
window.add(box)
box.add(Gtk.Label(label="Error 42: the fixture file could not be saved."))
if len(sys.argv) > 2:
    box.add(Gtk.Label(label=sys.argv[2], wrap=True))
row = Gtk.Box(spacing=8)
box.add(row)
for label in ("Press me", "Save", "Delete"):
    button = Gtk.Button(label=label)
    button.connect("clicked", lambda b: say("clicked", name=b.get_label()))
    row.add(button)
for name, secret in (("Name", False), ("Password", True)):
    box.add(Gtk.Label(label=name, xalign=0))
    entry = Gtk.Entry(visibility=not secret)
    entry.get_accessible().set_name(name)
    # A made-up secret.
    entry.set_text("hunter2-fixture" if secret else "")
    entry.connect("changed", lambda e, n=name, s=secret: None if s else say("changed", name=n, text=e.get_text()))
    box.add(entry)
window.connect("destroy", Gtk.main_quit)
window.show_all()
GLib.timeout_add(500, lambda: say("ready"))
GLib.timeout_add_seconds(300, Gtk.main_quit)  # never outlive a crashed test for long
Gtk.main()
