import json
import sys


class Unsupported(Exception):
    pass


def write(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def emit(event, data=None):
    write({"event": event, "data": data})


def unsupported(name):
    def fn(_params):
        raise Unsupported(f"{name} is not available yet")
    return fn
