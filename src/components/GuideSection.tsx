export function GuideSection() {
  return (
    <div className="mx-auto w-full max-w-[1320px] px-5 pb-20 sm:px-8">
      {/* Como conectar */}
      <section id="como-conectar" className="border-t border-slate-800/80 pt-14">
        <div className="max-w-2xl">
          <h2 className="text-2xl font-bold tracking-tight text-slate-50">
            Como conectar sua Smart TV em 3 passos
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Funciona em TVs Philips (Titan OS), Samsung (Tizen), LG (WebOS), Android TV, Google TV, Fire TV, PlayStation ou Xbox.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-3">
          <div className="border-t border-slate-800 pt-5">
            <h3 className="text-base font-semibold text-slate-100">
              01. Abra o TelaCast na TV
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              No navegador da sua Smart TV, acesse este mesmo endereço e clique em Modo TV. Um código de 6 dígitos aparecerá grande na tela.
            </p>
          </div>

          <div className="border-t border-slate-800 pt-5">
            <h3 className="text-base font-semibold text-slate-100">
              02. Pareie pelo computador
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              No PC, digite os 6 dígitos da TV em Código da TV — ou envie o link direto gerado pelo PC para abrir já conectado na Smart TV.
            </p>
          </div>

          <div className="border-t border-slate-800 pt-5">
            <h3 className="text-base font-semibold text-slate-100">
              03. Escolha tela e som
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Selecione a tela inteira, janela ou aba desejada. Para levar o som junto, mantenha marcada a opção de áudio do sistema na janela do navegador.
            </p>
          </div>
        </div>
      </section>

      {/* Solução de problemas */}
      <section id="solucao-problemas" className="mt-16 border-t border-slate-800/80 pt-14">
        <h2 className="text-2xl font-bold tracking-tight text-slate-50">
          Dicas e solução de problemas
        </h2>

        <div className="mt-8 grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              A TV está sem som durante o espelhamento
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              No Chrome ou Edge, marque &quot;Também compartilhar o áudio do sistema&quot; (ao escolher Tela Inteira no Windows) ou &quot;Compartilhar áudio da guia&quot; (ao escolher uma aba). Na TV, clique no botão Ativar som caso o navegador inicie no mudo.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Imagem travando ou com atraso no Wi-Fi
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              Conecte o PC e a TV na mesma rede Wi-Fi 5 GHz (ou cabo de rede). Se o sinal estiver distante do roteador, mude a qualidade para HD 60 fps ou Economia 720p sem precisar encerrar a transmissão.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Minha Smart TV não tem navegador instalado
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              Em TVs Android TV / Google TV ou Fire TV, instale qualquer navegador gratuito da loja (como TV Bro, Silk ou Chrome) e abra o link do TelaCast nele.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Quero espelhar para mais de uma tela
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
              Até 4 TVs ou dispositivos podem entrar no mesmo código de sala ao mesmo tempo e receber o vídeo do seu PC simultaneamente.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
