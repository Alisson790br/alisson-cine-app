# Alisson Saver — baixador de TikTok para iPhone (PWA)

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

## Uso
TikTok > Compartilhar > Copiar link > abrir o Saver > **Colar** > **Baixar em HD** > **Salvar na galeria** > "Salvar Vídeo".

## O que pode dar errado
- **"Muitas buscas seguidas"**: o serviço gratuito (tikwm) aceita cerca de 1 busca por segundo. O app tenta de novo sozinho uma vez.
- **Sem botão HD**: o próprio post não tem versão HD; ele baixa a melhor disponível.
- **Link expirado**: os links dos arquivos duram pouco. Se o download falhar depois de muito tempo com a tela aberta, busque de novo.
- **Carrossel de fotos**: aparece uma grade; toque em cada foto para salvar.
- **Vídeos privados, removidos, lives e links de perfil** não funcionam.
- **O serviço tikwm pode sair do ar ou mudar a API.** Nesse caso só o `worker.js` precisa ser ajustado.
- **Histórico** fica só no aparelho e some se você limpar os dados do Safari.
- Use para baixar seus vídeos ou para uso pessoal. Repostar vídeos de outras pessoas pode violar direitos autorais e os termos do TikTok.
