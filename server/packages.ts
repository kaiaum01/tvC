import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const SAFE_HOST_REGEX = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/;

export function resolveSafeServerOrigin(
  protoHeader: string | undefined,
  hostHeader: string | undefined
): string {
  const rawHost = (hostHeader || '').split(',')[0].trim();
  const rawProto = (protoHeader || 'https').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'http' ? 'http' : 'https';

  if (rawHost && SAFE_HOST_REGEX.test(rawHost)) {
    return `${proto}://${rawHost}`;
  }

  const envUrl = (process.env.APP_URL || '').trim();
  if (envUrl) {
    try {
      const parsed = new URL(envUrl);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        SAFE_HOST_REGEX.test(parsed.host)
      ) {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // Fall through to safe local default
    }
  }

  return 'http://localhost:3000';
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function buildPcProgramZip(origin: string): Promise<Buffer> {
  const zip = new JSZip();
  const pcUrl = `${origin}/`;
  const root = zip.folder('TelaCast-PC')!;

  // 1. Instant Windows standalone window launcher (no compile needed)
  root.file(
    'Abrir-TelaCast-PC.bat',
    `@echo off\r\n` +
      `title TelaCast PC\r\n` +
      `set "APP_URL=${pcUrl}"\r\n` +
      `\r\n` +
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
      `if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" (\r\n` +
      `  start "" "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" --app="%APP_URL%" --window-size=1280,820\r\n` +
      `  exit /b 0\r\n` +
      `)\r\n` +
      `start "" "%APP_URL%"\r\n`
  );

  // 2. Windows 1-click desktop shortcut creator
  root.file(
    'Criar-Atalho-Windows.vbs',
    `Set shell = CreateObject("WScript.Shell")\r\n` +
      `Set fso = CreateObject("Scripting.FileSystemObject")\r\n` +
      `desktopPath = shell.SpecialFolders("Desktop")\r\n` +
      `scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)\r\n` +
      `batPath = scriptDir & "\\Abrir-TelaCast-PC.bat"\r\n` +
      `Set shortcut = shell.CreateShortcut(desktopPath & "\\TelaCast PC.lnk")\r\n` +
      `shortcut.TargetPath = batPath\r\n` +
      `shortcut.WorkingDirectory = scriptDir\r\n` +
      `shortcut.Description = "TelaCast — Espelhar PC na TV"\r\n` +
      `shortcut.WindowStyle = 7\r\n` +
      `shortcut.Save\r\n` +
      `MsgBox "Atalho 'TelaCast PC' criado na Area de Trabalho!", 64, "TelaCast PC"\r\n`
  );

  // 3. Linux / macOS standalone window launcher
  root.file(
    'abrir-telacast-pc.sh',
    `#!/usr/bin/env bash\n` +
      `set -e\n` +
      `APP_URL="${pcUrl}"\n` +
      `if command -v google-chrome >/dev/null 2>&1; then\n` +
      `  exec google-chrome --app="$APP_URL" --window-size=1280,820\n` +
      `elif command -v chromium >/dev/null 2>&1; then\n` +
      `  exec chromium --app="$APP_URL" --window-size=1280,820\n` +
      `elif command -v microsoft-edge >/dev/null 2>&1; then\n` +
      `  exec microsoft-edge --app="$APP_URL" --window-size=1280,820\n` +
      `elif [ -d "/Applications/Google Chrome.app" ]; then\n` +
      `  open -na "Google Chrome" --args --app="$APP_URL" --window-size=1280,820\n` +
      `elif [ -d "/Applications/Microsoft Edge.app" ]; then\n` +
      `  open -na "Microsoft Edge" --args --app="$APP_URL" --window-size=1280,820\n` +
      `else\n` +
      `  xdg-open "$APP_URL" 2>/dev/null || open "$APP_URL"\n` +
      `fi\n`
  );

  // 4. Native Electron desktop project (ready to run or build .exe / .dmg / .AppImage)
  const electron = root.folder('electron-desktop')!;
  electron.file(
    'package.json',
    JSON.stringify(
      {
        name: 'telacast-pc',
        version: '1.0.0',
        description: 'Programa Desktop TelaCast para espelhar o PC na Smart TV',
        main: 'main.js',
        scripts: {
          start: 'electron .',
          'build:win': 'electron-builder --win',
          'build:mac': 'electron-builder --mac',
          'build:linux': 'electron-builder --linux',
        },
        build: {
          appId: 'com.telacast.pc',
          productName: 'TelaCast PC',
          win: {
            target: ['nsis', 'portable'],
          },
          mac: {
            target: ['dmg'],
          },
          linux: {
            target: ['AppImage'],
          },
        },
        devDependencies: {
          electron: '^33.2.0',
          'electron-builder': '^25.1.8',
        },
      },
      null,
      2
    )
  );

  electron.file(
    'preload.js',
    `const { contextBridge } = require('electron');\n` +
      `contextBridge.exposeInMainWorld('telacastDesktop', {\n` +
      `  platform: process.platform,\n` +
      `  isNativeApp: true,\n` +
      `});\n`
  );

  electron.file(
    'main.js',
    `const { app, BrowserWindow, desktopCapturer, session } = require('electron');\n` +
      `const path = require('node:path');\n\n` +
      `const SERVER_URL = ${JSON.stringify(pcUrl)};\n\n` +
      `function createWindow() {\n` +
      `  const win = new BrowserWindow({\n` +
      `    width: 1320,\n` +
      `    height: 860,\n` +
      `    minWidth: 960,\n` +
      `    minHeight: 640,\n` +
      `    backgroundColor: '#0B0E14',\n` +
      `    title: 'TelaCast PC',\n` +
      `    autoHideMenuBar: true,\n` +
      `    webPreferences: {\n` +
      `      preload: path.join(__dirname, 'preload.js'),\n` +
      `      contextIsolation: true,\n` +
      `      nodeIntegration: false,\n` +
      `    },\n` +
      `  });\n\n` +
      `  // Captura nativa de tela e audio loopback do sistema no Electron\n` +
      `  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {\n` +
      `    try {\n` +
      `      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });\n` +
      `      const primaryScreen = sources.find((s) => s.id.startsWith('screen:')) || sources[0];\n` +
      `      if (primaryScreen) {\n` +
      `        callback({ video: primaryScreen, audio: 'loopback' });\n` +
      `      } else {\n` +
      `        callback({});\n` +
      `      }\n` +
      `    } catch {\n` +
      `      callback({});\n` +
      `    }\n` +
      `  });\n\n` +
      `  win.loadURL(SERVER_URL);\n` +
      `}\n\n` +
      `app.whenReady().then(() => {\n` +
      `  createWindow();\n` +
      `  app.on('activate', () => {\n` +
      `    if (BrowserWindow.getAllWindows().length === 0) createWindow();\n` +
      `  });\n` +
      `});\n\n` +
      `app.on('window-all-closed', () => {\n` +
      `  if (process.platform !== 'darwin') app.quit();\n` +
      `});\n`
  );

  root.file(
    'LEIA-ME.txt',
    `==========================================================\r\n` +
      `  TELACAST PC — PROGRAMA PARA COMPUTADOR\r\n` +
      `==========================================================\r\n\r\n` +
      `OPCAO 1 — USAR AGORA NO WINDOWS (SEM INSTALAR NADA)\r\n` +
      `  1. Extraia este arquivo ZIP em uma pasta do seu PC.\r\n` +
      `  2. Clique duas vezes em "Abrir-TelaCast-PC.bat".\r\n` +
      `     O programa abre em janela propria dedicada (sem abas).\r\n` +
      `  3. Opcional: clique em "Criar-Atalho-Windows.vbs" para\r\n` +
      `     colocar o icone do TelaCast PC na Area de Trabalho.\r\n\r\n` +
      `OPCAO 2 — GERAR INSTALADOR NATIVO (.EXE / .DMG / .AppImage)\r\n` +
      `  Requer Node.js 20+ instalado no computador:\r\n` +
      `  1. Abra o terminal dentro da pasta "electron-desktop".\r\n` +
      `  2. Execute: npm install\r\n` +
      `  3. Para abrir o app Electron: npm start\r\n` +
      `  4. Para gerar o instalador .exe (Windows): npm run build:win\r\n` +
      `     (ou npm run build:mac / npm run build:linux)\r\n\r\n` +
      `Servidor configurado: ${pcUrl}\r\n`
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function buildTvProgramZip(origin: string): Promise<Buffer> {
  const zip = new JSZip();
  const tvUrl = `${origin}/?mode=tv`;
  const escapedTvUrl = escapeXml(tvUrl);
  const root = zip.folder('TelaCast-TV')!;

  // 1. Android TV / Google TV / Fire TV project (Kotlin + Leanback)
  const android = root.folder('android-tv')!;
  android.file(
    'settings.gradle.kts',
    `rootProject.name = "TelaCastTV"\ninclude(":app")\n`
  );
  android.file(
    'build.gradle.kts',
    `plugins {\n` +
      `    id("com.android.application") version "8.7.2" apply false\n` +
      `    id("org.jetbrains.kotlin.android") version "2.0.21" apply false\n` +
      `}\n`
  );
  android.file(
    'app/build.gradle.kts',
    `plugins {\n` +
      `    id("com.android.application")\n` +
      `    id("org.jetbrains.kotlin.android")\n` +
      `}\n\n` +
      `android {\n` +
      `    namespace = "com.telacast.tv"\n` +
      `    compileSdk = 35\n\n` +
      `    defaultConfig {\n` +
      `        applicationId = "com.telacast.tv"\n` +
      `        minSdk = 24\n` +
      `        targetSdk = 35\n` +
      `        versionCode = 1\n` +
      `        versionName = "1.0.0"\n` +
      `    }\n\n` +
      `    buildTypes {\n` +
      `        release {\n` +
      `            isMinifyEnabled = false\n` +
      `        }\n` +
      `    }\n\n` +
      `    compileOptions {\n` +
      `        sourceCompatibility = JavaVersion.VERSION_17\n` +
      `        targetCompatibility = JavaVersion.VERSION_17\n` +
      `    }\n` +
      `    kotlinOptions {\n` +
      `        jvmTarget = "17"\n` +
      `    }\n` +
      `}\n\n` +
      `dependencies {\n` +
      `    implementation("androidx.core:core-ktx:1.15.0")\n` +
      `    implementation("androidx.appcompat:appcompat:1.7.0")\n` +
      `}\n`
  );

  android.file(
    'app/src/main/AndroidManifest.xml',
    `<?xml version="1.0" encoding="utf-8"?>\n` +
      `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n` +
      `    <uses-permission android:name="android.permission.INTERNET" />\n` +
      `    <uses-permission android:name="android.permission.WAKE_LOCK" />\n\n` +
      `    <uses-feature android:name="android.software.leanback" android:required="false" />\n` +
      `    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />\n\n` +
      `    <application\n` +
      `        android:allowBackup="true"\n` +
      `        android:banner="@drawable/tv_banner"\n` +
      `        android:hardwareAccelerated="true"\n` +
      `        android:label="@string/app_name"\n` +
      `        android:theme="@style/Theme.AppCompat.NoActionBar">\n` +
      `        <activity\n` +
      `            android:name=".MainActivity"\n` +
      `            android:configChanges="orientation|screenSize|keyboardHidden"\n` +
      `            android:exported="true"\n` +
      `            android:screenOrientation="landscape">\n` +
      `            <intent-filter>\n` +
      `                <action android:name="android.intent.action.MAIN" />\n` +
      `                <category android:name="android.intent.category.LAUNCHER" />\n` +
      `                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />\n` +
      `            </intent-filter>\n` +
      `        </activity>\n` +
      `    </application>\n` +
      `</manifest>\n`
  );

  android.file(
    'app/src/main/res/values/strings.xml',
    `<resources>\n    <string name="app_name">TelaCast TV</string>\n</resources>\n`
  );

  android.file(
    'app/src/main/res/drawable/tv_banner.xml',
    `<?xml version="1.0" encoding="utf-8"?>\n` +
      `<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n` +
      `    <solid android:color="#0B0E14" />\n` +
      `    <stroke android:width="4dp" android:color="#3B82F6" />\n` +
      `    <corners android:radius="12dp" />\n` +
      `</shape>\n`
  );

  android.file(
    'app/src/main/java/com/telacast/tv/MainActivity.kt',
    `package com.telacast.tv\n\n` +
      `import android.annotation.SuppressLint\n` +
      `import android.os.Bundle\n` +
      `import android.view.View\n` +
      `import android.view.WindowManager\n` +
      `import android.webkit.PermissionRequest\n` +
      `import android.webkit.WebChromeClient\n` +
      `import android.webkit.WebSettings\n` +
      `import android.webkit.WebView\n` +
      `import android.webkit.WebViewClient\n` +
      `import androidx.appcompat.app.AppCompatActivity\n\n` +
      `class MainActivity : AppCompatActivity() {\n` +
      `    private lateinit var webView: WebView\n\n` +
      `    @SuppressLint("SetJavaScriptEnabled")\n` +
      `    override fun onCreate(savedInstanceState: Bundle?) {\n` +
      `        super.onCreate(savedInstanceState)\n` +
      `        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)\n\n` +
      `        webView = WebView(this)\n` +
      `        setContentView(webView)\n\n` +
      `        webView.settings.apply {\n` +
      `            javaScriptEnabled = true\n` +
      `            domStorageEnabled = true\n` +
      `            mediaPlaybackRequiresUserGesture = false\n` +
      `            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW\n` +
      `            useWideViewPort = true\n` +
      `            loadWithOverviewMode = true\n` +
      `        }\n\n` +
      `        webView.webViewClient = WebViewClient()\n` +
      `        webView.webChromeClient = object : WebChromeClient() {\n` +
      `            override fun onPermissionRequest(request: PermissionRequest) {\n` +
      `                runOnUiThread {\n` +
      `                    request.grant(request.resources)\n` +
      `                }\n` +
      `            }\n` +
      `        }\n\n` +
      `        hideSystemUI()\n` +
      `        webView.loadUrl(${JSON.stringify(tvUrl)})\n` +
      `    }\n\n` +
      `    private fun hideSystemUI() {\n` +
      `        @Suppress("DEPRECATION")\n` +
      `        window.decorView.systemUiVisibility = (\n` +
      `            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY\n` +
      `                or View.SYSTEM_UI_FLAG_FULLSCREEN\n` +
      `                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION\n` +
      `        )\n` +
      `    }\n\n` +
      `    override fun onDestroy() {\n` +
      `        webView.destroy()\n` +
      `        super.onDestroy()\n` +
      `    }\n` +
      `}\n`
  );

  // 2. LG WebOS Smart TV app package
  const webos = root.folder('lg-webos')!;
  webos.file(
    'appinfo.json',
    JSON.stringify(
      {
        id: 'com.telacast.tv',
        version: '1.0.0',
        vendor: 'TelaCast',
        type: 'web',
        main: 'index.html',
        title: 'TelaCast TV',
        bgColor: '#0B0E14',
        resolution: '1920x1080',
        disableBackHistoryAPI: true,
      },
      null,
      2
    )
  );
  webos.file(
    'index.html',
    `<!doctype html>\n` +
      `<html lang="pt-BR">\n` +
      `<head>\n` +
      `  <meta charset="UTF-8" />\n` +
      `  <title>TelaCast TV</title>\n` +
      `  <meta http-equiv="refresh" content="0; url=${escapedTvUrl}" />\n` +
      `</head>\n` +
      `<body style="margin:0;background:#0B0E14;color:#F1F5F9;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">\n` +
      `  <p>Abrindo TelaCast TV...</p>\n` +
      `  <script>window.location.replace(${JSON.stringify(tvUrl)});</script>\n` +
      `</body>\n` +
      `</html>\n`
  );

  // 3. Samsung Tizen Smart TV app package
  const tizen = root.folder('samsung-tizen')!;
  tizen.file(
    'config.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" id="http://telacast.app/tv" version="1.0.0" viewmodes="fullscreen">\n` +
      `  <tizen:application id="TelaCast01.TelaCastTV" package="TelaCast01" required_version="5.0" />\n` +
      `  <content src="index.html" />\n` +
      `  <feature name="http://tizen.org/feature/screen.size.all" />\n` +
      `  <name>TelaCast TV</name>\n` +
      `  <tizen:privilege name="http://tizen.org/privilege/internet" />\n` +
      `  <tizen:profile name="tv-samsung" />\n` +
      `  <access origin="*" subdomains="true" />\n` +
      `</widget>\n`
  );
  tizen.file(
    'index.html',
    `<!doctype html>\n` +
      `<html lang="pt-BR">\n` +
      `<head>\n` +
      `  <meta charset="UTF-8" />\n` +
      `  <title>TelaCast TV</title>\n` +
      `  <meta http-equiv="refresh" content="0; url=${escapedTvUrl}" />\n` +
      `</head>\n` +
      `<body style="margin:0;background:#0B0E14;color:#F1F5F9;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">\n` +
      `  <p>Abrindo TelaCast TV...</p>\n` +
      `  <script>window.location.replace(${JSON.stringify(tvUrl)});</script>\n` +
      `</body>\n` +
      `</html>\n`
  );

  // 4. Philips Titan OS (Linux / Chromium HTML5 Hosted App)
  addTitanOsFiles(root.folder('philips-titanos')!, origin);

  root.file(
    'LEIA-ME-TV.txt',
    `==========================================================\r\n` +
      `  TELACAST TV — APLICATIVO PARA SMART TV\r\n` +
      `==========================================================\r\n\r\n` +
      `1. PHILIPS TITAN OS (pasta "philips-titanos")\r\n` +
      `   - O Titan OS (TVs Philips) usa aplicativos HTML5 (nao usa .apk).\r\n` +
      `   - Modo imediato: abra o navegador da TV Philips e acesse:\r\n` +
      `     ${origin}/tv\r\n` +
      `   - Modo Desenvolvedor / DevView: abra os arquivos da pasta\r\n` +
      `     "philips-titanos" (veja LEIA-ME-PHILIPS-TITANOS.txt).\r\n\r\n` +
      `2. ANDROID TV / GOOGLE TV / FIRE TV (pasta "android-tv")\r\n` +
      `   - Abra a pasta "android-tv" no Android Studio.\r\n` +
      `   - Va em Build > Build APK(s) para gerar o TelaCast-TV.apk.\r\n` +
      `   - Envie o APK para sua TV via pen drive ou app "Send Files to TV"\r\n` +
      `     (ou instale via ADB: adb install app-debug.apk).\r\n\r\n` +
      `3. LG SMART TV — WEBOS (pasta "lg-webos")\r\n` +
      `   - Com o webOS TV CLI instalado:\r\n` +
      `     ares-package lg-webos\r\n` +
      `     ares-install --device SUA_TV com.telacast.tv_1.0.0_all.ipk\r\n\r\n` +
      `4. SAMSUNG SMART TV — TIZEN (pasta "samsung-tizen")\r\n` +
      `   - Importe a pasta "samsung-tizen" no Tizen Studio (TV Project)\r\n` +
      `     e clique em Run As > Tizen Web Application.\r\n\r\n` +
      `5. MODO INSTANTANEO SEM COMPILAR\r\n` +
      `   - Em qualquer Smart TV, abra no navegador:\r\n` +
      `     ${origin}/tv\r\n`
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function addTitanOsFiles(folder: JSZip, origin: string): void {
  const titanTvUrl = `${origin}/tv?platform=titanos`;
  const escapedTitanUrl = escapeXml(titanTvUrl);

  folder.file(
    'titanos-app.json',
    JSON.stringify(
      {
        appId: 'com.telacast.titanos',
        name: 'TelaCast TV',
        version: '1.0.0',
        platform: 'Titan OS (Philips Smart TV)',
        type: 'hosted-html5',
        entryUrl: titanTvUrl,
        resolution: '1920x1080',
        backgroundColor: '#0B0E14',
        input: ['dpad', 'pointer'],
        preferredVideoCodec: 'H.264',
        fallbackTransport: 'websocket-canvas',
      },
      null,
      2
    )
  );

  folder.file(
    'index.html',
    `<!doctype html>\n` +
      `<html lang="pt-BR">\n` +
      `<head>\n` +
      `  <meta charset="UTF-8" />\n` +
      `  <meta name="viewport" content="width=1920, initial-scale=1.0" />\n` +
      `  <title>TelaCast — Philips Titan OS</title>\n` +
      `  <meta http-equiv="refresh" content="0; url=${escapedTitanUrl}" />\n` +
      `  <style>\n` +
      `    html, body { margin: 0; height: 100%; background: #0B0E14; color: #F1F5F9; font-family: sans-serif; display: flex; align-items: center; justify-content: center; }\n` +
      `    .box { text-align: center; }\n` +
      `    h1 { font-size: 36px; margin: 0 0 12px; }\n` +
      `    p { font-size: 20px; color: #94A3B8; margin: 0; }\n` +
      `  </style>\n` +
      `</head>\n` +
      `<body>\n` +
      `  <div class="box">\n` +
      `    <h1>TelaCast TV</h1>\n` +
      `    <p>Iniciando receptor otimizado para Philips Titan OS...</p>\n` +
      `  </div>\n` +
      `  <script>\n` +
      `    window.location.replace(${JSON.stringify(titanTvUrl)});\n` +
      `  </script>\n` +
      `</body>\n` +
      `</html>\n`
  );

  folder.file(
    'LEIA-ME-PHILIPS-TITANOS.txt',
    `==========================================================\r\n` +
      `  TELACAST — PHILIPS SMART TV (TITAN OS)\r\n` +
      `==========================================================\r\n\r\n` +
      `IMPORTANTE SOBRE O TITAN OS (TVs PHILIPS):\r\n` +
      `O Titan OS e um sistema proprio baseado em Linux + Chromium\r\n` +
      `(nao e Android TV, portanto a TV Philips NAO instala arquivos .apk).\r\n` +
      `Os aplicativos no Titan OS sao aplicativos HTML5 hospedados.\r\n\r\n` +
      `COMO USAR AGORA NA SUA TV PHILIPS (SEM PRECISAR DE CONTA DEV):\r\n` +
      `  1. Abra o Navegador da sua Smart TV Philips.\r\n` +
      `  2. Digite o endereco curto abaixo e aperte OK:\r\n` +
      `     ${origin}/tv\r\n` +
      `  3. Salve essa pagina nos Favoritos do navegador da TV para\r\n` +
      `     abrir em 1 clique nas proximas vezes.\r\n` +
      `  4. Um codigo gigante de 6 digitos vai aparecer na TV.\r\n` +
      `  5. No seu PC, abra o TelaCast em "Transmitir PC" > "Codigo da TV",\r\n` +
      `     digite os 6 digitos e clique em "Conectar e escolher tela".\r\n\r\n` +
      `SE A TELA FICAR PRETA OU TRAVADA NO TITAN OS:\r\n` +
      `  - No PC, ative a opcao "Modo Compatibilidade Titan OS (sem WebRTC)".\r\n` +
      `    Esse modo envia quadros otimizados direto pelo servidor para\r\n` +
      `    funcionar em 100% dos modelos de TV Philips.\r\n\r\n` +
      `ATALHOS DO CONTROLE REMOTO PHILIPS:\r\n` +
      `  - Setas (Cima/Baixo/Esq/Dir) + OK: navegar pelos botoes\r\n` +
      `  - Botao Voltar (Back): sair de tela cheia\r\n\r\n` +
      `MODO DESENVOLVEDOR TITAN OS (DevView / Partner Portal):\r\n` +
      `  - Caso tenha acesso ao app DevView na TV Philips, aponte a URL\r\n` +
      `    do aplicativo hospedado para:\r\n` +
      `    ${titanTvUrl}\r\n` +
      `  - Para inspecionar pelo PC: abra chrome://inspect/#devices no Chrome\r\n` +
      `    com a TV e o PC na mesma rede Wi-Fi.\r\n`
  );
}

export async function buildTitanOsProgramZip(origin: string): Promise<Buffer> {
  const zip = new JSZip();
  const root = zip.folder('TelaCast-Philips-TitanOS')!;
  addTitanOsFiles(root, origin);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function addDirectoryToZip(zip: JSZip, baseDir: string, currentDir: string, zipPrefix: string): void {
  if (!fs.existsSync(currentDir)) return;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist-electron' || entry.name === 'build') {
      if (!(currentDir.endsWith('pc-electron') && entry.name === 'build')) {
        continue;
      }
    }
    const fullPath = path.resolve(currentDir, entry.name);
    if (!fullPath.startsWith(baseDir + path.sep)) continue;
    const rel = path.posix.join(zipPrefix, entry.name);
    if (entry.isDirectory()) {
      addDirectoryToZip(zip, baseDir, fullPath, rel);
    } else if (entry.isFile()) {
      zip.file(rel, fs.readFileSync(fullPath));
    }
  }
}

export async function buildGitHubActionsKitZip(): Promise<Buffer> {
  const zip = new JSZip();
  const projectRoot = path.resolve(process.cwd());

  const workflowPath = path.resolve(projectRoot, '.github/workflows/build-apps.yml');
  if (fs.existsSync(workflowPath)) {
    zip.file('.github/workflows/build-apps.yml', fs.readFileSync(workflowPath));
  }

  const scriptPath = path.resolve(projectRoot, 'scripts/configure-apps.mjs');
  if (fs.existsSync(scriptPath)) {
    zip.file('scripts/configure-apps.mjs', fs.readFileSync(scriptPath));
  }

  const winSafeScriptPath = path.resolve(projectRoot, 'scripts/package-win-safe.mjs');
  if (fs.existsSync(winSafeScriptPath)) {
    zip.file('scripts/package-win-safe.mjs', fs.readFileSync(winSafeScriptPath));
  }

  const npmrcPath = path.resolve(projectRoot, '.npmrc');
  if (fs.existsSync(npmrcPath)) {
    zip.file('.npmrc', fs.readFileSync(npmrcPath));
  }

  const appsDir = path.resolve(projectRoot, 'apps');
  addDirectoryToZip(zip, projectRoot, appsDir, 'apps');

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
