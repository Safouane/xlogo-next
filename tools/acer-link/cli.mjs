// SPDX-License-Identifier: Apache-2.0
// Queues jobs for the reference laptop's agent and reads what it sends back.
//
//   node tools/acer-link/cli.mjs submit series [--installer <setup.exe>] [--warmup 5] [--runs 5] [--wait 120] [--quick] [--no-restart]
//   node tools/acer-link/cli.mjs submit quick [--installer <setup.exe>] [--warmup 5]
//   node tools/acer-link/cli.mjs submit port-test [--seconds 120]
//   node tools/acer-link/cli.mjs submit net-test [--seconds 420] [--pc 192.168.x.y]
//     XLogo-Next on the laptop listens three times on port 1948, then sends to
//     this PC; run apps/desktop/e2e/acer-network.spec.ts here at the same time.
//   node tools/acer-link/cli.mjs submit layout [--installer <setup.exe>] [--languages fr,de,ar]
//   node tools/acer-link/cli.mjs submit update-agent
//
// --warmup is how many unmeasured launches follow an install, before the measured
// runs: a fresh install starts slowly at first while Windows scans and caches it.
// It defaults to 5 with --installer and 0 without.
//   node tools/acer-link/cli.mjs status
//   node tools/acer-link/cli.mjs results <job id>
//   node tools/acer-link/cli.mjs package [--server http://192.168.x.y:8765]
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDir, readConfig } from './store.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** This PC's address on the local network. */
function localAddress() {
  return (
    Object.values(networkInterfaces()).flat().find((entry) => entry && entry.family === 'IPv4' && !entry.internal && entry.address.startsWith('192.168.'))?.address ?? '127.0.0.1'
  );
}

function newJob(type, extra) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const id = `${stamp}-${type}`;
  const job = { id, type, status: 'pending', createdAt: new Date().toISOString(), ...extra };
  mkdirSync(join(dataDir, 'jobs'), { recursive: true });
  writeFileSync(join(dataDir, 'jobs', `${id}.json`), JSON.stringify(job, null, 2));
  return job;
}

/** Copies an installer into the served files and describes it for the agent. */
function offerInstaller(path) {
  if (!path) return undefined;
  const source = resolve(path);
  if (!existsSync(source)) throw new Error(`No installer at ${source}`);
  const name = basename(source);
  if (!/^XLogo-Next-Setup-[\d.]+-x64\.exe$/.test(name)) throw new Error(`Not an XLogo-Next installer: ${name}`);
  mkdirSync(join(dataDir, 'files'), { recursive: true });
  copyFileSync(source, join(dataDir, 'files', name));
  return { name, sha256: sha256(source), version: name.replace(/^XLogo-Next-Setup-|-x64\.exe$/g, '') };
}

const crlf = (text) => text.replace(/\r?\n/g, '\r\n');

/** The scripts that run on the laptop, with Windows line endings: [name, text]. */
function agentFiles() {
  return [
    ['XLogo-Next-Agent.ps1', crlf(readFileSync(join(here, 'agent', 'XLogo-Next-Agent.ps1'), 'utf8'))],
    ['Run-Benchmark-Series.ps1', crlf(readFileSync(resolve(here, '../../apps/desktop/build/laptop/Run-Benchmark-Series.ps1'), 'utf8'))],
  ];
}

/** Puts a text file among the served files and describes it for the agent. */
function offerText(name, text) {
  mkdirSync(join(dataDir, 'files'), { recursive: true });
  writeFileSync(join(dataDir, 'files', name), text);
  return { name, sha256: createHash('sha256').update(text).digest('hex') };
}

function summary(file) {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  if (!report.budgets) return { report: basename(file), result: 'FAILED' };
  const memory = report.scenarios.memory2d;
  return {
    run: basename(file).slice(10, 29),
    version: report.diagnostics?.application?.version,
    priority: report.startup.processPriority,
    cold: report.startup.coldStartLikely,
    splashMs: Math.round(report.startup.splashVisibleMs),
    usableMs: Math.round(report.startup.usableMs),
    mem2d: `${Math.round(memory.peakWorkingSetMb)} / ${Math.round(memory.peakPrivateMb)}`,
    mem3d: Math.round(report.scenarios.memory3d.peakWorkingSetMb),
    memSound: report.scenarios.memorySound ? Math.round(report.scenarios.memorySound.peakWorkingSetMb) : '',
    stopMs: Math.round(report.scenarios.stopLatency.maxMs * 10) / 10,
    over: report.budgets.filter((budget) => !budget.withinBudget).map((budget) => budget.id).join(', '),
    warnings: report.warnings.length,
  };
}

