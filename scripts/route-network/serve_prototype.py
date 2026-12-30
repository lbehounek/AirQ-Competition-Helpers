"""Server of the route prototype: static files, and the tiles of Mapy.com with the key added here.

usage: serve_prototype.py <port> <directory>

The key is read from KEY_FILE at each request, so storing a new one needs no restart. It never
reaches the browser. Loopback only: whoever reaches the port draws maps for the credits of the key.
"""
import functools
import http.server
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

KEY_FILE = Path.home() / '.config/airq-helpers/mapycz-key'
# Only this shape of address is passed on, so nothing else can be asked with the key.
TILE = re.compile(r'/mapy/(basic|outdoor|aerial)/(\d{1,2})/(\d{1,7})/(\d{1,7})')


def key():
    """The stored key, or an empty text."""
    try:
        return KEY_FILE.read_text().strip()
    except OSError:
        return ''


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if not self.path.startswith('/mapy/'):
            return super().do_GET()
        if self.path == '/mapy/ready':
            return self.answer(204 if key() else 404)
        tile = TILE.fullmatch(self.path)
        if not tile or not key():
            return self.answer(404)
        name, *place = tile.groups()
        url = f"https://api.mapy.com/v1/maptiles/{name}/256/{'/'.join(place)}?apikey={key()}"
        try:
            with urllib.request.urlopen(url, timeout=20) as answer:
                return self.answer(200, answer.read(), answer.headers['Content-Type'])
        except urllib.error.HTTPError as error:
            return self.answer(error.code)
        except OSError:  # its text holds the address and so the key: it is not passed on
            return self.answer(502)

    def answer(self, code, body=b'', kind='text/plain'):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        if code != 204:
            self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'private, max-age=86400' if code == 200 else 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        """Quiet."""


if __name__ == '__main__':
    http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), functools.partial(Handler, directory=sys.argv[2])).serve_forever()
