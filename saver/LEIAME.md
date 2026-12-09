# Alisson Saver — baixador de TikTok e X (Twitter) para iPhone (PWA)

## 1. Publicar o app (GitHub Pages, grátis)
1. Crie um repositório público, ex.: `saver`.
2. Envie `index.html`, `manifest.json`, `sw.js` e a pasta `icons/` (o `worker.js` e este LEIAME não são necessários lá).
3. Settings > Pages > Source: branch `main`, pasta `/ (root)`.
4. Endereço: `https://alisson790br.github.io/alisson-cine-app/saver/`

## 2. Instalar no iPhone
1. Abra o endereço no **Safari** (Chrome no iPhone também funciona no iOS 16.4+).
2. Compartilhar ⬆︎ > **Adicionar à Tela de Início**.

## 3. Worker (recomendado, 5 minutos, grátis)
Sem ele, o iPhone costuma bloquear o download direto e o app abre o vídeo numa aba para você salvar manualmente.
1. dash.cloudflare.com > Workers & Pages > Create > Worker "Hello World" > Deploy.
2. Edit code > apague tudo > cole o `worker.js` > Deploy.
3. Copie a URL (ex.: `https://saver.seunome.workers.dev`).
4. No app: ⚙︎ > cole a URL > Testar > Salvar.

## Atualizar o Worker (versão 2 — necessária para o X)
Se você já tinha o Worker: Cloudflare > seu Worker > Edit code > apague tudo > cole o `worker.js` novo > Deploy.
No app, ⚙︎ > Testar deve mostrar "✅ Worker atualizado". Se mostrar "Worker antigo", o TikTok continua funcionando, mas o X não.

## Sem Worker: Atalho do iPhone (salva direto na galeria)
Quando o iPhone bloqueia o download, o app mostra o botão "Salvar na galeria com o Atalho".
Crie uma vez no app Atalhos: novo atalho chamado **Saver Baixar** com as ações
**Obter Conteúdo do URL** (URL = Entrada do Atalho) e **Salvar no Álbum de Fotos**.
O passo a passo completo aparece dentro do app.

## Uso
- **Vídeo / Só áudio**: escolha no topo. "Só áudio" vale para o TikTok e baixa o som do post (MP3 ou M4A). Áudio vai para o app **Arquivos** (a galeria não guarda áudio).
- **X (Twitter)**: no post, Compartilhar > Copiar link. Baixa vídeos na maior qualidade disponível, GIFs (como MP4) e fotos em resolução original. Se o post só cita outro com vídeo, baixa o vídeo do post citado.
TikTok > Compartilhar > Copiar link > abrir o Saver > **Colar** > **Baixar em HD** > **Salvar na galeria** > "Salvar Vídeo".

## O que pode dar errado
- **X: conta privada (protegida)** não dá para baixar.
- **X: links t.co** e a busca no X em geral precisam do Worker; sem ele o navegador costuma bloquear.
- **X: os serviços FxTwitter e vxTwitter** são gratuitos e podem cair; o app tenta um e depois o outro.
- **Áudio do TikTok** é o "som" do post: se o vídeo usa uma música, vem a música (às vezes inteira), não a fala por cima.
- **O X não tem áudio separado**; no modo áudio, o app mostra o vídeo.
- **"Muitas buscas seguidas"**: o serviço gratuito (tikwm) aceita cerca de 1 busca por segundo. O app tenta de novo sozinho uma vez.
- **Sem botão HD**: o próprio post não tem versão HD; ele baixa a melhor disponível.
- **Link expirado**: os links dos arquivos duram pouco. Se o download falhar depois de muito tempo com a tela aberta, busque de novo.
- **Carrossel de fotos**: aparece uma grade; toque em cada foto para salvar.
- **Vídeos privados, removidos, lives e links de perfil** não funcionam.
- **O serviço tikwm pode sair do ar ou mudar a API.** Nesse caso só o `worker.js` precisa ser ajustado.
- **Histórico** fica só no aparelho e some se você limpar os dados do Safari.
- Use para baixar seus vídeos ou para uso pessoal. Repostar vídeos de outras pessoas pode violar direitos autorais e os termos do TikTok.
