# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
#
# Prints, for each pid given, how many bytes its arguments and environment take at the top of its
# main thread's stack: the strings macOS copied there (KERN_PROCARGS2: the executable path, argv,
# the environment and the "apple" strings, each with its NUL) plus one 8-byte pointer per string.
# A process's main-thread stack limit is measured from that top, so this is how much less stack
# its scripts get. Only the counts are printed, never the strings: the environment can hold secrets.
#   python3 tests/leaks/lib/stack-top.py <pid> ...    ->  {"<pid>": {"bytes": N, "strings": M}, ...}
import ctypes
import json
import struct
import sys

CTL_KERN, KERN_ARGMAX, KERN_PROCARGS2 = 1, 8, 49
libc = ctypes.CDLL(None, use_errno=True)


def stack_top(pid):
    argmax = ctypes.c_int(0)
    size = ctypes.c_size_t(ctypes.sizeof(argmax))
    if libc.sysctl((ctypes.c_int * 2)(CTL_KERN, KERN_ARGMAX), 2, ctypes.byref(argmax), ctypes.byref(size), None, 0):
        return None
    buf = ctypes.create_string_buffer(argmax.value)
    size = ctypes.c_size_t(argmax.value)
    if libc.sysctl((ctypes.c_int * 3)(CTL_KERN, KERN_PROCARGS2, pid), 3, buf, ctypes.byref(size), None, 0):
        return None
    data = buf.raw[4 : size.value]  # after argc
    strings = [s for s in data.split(b"\0") if s]
    return {"bytes": sum(len(s) + 1 for s in strings) + 8 * len(strings), "strings": len(strings), "argc": struct.unpack("i", buf.raw[:4])[0]}


print(json.dumps({pid: stack_top(int(pid)) for pid in sys.argv[1:]}))
