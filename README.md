# NOVA Vitrine

PWA multi-tenant de catálogo e estoque para lojas de moda. JavaScript puro (módulos ES), Firebase Auth e Firestore via CDN, sem etapa de build.

## Configuração

1. Crie um projeto no Firebase, ative Authentication (e-mail e senha) e Firestore.
2. Registre um app web e cole a configuração em `js/firebase-config.js`.
3. Publique as regras: `firebase deploy --only firestore:rules`.
4. Sirva a pasta por HTTPS (`firebase deploy --only hosting` ou `npx serve .` em localhost). O service worker não funciona em `file://`.

Rotas: `#/login`, `#/cadastro`, `#/lojista`, `#/` (lojas), `#/loja/:id`, `#/carrinho`, `#/checkout/:id`, `#/pedidos` e `#admin` (painel, apenas lojista).

## Modelo de dados

- `users/{uid}`: perfil privado (nome, e-mail, endereço, telefone, role, CPF/CNPJ do lojista).
- `stores/{uid}`: loja pública (nome, estilo, ownerId, active). O id da loja é o uid do lojista.
- `stores/{uid}/products|combos|coupons/{id}`: catálogo. Valores em centavos.
- `stores/{uid}/coupons/{codigo}/redemptions/{clienteUid}`: contador de uso por cliente.
- `orders/{id}`: pedido com itens, totais, cupom e status.

## Segurança

A proteção de `#admin` no cliente é só conveniência de interface. O isolamento real está em `firestore.rules`: só o dono escreve na própria loja, só ele lê e altera status dos pedidos dela, e o limite de uso de cupom por cliente é validado no servidor.

## Limitações conhecidas

- Os totais do pedido são calculados no cliente. As regras não conseguem recalcular preços de uma lista de itens, então um cliente malicioso poderia gravar um total menor. Para fechar isso, mova a criação do pedido para uma Cloud Function (exige plano Blaze).
- O estoque não é baixado automaticamente ao confirmar o pedido, pelo mesmo motivo. O lojista ajusta o estoque no painel.
- Imagens são enviadas do computador, reduzidas no navegador (máx. 900 px, JPEG, cerca de 100 mil caracteres cada) e gravadas em Base64 no próprio documento do produto, junto com uma miniatura (`thumb`). O limite do Firestore é 1 MiB por documento, então são no máximo 5 imagens por produto. A listagem da vitrine baixa o documento inteiro de cada produto; se o catálogo crescer, mova as fotos grandes para uma subcoleção.
- Pagamento não está integrado: o checkout registra o pedido e a combinação de pagamento é feita com a loja.
- A fonte URW Gothic Demi só é usada se estiver instalada no dispositivo. Para embutir, adicione o arquivo `.woff2` em `fonts/` e um `src: url()` no `@font-face` de `css/styles.css`. Sem ela, cai para Century Gothic ou similar.

## PWA: instalação, offline e atualização

- `manifest.webmanifest`: standalone, retrato, cores escuras, ícones `any` e `maskable`, 3 atalhos (vitrines, painel, pedidos) e 2 screenshots. Os screenshots em `icons/` foram gerados com lojas de exemplo; troque por capturas reais do app publicado.
- `sw.js`: arquivos locais com cache primeiro e atualização em segundo plano; recursos externos (SDK na gstatic) com rede primeiro. Firestore e Auth não passam pelo service worker: o offline deles é do próprio SDK (`persistentLocalCache`), então preço e estoque nunca saem de um cache do SW.
- Nova versão: mude `VERSION` em `sw.js` a cada deploy. Quem já usa o app vê o banner "Nova versão disponível"; ao tocar em "Atualizar agora" o app recarrega já na versão nova. Se um arquivo novo entrar em `js/` ou `icons/`, inclua-o em `SHELL`.
- `vercel.json`: rewrite de SPA mantido; `sw.js` e `manifest.webmanifest` saem com `no-cache, no-store, must-revalidate`.
- iOS não tem prompt de instalação: o botão "Instalar App" mostra o passo a passo do Safari (Compartilhar, Adicionar à Tela de Início).
