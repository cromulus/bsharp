"""Exercise the sync HTTP contract with isolated temporary storage."""
import concurrent.futures
import importlib.util
import json
import sys
from pathlib import Path
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).parents[1] / 'server'))

spec = importlib.util.spec_from_file_location('sync_service', Path(__file__).parents[1] / 'server/sync.py')
service = importlib.util.module_from_spec(spec)
spec.loader.exec_module(service)


class SyncServiceTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db = str(Path(self.temp.name) / 'sync.sqlite3')
        self.start()

    def start(self):
        self.server = service.create_server(('127.0.0.1', 0), self.db, require_access=False)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f'http://127.0.0.1:{self.server.server_port}'

    def stop(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def tearDown(self):
        self.stop()
        self.temp.cleanup()

    def request(self, method, path, body=None, token=None, origin=None):
        headers = {'Content-Type': 'application/json'}
        if token:
            headers['Authorization'] = f'Bearer {token}'
        if origin:
            headers['Origin'] = origin
        req = urllib.request.Request(self.url + path, data=json.dumps(body).encode() if body is not None else None,
                                     headers=headers, method=method)
        try:
            response = urllib.request.urlopen(req)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            return response.status, json.loads(response.read())

    def create(self):
        status, channel = self.request('POST', '/api/sync', {'data': 'ciphertext-initial'})
        self.assertEqual(status, 201)
        return channel, '/api/sync/' + channel['id']

    def test_pair_is_private_and_survives_restart(self):
        channel, path = self.create()
        for token in [None, 'incorrect-token']:
            self.assertEqual(self.request('GET', path, token=token)[0], 404)
        self.assertEqual(self.request('GET', '/api/sync')[0], 404)
        self.stop()
        self.start()
        status, state = self.request('GET', path, token=channel['token'])
        self.assertEqual((status, state['revision'], state['data']), (200, 1, 'ciphertext-initial'))
        self.assertNotIn(channel['token'].encode(), Path(self.db).read_bytes())

    def test_concurrent_writers_conflict_and_retries_are_not_reapplied(self):
        channel, path = self.create()
        first = {'revision': 1, 'operation': 'first-write', 'data': 'ciphertext-first'}
        second = {'revision': 1, 'operation': 'second-write', 'data': 'ciphertext-second'}
        with concurrent.futures.ThreadPoolExecutor() as pool:
            results = list(pool.map(lambda body: self.request('PUT', path, body, channel['token']), [first, second]))
        self.assertEqual(sorted(status for status, _ in results), [200, 409])
        winner = first if results[0][0] == 200 else second
        status, conflict = next(result for result in results if result[0] == 409)
        self.assertEqual(conflict['revision'], 2)
        self.assertEqual(conflict['data'], winner['data'])
        third = {'revision': 2, 'operation': 'merged-write', 'data': 'ciphertext-merged'}
        self.assertEqual(self.request('PUT', path, third, channel['token'])[0], 200)
        status, retry = self.request('PUT', path, winner, channel['token'])
        self.assertEqual((status, retry['revision'], retry['data']), (200, 3, 'ciphertext-merged'))
        self.assertTrue(retry['accepted'])
        changed = {**winner, 'data': 'different-payload'}
        self.assertEqual(self.request('PUT', path, changed, channel['token'])[0], 400)

    def test_invalid_requests_cannot_change_or_disclose_profiles(self):
        channel, path = self.create()
        self.assertEqual(self.request('PUT', path, {'revision': 1, 'operation': 'x', 'data': 'x'}, 'wrong')[0], 404)
        self.assertEqual(self.request('POST', '/api/sync', {'data': ''})[0], 400)
        self.assertEqual(self.request('PUT', path, {'revision': True, 'operation': 'x', 'data': 'x'}, channel['token'])[0], 400)
        self.assertEqual(self.request('POST', '/api/sync', {'data': 'x'}, origin='https://untrusted.example')[0], 403)
        status, state = self.request('GET', path, token=channel['token'])
        self.assertEqual((status, state['revision']), (200, 1))

    def test_revoke_requires_capability_and_removes_access(self):
        channel, path = self.create()
        self.assertEqual(self.request('DELETE', path, token='wrong')[0], 404)
        self.assertEqual(self.request('DELETE', path, token=channel['token'])[0], 200)
        self.assertEqual(self.request('GET', path, token=channel['token'])[0], 404)


if __name__ == '__main__':
    unittest.main()
