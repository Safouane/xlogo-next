// SPDX-License-Identifier: Apache-2.0
// The development PC's side of the link to the reference laptop. The laptop's
// agent polls this service for jobs (install a build, run a benchmark series,
// test port 1948), downloads the files they need, and sends back its status and
// the benchmark reports. The laptop only makes outgoing connections.
//
// Every request must carry the secret key from data/config.json in the
// X-Link-Key header. Start with: node tools/acer-link/server.mjs
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { dataDir, readConfig } from './store.mjs';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;

function sameKey(given, expected) {
  const a = Buffer.from(String(given ?? ''));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(response, status, body, type = 'application/json') {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(payload);
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES) {
        reject(new Error('Upload too large'));
        request.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

function log(entry) {
  appendFileSync(join(dataDir, 'log.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
}

/** The oldest pending job, marked as taken. */
function takeJob() {
  const jobs = join(dataDir, 'jobs');
  const pending = readdirSync(jobs)
    .filter((name) => name.endsWith('.json'))
    .map((name) => ({ name, job: JSON.parse(readFileSync(join(jobs, name), 'utf8')) }))
    .filter(({ job }) => job.status === 'pending')
    .sort((a, b) => a.job.createdAt.localeCompare(b.job.createdAt));
  const first = pending[0];
  if (!first) return undefined;
  first.job.status = 'taken';
  first.job.takenAt = new Date().toISOString();
  writeFileSync(join(jobs, first.name), JSON.stringify(first.job, null, 2));
  return first.job;
}

function updateJob(id, change) {
  const file = join(dataDir, 'jobs', `${id}.json`);
  if (!SAFE_NAME.test(id) || !existsSync(file)) return false;
  const job = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...job, ...change }, null, 2));
  return true;
}

export function createLinkServer(config = readConfig()) {
  for (const folder of ['jobs', 'files', 'results']) mkdirSync(join(dataDir, folder), { recursive: true });
  return createServer(async (request, response) => {
    try {
      if (!sameKey(request.headers['x-link-key'], config.key)) {
        log({ event: 'refused', from: request.socket.remoteAddress, path: request.url });
        return send(response, 401, { error: 'unauthorised' });
      }
      const url = new URL(request.url ?? '/', 'http://link');
      const parts = url.pathname.split('/').filter(Boolean);
      const from = request.socket.remoteAddress;

      if (request.method === 'GET' && url.pathname === '/api/job') {
        const job = takeJob();
        if (job) log({ event: 'job taken', id: job.id, from });
        return job ? send(response, 200, job) : send(response, 204, '');
      }

      if (request.method === 'GET' && parts[0] === 'api' && parts[1] === 'files' && parts.length === 3) {
        const name = parts[2];
        const file = join(dataDir, 'files', name);
        if (!SAFE_NAME.test(name) || !existsSync(file)) return send(response, 404, { error: 'no such file' });
        response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': statSync(file).size });
        createReadStream(file).pipe(response);
        return;
      }

      if (request.method === 'POST' && url.pathname === '/api/status') {
        const status = JSON.parse((await readBody(request)).toString('utf8') || '{}');
        const record = { ...status, from, receivedAt: new Date().toISOString() };
        writeFileSync(join(dataDir, 'agent-status.json'), JSON.stringify(record, null, 2));
        if (status.message) log({ event: 'agent', from, message: status.message, jobId: status.jobId });
        return send(response, 200, { ok: true });
      }

      if (request.method === 'PUT' && parts[0] === 'api' && parts[1] === 'results' && parts.length === 4) {
        const [, , jobId, name] = parts;
        if (!SAFE_NAME.test(jobId) || !SAFE_NAME.test(name)) return send(response, 400, { error: 'bad name' });
        const folder = join(dataDir, 'results', jobId);
        mkdirSync(folder, { recursive: true });
        const body = await readBody(request);
        writeFileSync(join(folder, `${name}.part`), body);
        renameSync(join(folder, `${name}.part`), join(folder, name));
        log({ event: 'result', jobId, name, bytes: body.length, from });
        return send(response, 200, { ok: true });
      }

      if (request.method === 'POST' && parts[0] === 'api' && parts[1] === 'done' && parts.length === 3) {
        const outcome = JSON.parse((await readBody(request)).toString('utf8') || '{}');
        const ok = updateJob(parts[2], { status: outcome.ok ? 'done' : 'failed', finishedAt: new Date().toISOString(), outcome });
        log({ event: 'job finished', id: parts[2], ok: Boolean(outcome.ok), detail: outcome.detail, from });
        return ok ? send(response, 200, { ok: true }) : send(response, 404, { error: 'no such job' });
      }

      return send(response, 404, { error: 'not found' });
    } catch (error) {
      log({ event: 'error', message: error instanceof Error ? error.message : String(error) });
      return send(response, 500, { error: 'server error' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = readConfig();
  // XLOGO_LINK_HOST=127.0.0.1 keeps the service on this PC only, for tests.
  const host = process.env.XLOGO_LINK_HOST ?? '0.0.0.0';
  const server = createLinkServer(config);
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${config.port} is already in use: the laptop link is probably running already, in another window or session. Only one copy can run.`);
      process.exit(1);
    }
    throw error;
  });
  server.listen(config.port, host, () => {
    console.log(`XLogo-Next laptop link listening on ${host}:${config.port}. Data: ${dataDir}`);
    console.log('Leave this window open while the laptop runs jobs. Ctrl+C stops the service.');
  });
}
