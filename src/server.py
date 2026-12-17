"""Local lightweight HTTP server for Máy Tính Số Liệu."""

import functools
import http.server
import os
import socketserver

PORT = 8799
HOST = "127.0.0.1"
BASE_DIR = os.path.dirname(os.path.abspath(__file__))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    """Serve static files without noisy stdout logs or aggressive caching."""

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def log_message(self, format: str, *args: object) -> None:
        pass


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def main() -> None:
    handler = functools.partial(QuietHandler, directory=BASE_DIR)
    with ReusableTCPServer((HOST, PORT), handler) as httpd:
        print(f"May Tinh So Lieu running at http://{HOST}:{PORT}", flush=True)
        httpd.serve_forever()


if __name__ == "__main__":
    main()
