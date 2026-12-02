"""The local HTTP server the tests use, with a longer connection queue.

Python's socketserver listens with a queue of only 5 waiting connections (request_queue_size). A service worker
starts about 20 background downloads at once, and on Windows the connections beyond the queue were refused
(net::ERR_CONNECTION_REFUSED, 20 requests in 0.12 s, seen 02-Dec-2026), so files went missing for a reason a real
web server does not have. 128 leaves room for every request a page and its worker make in parallel.
"""
from http.server import ThreadingHTTPServer


class QueueServer(ThreadingHTTPServer):
    request_queue_size = 128
