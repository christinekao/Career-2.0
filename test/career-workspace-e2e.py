"""Run with Python Playwright + Chromium and Poppler's pdftotext installed."""
import os
import re
from pathlib import Path
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / 'test' / 'fixtures' / 'two-projects.docx'
OFFLINE_OUT = 'Validated contribution: reviewed incorrect citations and rechecked answers.'
LATER_EDIT = 'Revised material after the application was submitted.'


def start(chromium, profile):
    executable = os.environ.get('CAREER_CHROMIUM')
    ctx = chromium.launch_persistent_context(
        profile, headless=True, accept_downloads=True,
        **({'executable_path': executable} if executable else {}),
    )
    # Keep the version editor's real print handler, but suppress the native dialog.
    # The test renders the handler's exact print DOM to PDF using Chromium.
    ctx.add_init_script('window.print = () => { window.__careerPrint = true; };')
    page = ctx.pages[0]
    page.errors = []
    page.on('pageerror', lambda error: page.errors.append(str(error)))
    return ctx, page


def job(page, company, role, jd):
    page.locator('#jobsNav').click()
    page.locator('#newJob').click()
    for key, value in [('company', company), ('role', role), ('jd', jd)]:
        page.locator('#' + key).fill(value)
    page.locator('#saveJob').click()
    page.locator('#generate').click()
    expect(page.locator('#qa input').first).not_to_have_value('')


def saved_job(page, role):
    page.locator('#jobsNav').click()
    page.locator('article').filter(has=page.get_by_role('heading', name=role)).get_by_role('button').click()


def pdf_text(page, path):
    page.locator('#printCV').click()
    assert page.evaluate('window.__careerPrint === true'), 'The app did not invoke printing'
    page.pdf(path=path, format='A4', prefer_css_page_size=True)
    return subprocess.check_output(['pdftotext', '-layout', path, '-'], text=True).strip()


def main():
    with tempfile.TemporaryDirectory(prefix='career-e2e-') as work, sync_playwright() as p:
        work = Path(work)
        bank = work / 'seed.html'
        app = work / 'Career-Ops.html'
        bank.write_text('<script id="cv-materials" type="application/json">[]</script>'
                        '<script id="interview-stories" type="application/json">[]</script>')
        subprocess.run(['python3', str(ROOT / 'scripts/personalize.py'), str(bank), str(app)], check=True)

        ctx, page = start(p.chromium, work / 'profile')
        try:
            page.goto(app.as_uri())
            page.locator('#word').set_input_files(FIXTURE)
            expect(page.get_by_role('status')).to_contain_text('已新增 2 筆待審閱素材')
            page.locator('#results article').filter(has_text='Answer quality').get_by_role('button').click()
            expect(page.locator('details')).to_contain_text('two-projects.docx · 段落 1–2')
            page.locator('#en').fill(OFFLINE_OUT)
            page.locator('#saveCard').click()
            expect(page.get_by_role('status')).to_contain_text('已保存審閱結果')
            page.get_by_role('button', name='全部素材').click()
            page.locator('#results article').filter(has_text='Data integration').get_by_role('button').click()
            page.locator('#saveCard').click()
            page.locator('#settingsNav').click()
            page.locator('#name').fill('Synthetic Applicant')
            page.locator('#contact').fill('applicant@example.invalid')
            page.locator('#experience').fill('Example Company, QA Engineer, 2021–2024')
            page.locator('#profileSave').click()

            job(page, 'Example A', 'Evaluation Specialist', 'Review incorrect citations and recheck answers.')
            expect(page.locator('#cvText')).to_contain_text(OFFLINE_OUT)
            expect(page.locator('#answer0')).to_have_value(re.compile('reviewed incorrect citations'))
            page.locator('#submitVersion').click()
            expect(page.locator('#cvText')).to_be_disabled()
            first_pdf = pdf_text(page, work / 'before.pdf')

            job(page, 'Example B', 'Integration Specialist', 'Sync records through a daily API integration job.')
            expect(page.locator('#cvText')).to_contain_text('Synced records through a daily API job.')
            assert OFFLINE_OUT not in page.locator('#cvText').input_value()
            page.locator('#bankNav').click()
            page.locator('#results article').filter(has_text='Answer quality').get_by_role('button').click()
            page.locator('#en').fill(LATER_EDIT)
            page.locator('#saveCard').click()
            expect(page.get_by_role('status')).to_contain_text('已保存審閱結果')
            assert not page.errors, page.errors
        finally:
            ctx.close()

        ctx, page = start(p.chromium, work / 'profile')
        try:
            page.goto(app.as_uri())
            expect(page.locator('#results')).to_contain_text('Answer quality')
            page.locator('#results article').filter(has_text='Answer quality').get_by_role('button').click()
            expect(page.locator('#en')).to_have_value(LATER_EDIT)
            saved_job(page, 'Integration Specialist')
            expect(page.locator('#cvText')).to_contain_text('Synced records through a daily API job.')
            saved_job(page, 'Evaluation Specialist')
            expect(page.locator('#cvText')).to_be_disabled()
            after_pdf = pdf_text(page, work / 'after.pdf')
            assert first_pdf == after_pdf, 'Reopened version differs in PDF text'
            for expected in (OFFLINE_OUT, 'applicant@example.invalid', 'Example Company, QA Engineer'):
                assert expected in after_pdf, f'Exported PDF is missing: {expected}'
            assert not page.errors, page.errors
        finally:
            ctx.close()
    print('PASS: imported synthetic Word, saved and reopened reviews, separated two JDs, and verified the same submitted CV PDF text.')


if __name__ == '__main__':
    main()
