"""Safety checks of the helper's Python side, with the desktop replaced. Run by helper.test.js."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "desktop"))
import h_atspi  # noqa: E402
import h_input  # noqa: E402
import h_kwin  # noqa: E402
import h_portal  # noqa: E402
from h_common import Refused  # noqa: E402

TAB, ENTER = h_input.NAMED["tab"], h_input.NAMED["enter"]


class Input(unittest.TestCase):
    def setUp(self):
        self.sent, self.front, self.password = [], {"id": "a"}, False
        h_input.current, h_input.cancelled, h_input._session = 5, 0, ("handle", [])
        for target, name, fake in (
                (h_input, "_press", self.press), (h_kwin, "window_active", lambda _p: self.front),
                (h_atspi, "focused_is_password", lambda _w: self.password)):
            patch = mock.patch.object(target, name, fake)
            patch.start()
            self.addCleanup(patch.stop)

    def press(self, keys):
        self.sent.append(keys[0])

    def test_stopped_request_sends_nothing(self):
        h_input.cancel(5)
        for call, params in ((h_input.text, {"text": "abc"}), (h_input.key, {"chord": "enter"}),
                             (h_input.pointer, {"x": 1, "y": 1})):
            self.assertRaises(Refused, call, params)
        self.assertEqual(self.sent, [])
        h_input.current = 6  # a later request runs
        h_input.text({"text": "a"})
        self.assertEqual(len(self.sent), 1)

    def test_stop_while_the_dialog_is_up(self):
        def approve_after_stop():
            h_input.cancel(5)
            h_input._session = ("handle", [])
        h_input._session = None
        with mock.patch.object(h_input, "session", approve_after_stop):
            self.assertRaises(Refused, h_input.text, {"text": "abc"})
        self.assertEqual(self.sent, [])

    def test_front_window_changed_during_the_dialog(self):
        def approve():
            self.front = {"id": "b"}
        h_input._session = None
        with mock.patch.object(h_input, "session", approve):
            self.assertRaises(Refused, h_input.key, {"chord": "enter"})
        self.assertEqual(self.sent, [])

    def test_tab_or_enter_into_a_password_field_stops_typing(self):
        for char, symbol in (("\t", TAB), ("\n", ENTER)):
            self.sent, self.password = [], False

            def press(keys):
                self.sent.append(keys[0])
                self.password = self.password or keys[0] == symbol
            with mock.patch.object(h_input, "_press", press):
                self.assertRaises(Refused, h_input.text, {"text": f"me{char}secret"})
            self.assertEqual(self.sent, [ord("m"), ord("e"), symbol])


class Shortcut(unittest.TestCase):
    def test_only_esc_may_be_bare(self):
        self.assertEqual(h_portal.qt_key("Escape"), 0x01000000)
        self.assertEqual(h_portal.qt_key("Ctrl+Space"), 0x04000020)
        self.assertRaises(ValueError, h_portal.qt_key, "Space")


class Drag(unittest.TestCase):
    def test_button_is_released_when_stopped_mid_drag(self):
        sent = []
        h_input.current, h_input.cancelled = 7, 0
        h_input._session = ("handle", [(1, {"position": (0, 0), "size": (100, 100)})])

        def notify(method, _signature, *args):
            sent.append((method, args[-1]))
            if method == "NotifyPointerButton" and args[-1] == 1:
                h_input.cancel(7)
        with mock.patch.object(h_input, "_notify", notify):
            self.assertRaises(Refused, h_input.drag, {"x": 1, "y": 1, "toX": 50, "toY": 50})
        self.assertEqual(sent[-1], ("NotifyPointerButton", 0))


class Node:
    def __init__(self, name, size=(100, 100), active=False):
        self.name, self.size, self.active = name, size, active

    def get_name(self):
        return self.name

    def get_component_iface(self):
        rect = mock.Mock(width=self.size[0], height=self.size[1])
        return mock.Mock(get_extents=lambda _c: rect)

    def get_state_set(self):
        return mock.Mock(contains=lambda _s: self.active)


class Target(unittest.TestCase):
    def pick(self, nodes, title, size=(100, 100)):
        with mock.patch.object(h_atspi, "frames", lambda _w: list(enumerate(nodes))):
            window = {"pid": 1, "title": title, "rect": {"x": 0, "y": 0, "w": size[0], "h": size[1]}}
            return [i for i, _ in h_atspi.targeted(window)]

    def test_only_the_targeted_window(self):
        self.assertEqual(self.pick([Node("a"), Node("b")], "b"), [1])
        self.assertEqual(self.pick([Node("a"), Node("b")], "b <2>"), [1])
        self.assertEqual(self.pick([Node("a"), Node("b")], "gone"), [])
        self.assertEqual(self.pick([Node("a", (50, 50)), Node("b")], "gone"), [1])
        self.assertEqual(self.pick([Node("a"), Node("a", active=True)], "a"), [1])
        self.assertEqual(self.pick([Node("a"), Node("a")], "a"), [])
        self.assertEqual(self.pick([Node("renamed")], "old"), [0])


if __name__ == "__main__":
    unittest.main()
