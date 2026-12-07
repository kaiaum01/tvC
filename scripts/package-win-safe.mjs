import fs from 'node:fs';
import path from 'node:path';

const configPath = path.resolve('apps/pc-electron/config.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const url = String(config.serverUrl || '').trim().replace(/\/+$/, '');

if (!/^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(url)) {
  console.error(`Invalid server URL in config.json: ${url}`);
  process.exit(1);
}

const outDir = path.resolve('dist-win-safe');
fs.mkdirSync(outDir, { recursive: true });

const cmdContent =
  `@echo off\r\n` +
  `title TelaCast PC\r\n` +
  `set "APP_URL=${url}"\r\n` +
  `if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" (\r\n` +
  `  start "" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%APP_URL%" --window-size=1280,820\r\n` +
  `  exit /b 0\r\n` +
  `)\r\n` +
  `if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" (\r\n` +
  `  start "" "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%APP_URL%" --window-size=1280,820\r\n` +
  `  exit /b 0\r\n` +
  `)\r\n` +
  `if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" (\r\n` +
  `  start "" "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" --app="%APP_URL%" --window-size=1280,820\r\n` +
  `  exit /b 0\r\n` +
  `)\r\n` +
  `start "" "%APP_URL%"\r\n`;

const readmeContent =
  `TELACAST PC — VERSAO COMPATIVEL COM CONTROLE INTELIGENTE DO WINDOWS 11\r\n` +
  `======================================================================\r\n\r\n` +
  `O Controle Inteligente de Aplicativos do Windows 11 bloqueia arquivos .exe\r\n` +
  `que nao possuem certificado pago de assinatura digital (Authenticode).\r\n\r\n` +
  `COMO USAR NO WINDOWS 11 SEM DESATIVAR O CONTROLE INTELIGENTE:\r\n` +
  `1. Clique duas vezes em "Abrir-TelaCast-PC.cmd" para abrir o TelaCast\r\n` +
  `   em janela propria usando o motor assinado do Edge ou Chrome.\r\n` +
  `2. OU abra ${url} no Google Chrome ou Microsoft Edge e clique em\r\n` +
  `   "Instalar TelaCast" na barra de endereco para criar um app nativo\r\n` +
  `   no Menu Iniciar e na Barra de Tarefas (100% aprovado pelo Windows 11).\r\n`;

fs.writeFileSync(path.join(outDir, 'Abrir-TelaCast-PC.cmd'), cmdContent, 'ascii');
fs.writeFileSync(path.join(outDir, 'LEIA-ME-WINDOWS11.txt'), readmeContent, 'utf8');
console.log('Generated dist-win-safe launcher files.');
