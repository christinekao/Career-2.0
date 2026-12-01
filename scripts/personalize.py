"""Bundle the offline workbench with a user-selected private material bank."""
import argparse
from html.parser import HTMLParser
import json
from pathlib import Path
import re


class SeedReader(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.blocks = {}
        self.active = None

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == 'script' and values.get('type') == 'application/json':
            self.active = values.get('id')

    def handle_data(self, data):
        if self.active:
            self.blocks[self.active] = self.blocks.get(self.active, '') + data

    def handle_endtag(self, tag):
        if tag == 'script':
            self.active = None


def bundle(bank, output):
    renderer = Path(__file__).resolve().parents[1] / 'src' / 'renderer'
    html = (renderer / 'career-workspace.html').read_text()
    logic = (renderer / 'career-logic.js').read_text()
    reader = SeedReader()
    reader.feed(bank.read_text())
    for key in ('cv-materials', 'interview-stories'):
        data = json.loads(reader.blocks[key])
        if not isinstance(data, list):
            raise ValueError('Invalid source array: ' + key)
        # HTML parser must never interpret a string from a source as markup.
        encoded = json.dumps(data, ensure_ascii=False).replace('<', r'\u003c')
        tag = f'<script id="{key}" type="application/json">{encoded}</script>'
        pattern = rf'<script\b(?=[^>]*\bid=["\']{key}["\'])[^>]*>.*?</script>'
        html, replaced = re.subn(pattern, lambda _: tag, html, flags=re.S)
        if not replaced:
            html = html.replace('<head>', '<head>' + tag, 1)
    html, count = re.subn(r'<script\b[^>]*\bsrc=["\'](?:\./)?career-logic\.js["\'][^>]*>\s*</script>',
                          lambda _: '<script>' + logic + '</script>', html)
    if count != 1:
        raise ValueError('Expected one application script')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(html)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bank', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    bundle(args.bank, args.output)
