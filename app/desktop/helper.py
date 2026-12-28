#!/usr/bin/env python3
"""Desktop helper: JSON lines on stdio. Request {id, method, params}; reply {id, result|error};
event {event, data}. Each h_*.py exports METHODS = {name: fn(params)}. Owned by WP D."""
import json
import queue
import signal
import sys
import threading

from gi.repository import GLib

from h_common import Refused, Unsupported, write
import h_atspi
import h_capture
import h_input
import h_kwin
import h_portal

METHODS = {}
for module in (h_atspi, h_kwin, h_capture, h_input, h_portal):
    METHODS.update(module.METHODS)


def reply(line):
    ident = None
    try:
        request = json.loads(line)
        ident = request.get("id")
        h_input.current = ident if isinstance(ident, int) else 0
        fn = METHODS.get(request.get("method"))
        if fn is None:
            raise Unsupported(f"{request.get('method')} is not available")
        write({"id": ident, "result": fn(request.get("params") or {})})
    except Unsupported as e:
        write({"id": ident, "error": {"code": "unsupported", "message": str(e)}})
    except Refused as e:
        write({"id": ident, "error": {"code": "refused", "message": str(e)}})
    except Exception as e:  # one bad request must not end the helper
        write({"id": ident, "error": {"code": "failed", "message": str(e)}})


def main():
    context = GLib.MainContext.default()
    lines = queue.Queue()

    def read():
        for line in sys.stdin:
            # Stop cannot wait in the queue behind the request it is meant to stop.
            if '"input.cancel"' in line:
                try:
                    message = json.loads(line)
                    if message.get("method") == "input.cancel":
                        h_input.cancel(message["params"]["upTo"])
                        continue
                except (ValueError, KeyError, TypeError, AttributeError):
                    pass
            lines.put(line)
            context.wakeup()
        lines.put(None)
        context.wakeup()

    def stop(*_args):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    threading.Thread(target=read, daemon=True).start()
    # Requests run here, one at a time, never from inside a callback.
    try:
        while True:
            while lines.empty():
                context.iteration(True)
            while context.iteration(False):
                pass  # deliver shortcut signals even while requests keep coming
            line = lines.get()
            if line is None:
                return  # parent went away
            reply(line)
    finally:
        for module in (h_portal, h_kwin, h_input):
            try:
                module.cleanup()
            except Exception as e:
                print(f"cleanup: {e}", file=sys.stderr)


if __name__ == "__main__":
    main()
