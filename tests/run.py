"""The tests, several at once, and only what went wrong of what they say. Build first (npm run build; for the extension, npm run build:test -w @pdfcat/extension).
uv run python tests/run.py [names, such as pages view; all if there are none]"""
import os, pathlib, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = pathlib.Path(__file__).resolve().parent
there = sorted(f.stem.removeprefix('test_') for f in HERE.glob('test_*.py'))
names = sys.argv[1:] or there
if wrong := set(names) - set(there): sys.exit(f'no such test: {", ".join(sorted(wrong))} (there are {", ".join(there)})')


def run(name):
    start = time.time(); done = subprocess.run([sys.executable, HERE / f'test_{name}.py'], capture_output=True, text=True)
    return name, done.returncode, time.time() - start, done.stdout + done.stderr


failed, start = [], time.time()
# (not too many: some check how things move, which takes a computer that isn't busy)
with ThreadPoolExecutor(max(1, min(4, (os.cpu_count() or 2) // 2))) as pool:
    for each in as_completed([pool.submit(run, n) for n in names]):
        name, code, took, said = each.result(); print(f'{"ok    " if not code else "FAILED"} {name} ({took:.0f} s)', flush=True)
        if code: failed.append(name); print('\n'.join(said.splitlines()[-25:]), flush=True)
print(f'{len(names) - len(failed)} of {len(names)} passed ({time.time() - start:.0f} s)')
sys.exit(bool(failed))
