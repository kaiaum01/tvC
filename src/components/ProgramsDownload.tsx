import { useState } from 'react';
import { Check, Copy, Download, GitBranch, Laptop, Smartphone, Tv } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

type PlatformGuide = 'titanos' | 'windows' | 'electron' | 'android-tv' | 'smart-tv';

const COMMAND_SNIPPETS: Record<
  PlatformGuide,
  { title: string; steps: string[]; command?: string }
> = {
  titanos: {
    title: 'TV Philips com Titan OS — Como usar agora (sem .APK)',
    steps: [
      'O Titan OS das TVs Philips é baseado em Linux + Chromium (não aceita arquivos .apk do Android). Os apps rodam como aplicativos HTML5 hospedados ou direto no navegador da TV.',
      'Jeito mais rápido: abra o Navegador da sua TV Philips, acesse o endereço curto /tv abaixo e salve nos Favoritos da TV para abrir com 1 clique no controle.',
      'Um código grande de 6 dígitos aparece na TV Philips. No PC, abra Transmitir PC > Código da TV e digite os 6 dígitos.',
      'Se a tela ficar preta por bloqueio de WebRTC na rede, ative "Modo Compatibilidade Philips Titan OS (sem WebRTC)" no PC.',
      'Para desenvolvedores com acesso ao app DevView da Titan OS, baixe o pacote TelaCast-Philips-TitanOS.zip acima com o manifest titanos-app.json e o wrapper HTML5 pronto.',
    ],
  },
  windows: {
    title: 'Windows — Abrir na hora como programa dedicado',
    steps: [
      'Clique em "Baixar programa para PC (.zip)" acima e extraia a pasta TelaCast-PC.',
      'Clique duas vezes em Abrir-TelaCast-PC.bat para abrir o TelaCast em janela própria (sem barra ou abas do navegador).',
      'Opcional: execute Criar-Atalho-Windows.vbs para fixar o ícone "TelaCast PC" na Área de Trabalho.',
    ],
  },
  electron: {
    title: 'Gerar instalador nativo (.exe, .dmg ou .AppImage)',
    steps: [
      'Extraia o pacote do PC e abra o terminal dentro da pasta TelaCast-PC/electron-desktop.',
      'Instale as dependências e gere o executável nativo para Windows, macOS ou Linux com o comando abaixo.',
      'O instalador gerado já vem apontando para este servidor com captura de tela e áudio loopback nativos.',
    ],
    command: 'npm install && npm run build:win',
  },
  'android-tv': {
    title: 'Android TV, Google TV e Fire TV (.apk)',
    steps: [
      'Extraia o pacote da TV e abra a pasta TelaCast-TV/android-tv no Android Studio.',
      'Gere o arquivo APK em Build > Build APK(s) (ou instale via ADB com o comando abaixo).',
      'Transfira o APK para a TV via pen drive ou app Send Files to TV. O ícone "TelaCast TV" aparece na tela inicial da TV.',
    ],
    command: 'adb install app/build/outputs/apk/debug/app-debug.apk',
  },
  'smart-tv': {
    title: 'LG WebOS e Samsung Tizen',
    steps: [
      'Na LG Smart TV: use o webOS TV CLI na pasta TelaCast-TV/lg-webos para empacotar e instalar o .ipk via Modo Desenvolvedor.',
      'Na Samsung Smart TV: importe a pasta TelaCast-TV/samsung-tizen no Tizen Studio e clique em Run As > Tizen Web Application.',
      'Se preferir usar sem compilar, abra o link /tv direto no navegador da Smart TV e salve nos favoritos.',
    ],
    command: 'ares-package lg-webos && ares-install --device tv com.telacast.tv_1.0.0_all.ipk',
  },
};

