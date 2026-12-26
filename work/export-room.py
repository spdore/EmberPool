import json
from pathlib import Path

from lounge_layout import build


def record(kind):
    def add(*args):
        parts[kind].append(args)
    return add


parts = {kind: [] for kind in ('box', 'turn', 'ring', 'bottle')}
build(record('box'), record('turn'), record('ring'), record('bottle'))
assert len(parts['bottle']) == 149
out = Path(__file__).resolve().parents[1] / 'app' / 'engine' / 'lounge.json'
out.parent.mkdir(exist_ok=True)
with out.open('w', encoding='UTF-8', newline='\n') as file:
    file.write('{\n')
    for idx, (name, items) in enumerate(parts.items()):
        if idx:
            file.write(',\n')
        file.write(f'"{name}":[\n')
        lines = []
        for item in items:
            lines.append(json.dumps(item, separators=(',', ':')))
        file.write(',\n'.join(lines))
        file.write('\n]')
    file.write('\n}\n')
print({k: len(v) for k, v in parts.items()})
