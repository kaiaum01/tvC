import fs from 'node:fs';
import path from 'node:path';

const raw = (
  process.env.INPUT_SERVER_URL ||
  process.env.VAR_SERVER_URL ||
  process.env.DEFAULT_SERVER_URL ||
  ''
)
  .trim()
  .replace(/\/+$/, '');

if (!/^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(raw)) {
  console.error(`Invalid TELACAST server URL: ${raw}`);
  process.exit(1);
}

const tvUrl = `${raw}/tv`;
const titanUrl = `${raw}/tv?platform=titanos`;

const electronConfigPath = path.resolve('apps/pc-electron/config.json');
if (fs.existsSync(electronConfigPath)) {
  fs.writeFileSync(electronConfigPath, `${JSON.stringify({ serverUrl: raw }, null, 2)}\n`, 'utf8');
}

for (const file of ['apps/lg-webos/index.html', 'apps/samsung-tizen/index.html']) {
  const full = path.resolve(file);
  if (fs.existsSync(full)) {
    const updated = fs.readFileSync(full, 'utf8').replaceAll('__TELACAST_TV_URL__', tvUrl);
    fs.writeFileSync(full, updated, 'utf8');
  }
}

for (const file of ['apps/philips-titanos/index.html', 'apps/philips-titanos/titanos-app.json']) {
  const full = path.resolve(file);
  if (fs.existsSync(full)) {
    const updated = fs.readFileSync(full, 'utf8').replaceAll('__TELACAST_TITAN_URL__', titanUrl);
    fs.writeFileSync(full, updated, 'utf8');
  }
}

console.log(`Configured TelaCast apps for server: ${raw}`);