const command = args[0];
if (command === 'submit') {
  const type = args[1];
  const installer = offerInstaller(option('installer'));
  const warmups = Number(option('warmup', installer ? 5 : 0));
  let job;
  if (type === 'series') {
    job = newJob('series', { installer, warmups, runs: Number(option('runs', 5)), waitSeconds: Number(option('wait', 120)), quick: flag('quick'), noRestart: flag('no-restart') });
  } else if (type === 'quick') {
    job = newJob('quick', { installer, warmups });
  } else if (type === 'port-test') {
    job = newJob('port-test', { seconds: Number(option('seconds', 120)), port: 1948 });
  } else if (type === 'layout') {
    const languages = (option('languages', 'fr,de,ar') ?? '').split(',').filter((code) => /^[a-z]{2}(-[A-Z]{2})?$/.test(code));
    job = newJob('layout', { installer, warmups, languages });
  } else if (type === 'net-test') {
    const pc = option('pc', localAddress());
    const program = readFileSync(join(here, 'net-test.lgo'), 'utf8').replaceAll('@PC@', pc);
    job = newJob('net-test', { seconds: Number(option('seconds', 420)), program: offerText('net-test.lgo', crlf(program)) });
  } else if (type === 'update-agent') {
    job = newJob('update-agent', { files: agentFiles().map(([name, text]) => offerText(name, text)) });
  } else {
    throw new Error('submit series | quick | port-test | layout | net-test | update-agent');
  }
  console.log(`Queued ${job.id}`);
} else if (command === 'status') {
  const statusFile = join(dataDir, 'agent-status.json');
  if (existsSync(statusFile)) {
    const status = JSON.parse(readFileSync(statusFile, 'utf8'));
    const age = Math.round((Date.now() - Date.parse(status.receivedAt)) / 1000);
    console.log(`Agent last heard ${age} s ago from ${status.from}:`, JSON.stringify(status, null, 1));
  } else {
    console.log('The agent has not been heard from yet.');
  }
  const jobs = existsSync(join(dataDir, 'jobs')) ? readdirSync(join(dataDir, 'jobs')).filter((name) => name.endsWith('.json')) : [];
  for (const name of jobs.sort().slice(-8)) {
    const job = JSON.parse(readFileSync(join(dataDir, 'jobs', name), 'utf8'));
    console.log(`${job.id}  ${job.status}${job.outcome?.detail ? `  ${job.outcome.detail}` : ''}`);
  }
  const logFile = join(dataDir, 'log.jsonl');
  if (existsSync(logFile)) {
    console.log('Recent log:');
    for (const line of readFileSync(logFile, 'utf8').trim().split('\n').slice(-12)) console.log(`  ${line}`);
  }
} else if (command === 'results') {
  const folder = join(dataDir, 'results', args[1] ?? '');
  if (!args[1] || !existsSync(folder)) throw new Error('results <job id>, for a job that has sent results');
  const rows = readdirSync(folder).filter((name) => /^benchmark-.*\.json$/.test(name)).sort().map((name) => summary(join(folder, name)));
  console.table(rows);
  for (const name of readdirSync(folder).filter((name) => !name.startsWith('benchmark-'))) console.log(`Also received: ${name}`);
} else if (command === 'package') {
  const config = readConfig();
  const server = option('server', `http://${localAddress()}:${config.port}`);
  const target = resolve(here, '../../carry-agent');
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target);
  for (const name of ['Install-Agent.ps1', 'Install-Agent.cmd', 'Uninstall-Agent.ps1', 'Uninstall-Agent.cmd', 'README-agent.md']) {
    writeFileSync(join(target, name), crlf(readFileSync(join(here, 'agent', name), 'utf8')));
  }
  for (const [name, text] of agentFiles()) writeFileSync(join(target, name), text);
  writeFileSync(join(target, 'agent-config.json'), JSON.stringify({ server, key: config.key }, null, 2));
  console.log(`Agent package for the laptop: ${target}\nServer address in it: ${server}`);
} else {
  console.log('Commands: submit series|quick|port-test|layout|net-test|update-agent, status, results <job id>, package');
}
