import json
import sys


class Unsupported(Exception):
    pass


class Refused(Exception):
    """A safety rule, not a failure: error code 'refused'."""


def write(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


def emit(event, data=None):
    write({"event": event, "data": data})
