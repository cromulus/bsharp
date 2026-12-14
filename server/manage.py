"""Trusted host-only recovery. Writes a one-use owner URL to a private file."""
import argparse
import os
from pathlib import Path
import access
p=argparse.ArgumentParser();p.add_argument('--database',default='/data/sync.sqlite3');p.add_argument('--origin',default='https://bsharp.cromie.org');p.add_argument('--output',required=True)
a=p.parse_args();os.umask(0o077)
code=access.recovery_code(a.database)
path=Path(a.output);path.write_text(a.origin.rstrip('/')+'/access.html#recover='+code+'\n');path.chmod(0o600)
print('One-use owner recovery URL written to the specified private file. Expires in 30 minutes.')