export function ProgramsDownload() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [activeGuide, setActiveGuide] = useState<PlatformGuide>('titanos');
  const [copiedKey, setCopiedKey] = useState<'cmd' | 'tvurl' | null>(null);
  const [showIosSteps, setShowIosSteps] = useState(false);

  const shortTvUrl = `${window.location.origin}/tv`;
  const currentGuide = COMMAND_SNIPPETS[activeGuide];

  const handleCopy = async (text: string, key: 'cmd' | 'tvurl') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <section className="mx-auto w-full max-w-[1320px] px-5 pt-8 pb-16 sm:px-8">
      {/* Header */}
      <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-50 sm:text-4xl">
            Programas para PC, Philips Titan OS e Smart TV
          </h1>
          <p className="mt-2 max-w-2xl text-base text-slate-400">
            Instale diretamente neste dispositivo ou baixe os pacotes prontos para computador, TVs Philips com Titan OS, Android TV, LG WebOS e Samsung Tizen.
          </p>
        </div>

        {/* In-App Direct PWA Install Control */}
        <div className="shrink-0">
          {isInstalled ? (
            <span className="inline-flex items-center gap-2 text-sm font-medium text-emerald-400">
              <Check className="h-4 w-4" />
              Aplicativo instalado neste dispositivo
            </span>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              Instalar app neste dispositivo
            </button>
          ) : isIOS ? (
            <button
              type="button"
              onClick={() => setShowIosSteps((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#182032] px-4 py-2.5 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <Smartphone className="h-4 w-4" />
              Como instalar no iPhone / iPad
            </button>
          ) : (
            <span className="text-xs text-slate-400">
              Pacotes já configurados para este servidor
            </span>
          )}
        </div>
      </div>

      {isIOS && showIosSteps && (
        <div className="mb-8 rounded-2xl border border-slate-800 bg-[#111622] p-5 text-sm text-slate-300">
          <p className="font-semibold text-white">Instalar no Safari (iOS / iPadOS)</p>
          <p className="mt-1.5 text-slate-400">
            1. Toque no botão <strong className="text-slate-200">Compartilhar</strong> na barra do Safari. 2. Role e toque em <strong className="text-slate-200">Adicionar à Tela de Início</strong>.
          </p>
        </div>
      )}

      {/* Philips Titan OS Dedicated Spotlight Banner */}
      <article className="mb-8 rounded-2xl border border-blue-500/35 bg-[#111829] p-6 sm:p-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-blue-300">
              <Tv className="h-4 w-4 shrink-0" />
              <span>Philips Smart TV</span>
              <span aria-hidden="true">·</span>
              <span>Titan OS (HTML5 / Chromium)</span>
              <span aria-hidden="true">·</span>
              <span>Controle D-Pad + H.264 + Fallback</span>
            </div>
            <h2 className="mt-3 text-2xl font-bold text-white">
              Otimizado para TVs Philips com Titan OS
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Como o Titan OS das TVs Philips é fechado para arquivos <span className="font-mono text-slate-100">.apk</span> do Android, o TelaCast roda como aplicativo HTML5 dedicado — com navegação por setas do controle Philips, decodificação H.264 por hardware e modo de compatibilidade sem WebRTC caso sua rede bloqueie P2P.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <a
                href="/api/downloads/titanos-app"
                download="TelaCast-Philips-TitanOS.zip"
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                Baixar pacote Philips Titan OS (.zip)
              </a>
              <button
                type="button"
                onClick={() => void handleCopy(shortTvUrl, 'tvurl')}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#0D1322] px-4 py-3 text-sm font-medium text-slate-100 transition-colors hover:bg-slate-800 whitespace-nowrap"
              >
                {copiedKey === 'tvurl' ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                {copiedKey === 'tvurl' ? 'Endereço /tv copiado' : 'Copiar link curto da TV'}
              </button>
            </div>
          </div>

          <div className="border-t border-slate-800 pt-5 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <div className="text-xs text-slate-400">
              Digite este endereço no navegador da sua TV Philips:
            </div>
            <div className="mt-2 break-all rounded-xl border border-slate-800 bg-[#0B0E14] px-4 py-3 font-mono text-sm text-white">
              {shortTvUrl}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-400">
              Dica: depois de abrir na TV Philips, adicione aos Favoritos do navegador ou aponte esse mesmo endereço no app <strong className="font-medium text-slate-200">DevView</strong> da Titan OS.
            </p>
          </div>
        </div>
      </article>

      {/* Main 2-Column Download Cards: PC Program & Other Smart TVs */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-stretch">
        {/* PC Program */}
        <article className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#111622] p-6 sm:p-8">
          <div>
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <Laptop className="h-4 w-4 text-blue-400 shrink-0" />
              <span>Windows 10/11</span>
              <span aria-hidden="true">·</span>
              <span>macOS</span>
              <span aria-hidden="true">·</span>
              <span>Linux</span>
            </div>

            <h2 className="mt-3 text-2xl font-bold text-white">Programa para PC</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Vem pronto para rodar em janela dedicada no Windows sem compilar nada, além do projeto Electron completo para gerar seu executável <span className="font-mono text-slate-200">.exe</span>, <span className="font-mono text-slate-200">.dmg</span> ou <span className="font-mono text-slate-200">.AppImage</span> com captura de tela e áudio do sistema.
            </p>

            <ul className="mt-6 divide-y divide-slate-800/70 border-t border-slate-800/70 text-sm">
              <li className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-mono text-xs text-slate-200">Abrir-TelaCast-PC.bat</span>
                <span className="text-right text-xs text-slate-400">
                  Abre em janela dedicada no Windows
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-mono text-xs text-slate-200">Criar-Atalho-Windows.vbs</span>
                <span className="text-right text-xs text-slate-400">
                  Cria ícone na Área de Trabalho
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-mono text-xs text-slate-200">electron-desktop/</span>
                <span className="text-right text-xs text-slate-400">
                  App nativo Electron + builder .exe/.dmg
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-mono text-xs text-slate-200">abrir-telacast-pc.sh</span>
                <span className="text-right text-xs text-slate-400">
                  Iniciador rápido para Linux e macOS
                </span>
              </li>
            </ul>
          </div>

          <div className="mt-6 rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-xs leading-relaxed text-slate-300">
            <strong className="font-semibold text-amber-200">Windows 11 (Controle Inteligente de Aplicativos):</strong>{' '}
            o Windows 11 bloqueia qualquer <span className="font-mono">.exe</span> sem certificado pago de assinatura digital. Para usar como programa nativo sem bloqueio, clique em{' '}
            <strong className="text-white">Instalar app</strong> no Chrome/Edge (Menu ⋮ → Transmitir, salvar e compartilhar → Instalar página como app) ou use o{' '}
            <span className="font-mono text-slate-100">Abrir-TelaCast-PC.bat</span> dentro deste pacote.
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 pt-1">
            <a
              href="/api/downloads/pc-app"
              download="TelaCast-PC-Programa.zip"
              className="inline-flex items-center gap-2.5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              Baixar programa para PC (.zip)
            </a>
            <span className="text-xs text-slate-500">TelaCast-PC-Programa.zip</span>
          </div>
        </article>

        {/* Smart TV Multi-platform Bundle */}
        <article className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#111622] p-6 sm:p-8">
          <div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
              <Tv className="h-4 w-4 text-blue-400 shrink-0" />
              <span>Philips Titan OS</span>
              <span aria-hidden="true">·</span>
              <span>Android / Fire TV</span>
              <span aria-hidden="true">·</span>
              <span>LG WebOS</span>
              <span aria-hidden="true">·</span>
              <span>Samsung Tizen</span>
            </div>

            <h2 className="mt-3 text-2xl font-bold text-white">Pacote completo Smart TV</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Reúne todos os sistemas de TV em um só arquivo: Philips Titan OS (HTML5/DevView), projeto Kotlin Android TV / Google TV / Fire TV para gerar <span className="font-mono text-slate-200">.apk</span>, LG WebOS e Samsung Tizen.
            </p>

            <ul className="mt-6 divide-y divide-slate-800/70 border-t border-slate-800/70 text-sm">
              <li className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-mono text-xs text-slate-200">philips-titanos/</span>
                <span className="text-right text-xs text-slate-400">
                  App HTML5 + manifesto Titan OS / DevView
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-mono text-xs text-slate-200">android-tv/</span>
                <span className="text-right text-xs text-slate-400">
                  Projeto Kotlin Leanback para gerar .apk
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-mono text-xs text-slate-200">lg-webos/</span>
                <span className="text-right text-xs text-slate-400">
                  Pacote WebOS TV (appinfo.json + launcher)
                </span>
              </li>
              <li className="flex items-baseline justify-between gap-4 py-3">
                <span className="font-mono text-xs text-slate-200">samsung-tizen/</span>
                <span className="text-right text-xs text-slate-400">
                  Widget Tizen TV (config.xml + launcher)
                </span>
              </li>
            </ul>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3 pt-2">
            <a
              href="/api/downloads/tv-app"
              download="TelaCast-TV-Programa.zip"
              className="inline-flex items-center gap-2.5 rounded-xl border border-slate-700 bg-[#182032] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              Baixar pacote completo TV (.zip)
            </a>
            <span className="text-xs text-slate-500">TelaCast-TV-Programa.zip</span>
          </div>
        </article>
      </div>

      {/* GitHub Actions Automated Multi-Platform Build Pipeline */}
      <div className="mt-10 rounded-2xl border border-slate-800 bg-[#111622] p-6 sm:p-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <GitBranch className="h-4 w-4 text-blue-400 shrink-0" />
              <span>GitHub Actions</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-300">.github/workflows/build-apps.yml</span>
            </div>
            <h2 className="mt-2.5 text-xl font-bold text-white">
              Compilação automática de todos os apps no GitHub Actions
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Ao enviar este projeto para um repositório no GitHub (ou clicar em{' '}
              <strong className="font-medium text-slate-200">Run workflow</strong> na aba Actions),
              o workflow compila todos os instaladores na nuvem e publica tudo pronto na aba{' '}
              <strong className="font-medium text-slate-200">Releases</strong> e em{' '}
              <strong className="font-medium text-slate-200">Artifacts</strong>.
            </p>
          </div>

          <a
            href="/api/downloads/github-actions-kit"
            download="TelaCast-GitHub-Actions.zip"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#182032] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            Baixar workflow + pastas apps (.zip)
          </a>
        </div>

        <div className="mt-6 overflow-x-auto border-t border-slate-800/70 pt-5">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                <th className="pb-3 font-medium">Plataforma</th>
                <th className="pb-3 font-medium">Arquivo compilado</th>
                <th className="pb-3 font-medium">Runner GitHub</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-200">
              <tr>
                <td className="py-3 font-medium">PC Windows</td>
                <td className="py-3 font-mono text-xs text-slate-300">
                  TelaCast PC Setup .exe + Portátil .exe
                </td>
                <td className="py-3 font-mono text-xs text-slate-400">windows-latest</td>
              </tr>
              <tr>
                <td className="py-3 font-medium">PC Linux</td>
                <td className="py-3 font-mono text-xs text-slate-300">TelaCast PC .AppImage</td>
                <td className="py-3 font-mono text-xs text-slate-400">ubuntu-latest</td>
              </tr>
              <tr>
                <td className="py-3 font-medium">PC macOS</td>
                <td className="py-3 font-mono text-xs text-slate-300">TelaCast PC .dmg</td>
                <td className="py-3 font-mono text-xs text-slate-400">macos-latest</td>
              </tr>
              <tr>
                <td className="py-3 font-medium">Android TV / Google TV / Fire TV</td>
                <td className="py-3 font-mono text-xs text-slate-300">TelaCast-TV-Android.apk</td>
                <td className="py-3 font-mono text-xs text-slate-400">ubuntu-latest</td>
              </tr>
              <tr>
                <td className="py-3 font-medium">LG Smart TV (WebOS)</td>
                <td className="py-3 font-mono text-xs text-slate-300">com.telacast.tv_1.0.0_all.ipk</td>
                <td className="py-3 font-mono text-xs text-slate-400">ubuntu-latest</td>
              </tr>
              <tr>
                <td className="py-3 font-medium">Samsung Smart TV (Tizen)</td>
                <td className="py-3 font-mono text-xs text-slate-300">TelaCast-Samsung-Tizen.wgt</td>
                <td className="py-3 font-mono text-xs text-slate-400">ubuntu-latest</td>
              </tr>
              <tr>
                <td className="py-3 font-medium">Philips Smart TV (Titan OS)</td>
                <td className="py-3 font-mono text-xs text-slate-300">TelaCast-Philips-TitanOS.zip</td>
                <td className="py-3 font-mono text-xs text-slate-400">ubuntu-latest</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Step-by-step installation guide tabs */}
      <div className="mt-10 rounded-2xl border border-slate-800 bg-[#111622] p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-lg font-semibold text-white">Como instalar passo a passo</h2>

          <div className="flex flex-wrap gap-1 rounded-xl bg-[#0B0E14] p-1">
            {(
              [
                ['titanos', 'Philips Titan OS'],
                ['windows', 'Windows rápido'],
                ['electron', 'Gerar .EXE'],
                ['android-tv', 'Android / Fire TV'],
                ['smart-tv', 'LG e Samsung'],
              ] as Array<[PlatformGuide, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveGuide(id);
                  setCopiedKey(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeGuide === id
                    ? 'bg-[#1B2336] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 border-t border-slate-800/70 pt-6">
          <h3 className="text-base font-semibold text-slate-100">{currentGuide.title}</h3>
          <ol className="mt-3 space-y-2.5 text-sm text-slate-300">
            {currentGuide.steps.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="font-mono text-xs text-slate-500 tabular-nums pt-0.5">
                  0{index + 1}.
                </span>
                <span className="leading-relaxed text-slate-300">{step}</span>
              </li>
            ))}
          </ol>

          {currentGuide.command && (
            <div className="mt-5 flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0B0E14] px-4 py-3">
              <code className="overflow-x-auto font-mono text-xs text-slate-200 whitespace-nowrap">
                {currentGuide.command}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy(currentGuide.command!, 'cmd')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#182032] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'cmd' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === 'cmd' ? 'Copiado' : 'Copiar'}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
