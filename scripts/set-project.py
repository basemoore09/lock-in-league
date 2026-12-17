"""Point the app at a Supabase project: python3 scripts/set-project.py <anon key> [--live]
Writes config.js and the CSP in vercel.json. Refuses anything but the public anon key."""
import sys, json, base64, re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
key = sys.argv[1].strip(); live = '--live' in sys.argv
p = key.split('.')[1]; p += '=' * (-len(p) % 4)
c = json.loads(base64.urlsafe_b64decode(p))
if c.get('role') != 'anon': sys.exit('STOP: that is not the anon key. Never use the service_role key here.')
ref = c['ref']; assert re.fullmatch(r'[a-z0-9]{20}', ref)
(root / 'config.js').write_text(f"""// Public Supabase settings. The anon key is designed to be public: every table is
// protected by row level security (see supabase/schema.sql). Never put the service_role key here.
// testMode: true = no email codes, accounts live on each phone (for the friend test).
window.LIL_CONFIG = {{
  url: 'https://{ref}.supabase.co',
  anonKey: '{key}',
  testMode: {'false' if live else 'true'}
}};
""")
v = root / 'vercel.json'
for f in (v, root / 'index.html'):
    t = f.read_text(); f.write_text(re.sub(r'[a-z0-9]{20}\.supabase\.co', f'{ref}.supabase.co', t))
print('project', ref, '| test mode', not live)
