"""Which sw.js build is RUNNING, read from inside the worker itself (Playwright's context.service_workers), not by
downloading sw.js: a download always returns the newest file on the server, whatever the browser is running.

sw.js v9.1 declares `const SW_BUILD = 'v9.1'`; older builds have no SW_BUILD, which reads as 'v9 (old)'.
"""
import time

BUILD = "typeof SW_BUILD === 'undefined' ? 'v9 (old)' : SW_BUILD"
# the worker's own state ('activated' for the one in control); older Chrome builds without self.serviceWorker: ''
STATE = "self.serviceWorker ? self.serviceWorker.state : ''"


def running_builds(context):
    """[(script url, state, build)] for every worker running in this browser context."""
    out = []
    for w in context.service_workers:
        try: out.append((w.url, w.evaluate(STATE), w.evaluate(BUILD)))
        except Exception as e: out.append((w.url, "gone", f"error: {str(e).splitlines()[0][:80]}"))
    return out


def active_build(context, page=None, timeout=30):
    """The build of the ACTIVATED worker. A stopped (idle) worker is not listed, so with `page` a same-origin request
    wakes it. Returns (build or None, running_builds list at the end)."""
    end = time.time() + timeout
    woke = False
    while time.time() < end:
        found = running_builds(context)
        act = [b for (_, st, b) in found if st == "activated"]
        if act: return act[-1], found
        if page is not None and not woke:
            try: page.evaluate("fetch(location.href, { cache: 'no-store' }).then(() => 1, () => 0)")
            except Exception: pass
            woke = True
        time.sleep(0.25)
    return None, running_builds(context)
