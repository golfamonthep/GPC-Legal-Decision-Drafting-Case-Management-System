import test from 'node:test';
import assert from 'node:assert/strict';
import {
  callIappOpenThaiOcr,
  extractIappPageMarkdown,
  getOcrRuntimeCapabilities,
  IAPP_MARKDOWN_ENDPOINT,
  IappOcrError,
  markdownToPlainText,
  normalizeThaiSaraAm,
} from '../ocr/iappOpenThaiClient';

test('normalizeThaiSaraAm & markdownToPlainText handle OpenThai 2.2 Thai output cleanly', () => {
  assert.equal(normalizeThaiSaraAm('ค\u0e4d\u0e32สั่งส\u0e4d\u0e32นักงานต\u0e4d\u0e32รวจ'), 'คำสั่งสำนักงานตำรวจ');
  const plain = markdownToPlainText('# บันทึกข้อความ\n\n**เรื่อง** แต่งตั้ง\n\n<table><tr><th>ลำดับ</th><th>ชื่อ</th></tr><tr><td>๑</td><td>พล.ต.ต. ตัวอย่าง</td></tr></table>');
  assert.ok(plain.includes('บันทึกข้อความ'));
  assert.ok(plain.includes('เรื่อง แต่งตั้ง'));
  assert.ok(plain.includes('๑ | พล.ต.ต. ตัวอย่าง'));
  assert.ok(!plain.includes('<table>'));
});

test('extractIappPageMarkdown picks requested page from pages[] and falls back to top-level markdown', () => {
  const multi = extractIappPageMarkdown(
    {
      markdown: 'full',
      pages: [
        { page: 1, markdown: 'หน้า ๑' },
        { page: 2, markdown: 'หน้า ๒ ค\u0e4d\u0e32สั่ง' },
      ],
    },
    2,
  );
  assert.equal(multi.markdown, 'หน้า ๒ คำสั่ง');
  assert.equal(multi.totalPages, 2);
  assert.equal(multi.resolvedPage, 2);

  const single = extractIappPageMarkdown({ markdown: 'เนื้อหาเดี่ยว' }, 1);
  assert.equal(single.markdown, 'เนื้อหาเดี่ยว');
  assert.equal(single.totalPages, 1);
});

test('callIappOpenThaiOcr posts multipart file with apikey header to allowlisted iApp endpoint and parses Markdown/Text', async () => {
  let capturedUrl = '';
  let capturedApiKey = '';
  let capturedHasFile = false;

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    const headers = init?.headers as Record<string, string>;
    capturedApiKey = headers?.apikey || '';
    const form = init?.body as FormData;
    capturedHasFile = form instanceof FormData && form.get('file') !== null;

    return new Response(
      JSON.stringify({
        markdown: '# คำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙\n\n<table><tr><td>ข้อ ๑</td><td>ไม่ถูกต้อง</td></tr></table>',
        pages: [
          {
            page: 1,
            markdown: '# คำสั่ง ตร. ที่ ๕๑๕/๒๕๖๙\n\n<table><tr><td>ข้อ ๑</td><td>ไม่ถูกต้อง</td></tr></table>',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const mdRes = await callIappOpenThaiOcr({
    bytes: new TextEncoder().encode('%PDF-1.7 test'),
    fileName: 'order_515.pdf',
    mimeType: 'application/pdf',
    apiKey: 'secret-iapp-key',
    engine: 'openthai-markdown',
    page: 1,
    fetchImpl: mockFetch,
  });

  assert.equal(capturedUrl, IAPP_MARKDOWN_ENDPOINT);
  assert.equal(capturedApiKey, 'secret-iapp-key');
  assert.equal(capturedHasFile, true);
  assert.equal(mdRes.provider, 'iapp_cloud_api');
  assert.equal(mdRes.format, 'markdown');
  assert.ok(mdRes.text.includes('<table>'));

  const textRes = await callIappOpenThaiOcr({
    bytes: new TextEncoder().encode('%PDF-1.7 test'),
    fileName: 'order_515.pdf',
    apiKey: 'secret-iapp-key',
    engine: 'openthai-text',
    page: 1,
    fetchImpl: mockFetch,
  });
  assert.equal(textRes.format, 'text');
  assert.ok(textRes.text.includes('ข้อ ๑ | ไม่ถูกต้อง'));
  assert.ok(!textRes.text.includes('<table>'));
});

test('callIappOpenThaiOcr fails closed on missing key or upstream 401/402 without leaking secret key', async () => {
  await assert.rejects(
    () =>
      callIappOpenThaiOcr({
        bytes: new Uint8Array([1, 2, 3]),
        fileName: 'doc.png',
        apiKey: '   ',
        engine: 'openthai-markdown',
      }),
    (err: unknown) => err instanceof IappOcrError && err.status === 400,
  );

  const secret = 'SUPER_SECRET_IAPP_KEY_12345';
  await assert.rejects(
    () =>
      callIappOpenThaiOcr({
        bytes: new Uint8Array([1, 2, 3]),
        fileName: 'doc.png',
        apiKey: secret,
        engine: 'openthai-markdown',
        fetchImpl: async () => new Response(`Invalid key ${secret}`, { status: 401 }),
      }),
    (err: unknown) =>
      err instanceof IappOcrError && err.status === 401 && !err.message.includes(secret),
  );

  const caps = getOcrRuntimeCapabilities(false, { IAPP_API_KEY: secret } as unknown as NodeJS.ProcessEnv);
  assert.equal(caps.localPythonAvailable, false);
  assert.equal(caps.iappApiConfigured, true);
  assert.equal(JSON.stringify(caps).includes(secret), false);
});
