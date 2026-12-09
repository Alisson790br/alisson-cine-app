# PMOC Pro

App web (PWA) para iPhone: gestão de PMOC, equipamentos de ar-condicionado, ordens de serviço com checklist, fotos e assinatura, agenda de manutenções, etiquetas QR e PDFs.

Instalar: abra https://alisson790br.github.io/alisson-cine-app/pmoc/ no Safari → Compartilhar → Adicionar à Tela de Início.

Os dados ficam no aparelho (IndexedDB). Use Mais → Fazer backup.

## Publicar nova versão
Mudar o número nos 3 lugares (iguais): `APP_VERSION` no index.html, `version.json` e `C` no sw.js. Ao abrir (ou voltar para) o app, ele compara com `version.json` e se atualiza sozinho; se houver algo sendo digitado, mostra o botão "Atualizar".
