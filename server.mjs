import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createAssistant, manuals } from './assistant.mjs';

const assist = createAssistant();
const manualLinks = new Map(manuals.map(({ id, pdf }) => [id, { pdf, token: randomUUID() }]));
const manualDownloads = new Map([...manualLinks.values()].map(({ pdf, token }) => [
  '/api/v1/manual-download/' + token + '.pdf', new URL('./manuals/' + pdf, import.meta.url)
]));
const maximumBody = 8 * 1024 * 1024;
const mime = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', jpg: 'image/jpeg', pdf: 'application/pdf' };
function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

function decodeImage(input) {
  if (typeof input !== 'string') return null;
  const base64 = input.replace(/^data:image\/(?:jpeg|png|webp);base64,/i, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const bytes = Buffer.from(base64, 'base64');
  const canonical = bytes.toString('base64');
  if (base64 !== canonical && base64 !== canonical.replace(/=+$/, '')) return null;
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const webp = bytes.length >= 16 && bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('ascii', 12, 16));
  return jpeg || png || webp ? canonical : null;
}

function toCourseResponse({ status, answer, sources }) {
  const guidance = status === 'ok'
    ? answer.identification ?? [
      'Possible cause: ' + answer.cause,
      'Remedy: ' + answer.remedy,
      'Next action: ' + answer.next_action,
      'Safety warning: ' + answer.safety_warnings
    ].join('\n')
    : answer.question;
  return { status, answer: guidance, sources };
}

const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (request.method === 'POST' && ['/api/v1/assist', '/api/v1/assist/diagnostics'].includes(path)) {
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) {
      return json(response, 415, { status: 'error', message: 'Use application/json.' });
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of request) {
      size += chunk.length;
      if (size <= maximumBody) chunks.push(chunk);
    }
    if (size > maximumBody) return json(response, 413, { status: 'error', message: 'Photo exceeds the upload limit.' });
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return json(response, 400, { status: 'error', message: 'Invalid JSON.' }); }
    const keys = body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : [];
    const inquiry = typeof body?.inquiry === 'string' ? body.inquiry : '';
    const image = decodeImage(body?.image_base64);
    if (keys.length !== 2 || !inquiry || !image) {
      return json(response, 400, { status: 'error', message: 'Send only inquiry and image_base64 with a JPEG, PNG, or WebP photo.' });
    }
    try {
      const result = await assist({ inquiry: inquiry.trim() || inquiry, image_base64: image });
      if (path === '/api/v1/assist') return json(response, 200, toCourseResponse(result));
      if (result.status === 'ok' && !result.answer.identification && result.sources.length) {
        const { token } = manualLinks.get(result.sources[0].manual_id);
        result.diagnostics.manual_pdf_url = '/api/v1/manual-download/' + token + '.pdf';
      }
      return json(response, 200, result);
    }
    catch (error) { return json(response, 503, { status: 'error', message: error.message }); }
  }
  if (request.method !== 'GET') return json(response, 405, { status: 'error', message: 'Method not allowed.' });
  const manualDownload = manualDownloads.get(path);
  const resource = path === '/' ? '/index.html' : path;
  if (!manualDownload && !/^\/(?:index\.html|styles\.css|app\.js|cases\.json|photos\/[a-z]+(?:-[a-z]+)*\.jpg)$/.test(resource)) {
    return json(response, 404, { status: 'error', message: 'Page not found.' });
  }
  try {
    const bytes = await readFile(manualDownload ?? new URL('./public' + resource, import.meta.url));
    response.writeHead(200, {
      'Content-Type': mime[resource.split('.').at(-1)],
      ...(manualDownload && { 'Cache-Control': 'private, no-store' }),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    });
    response.end(bytes);
  } catch {
    json(response, 404, { status: 'error', message: 'File not found.' });
  }
});

const port = Number(process.env.PORT || 4173);
server.listen(port, '127.0.0.1', () => console.log('IanGuide is available at http://127.0.0.1:' + server.address().port));

