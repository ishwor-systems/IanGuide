import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const project = dirname(fileURLToPath(import.meta.url));
const runtime = join(project, '.runtime');
const profile = join(runtime, 'profile');
await mkdir(profile, { recursive: true });

process.env.PORT ||= '4174';
process.env.IANGUIDE_OLLAMA_PORT = '11435';
const endpoint = 'http://127.0.0.1:11435';
const ollama = spawn(join(runtime, 'ollama', 'ollama.exe'), ['serve'], {
  cwd: project,
  windowsHide: true,
  stdio: 'inherit',
  env: {
    ...process.env,
    USERPROFILE: profile,
    OLLAMA_MODELS: join(runtime, 'models'),
    OLLAMA_HOST: '127.0.0.1:11435',
    OLLAMA_NO_CLOUD: '1'
  }
});

process.once('exit', () => ollama.kill());
process.once('SIGINT', () => process.exit(0));
process.once('SIGTERM', () => process.exit(0));
let launchError;
ollama.once('error', error => { launchError = error; });

try {
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    if (launchError) throw launchError;
    if (ollama.exitCode !== null) throw new Error('Local Ollama exited during startup.');
    const response = await fetch(endpoint + '/api/tags', { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (response?.ok) {
      const tags = (await response.json()).models.map(model => model.name);
      if (!tags.includes('qwen2.5vl:3b') || !tags.includes('nomic-embed-text:latest')) {
        throw new Error('The bundled local models were not found.');
      }
      ready = true;
      break;
    }
    await delay(1000);
  }
  if (!ready) throw new Error('Local Ollama did not respond.');
  await import('./server.mjs');
} catch (error) {
  console.error('IanGuide startup failed:', error.message);
  process.exit(1);
}
