# Revisão defensiva da NOVA Vitrine

### 1. Veredito Inicial (Pré-Correção)

**REPROVADO.** Base de comparação `f36d98d`. Os caminhos antigos abaixo referem-se a essa revisão. O preço e o estoque não eram garantidos por uma transação de servidor. A vitrine e o painel interno recebiam dados em excesso. A permissão de lojista dependia da coincidência entre identificador de loja e de usuário.

A revisão inicial encontrou uma regra específica de titularidade em `firestore.rules:142–145` para leitura do perfil e restrições de dono nas escritas. Não houve demonstração de leitura cruzada de perfis privados, elevação de qualquer cliente a dev, vazamento de uma chave administrativa ou execução de código. As lacunas confirmadas e os riscos potenciais foram separados. O trabalho foi realizado no repositório e em ambientes locais descartáveis.

### 2. Relatório Completo de Vulnerabilidades e Reprovações

Cada verificação descreve o resultado esperado em ambiente controlado. Não são fornecidas instruções para contornar controles.

| ID e título | Localização anterior | Categoria | Motivo da reprovação | Correção aplicada | Verificação defensiva |
| --- | --- | --- | --- | --- | --- |
| CRÍTICA · CRIT-01 · Total sem fonte confiável | `js/views/shop.js` em `checkoutView`, `firestore.rules:345–372` | Lógica de Negócio/Concorrência | Itens e totais eram montados pelo navegador. A regra só verificava parte do formato. | `nv.checkout` recompõe itens, preços vigentes, promoção, cupom, frete informativo e destinatário. O total é coluna gerada. | Total divergente é recusado e nenhum pedido é gravado. |
| CRÍTICA · CRIT-02 · Reserva e repetição | `checkoutView`, `js/views/admin.js` em `productForm`, `firestore.rules:327–336` | Lógica de Negócio/Concorrência | Não havia baixa automática nem vínculo único de repetição. A contagem de cupom dependia de gravação do cliente. | Transação com bloqueios, agregação dos componentes de combos, versão de edição, limite por comprador e unicidade de comprador e pedido de repetição. | Repetir o mesmo pedido mantém ID e saldo. Cancelar duas vezes repõe o saldo uma vez. Corrida entre conexões continua pendente. |
| ALTA · ALTA-01 · Dados operacionais no catálogo | `firestore.rules:73–80, 191–206, 229–263`, `js/views/admin-perfil.js` | Segredos/Dados | A leitura de vitrines incluía chave PIX, UID do dono, produtos inativos e saldos internos. | `storefront`, `products_read`, `combo_read`, `owner_payment` e grants por coluna. O público autenticado vê disponibilidade. PIX configurado chega ao comprador na confirmação do pedido. | Conferir colunas, lojas suspensas e ausência de PIX de terceiros na listagem. |
| ALTA · ALTA-02 · Modelo rígido de titularidade | `firestore.rules:12, 148–169, 229–259`, `js/state.js` em `loadProfile` | Auth/AuthZ | O modelo de uma loja por UID impedia delegação restrita e múltiplas lojas por titular. É uma lacuna de autorização para a migração. | `own_profile`, `own_links`, `nv.member`, `nv.account` e `nv.manage`. Papel atribuído apenas em vínculo. E-mail permanece no Auth. | Um dono com duas lojas, outro dono, operador removido e perfil independente. |
| ALTA · ALTA-03 · Acesso dev amplo | `firestore.rules:45–55, 73–88, 359–362`, `js/dev/access.js` em `registerDev`, `js/dev/tabs.js` | Auth/AuthZ | Dev podia ler pedidos e resgates globais e cadastrar outros devs pelo painel. A autorização antiga existia, mas era ampla. | `nv.developers` provisionado fora do app, `nv.platform` com indicadores agregados, sem perfil nem listagem de pedidos. As rotas validam a consulta antes da exibição. | Cliente e operador sem acesso global. Dev sem acesso operacional. Revogação vale na próxima consulta. |
| ALTA · ALTA-04 · Alterações de catálogo sem contrato | `firestore.rules:261–269, 322–336`, `js/views/admin.js` nos três formulários | Injeção/Validação | As regras de escrita de produtos, combos e cupons não repetiam os controles dos formulários. | Restrições de tipo e faixa, imagens limitadas, componentes distintos da própria loja e controle de versão. | Rejeitar quantidade inválida, componente de outra loja e atualização obsoleta. |
| ALTA · ALTA-05 · Fluxo do pedido | `firestore.rules:373–375`, `js/views/admin.js` em `tabPedidos` | Lógica de Negócio/Concorrência | O conjunto de status permitido não definia transições ou estados terminais. | `nv.advance` exige vínculo atual, transição válida e atualização atômica de reservas. | Recusar salto de etapa e mudança após entrega. |
| ALTA · ALTA-06 · Resíduos de sessão | `js/firebase.js` em `persistentLocalCache`, `js/state.js`, `js/shipping.js` em `mountShipping` | Segredos/Dados | Dados privados podiam permanecer no dispositivo, inclusive CEP sem separação por usuário. | Sessão por aba, limpeza ao sair, revalidação de identidade, `nv.verified` com sessão ativa e controle de consultas atrasadas. | Conferir logout, retorno à aba e revogação. Dispositivos com a versão antiga exigem validação específica. |
| MÉDIA · MED-01 · Avaliação e autoria | `firestore.rules:209–227, 284–319`, `js/views/social.js` | Lógica de Negócio/Concorrência | A regra antiga não comprovava a presença daquele produto no pedido entregue. Nome do autor vinha do cliente e o documento continha referência ao pedido. | `nv_can_review` verifica a compra do item. `nv_reviews` e `nv_questions` usam autoria genérica e sinalizam se é do usuário atual. | Somente um comprador com entrega do produto pode avaliar. Consultas públicas não retornam autor ou pedido. |
| MÉDIA · MED-02 · Campos e consentimento | `firestore.rules:106–132`, `js/views/auth.js`, `js/util.js` em `bindForm` | Injeção/Validação | Documento era verificado por tamanho no banco, CEP aceitava tamanho parcial, versão de aceite era livre e validação HTML era desativada. | Dígitos verificadores, campos delimitados, idade e versão de aceite no banco. Validação HTML e mensagens seguras nos formulários. | Cadastro sem confirmação, documento inválido ou idade incompatível é recusado. Identidade civil e consentimento real ainda dependem dos processos externos. |
| MÉDIA · MED-03 · Dados pessoais versionados | `js/legal-config.js`, `.gitignore` | Segredos/Dados | O rodapé incluía documento e contatos pessoais fixos. Esse uso era explicitamente público. Faltava separação por ambiente. | Variáveis públicas autorizadas, exclusão de arquivos privados do Git e do envio Vercel. | Conferir aprovação dos dados. A mudança não elimina histórico Git nem cópias anteriores. |
| MÉDIA · MED-04 · Coleta local e ferramentas de teste | `js/telemetry.js` em `installTelemetry`, `js/dev/export.js`, `js/dev/seed.js`, `js/dev/tools.js` | Segredos/Dados | Coleta genérica de erros e objetos com exportação local, além de geração de registros de teste em ambiente operacional. | Remoção dos interceptadores, exportação e ferramentas de falha da distribuição. Mensagens de erro por lista permitida. | Conferir ausência dos módulos e de conteúdo sensível no console. |
| MÉDIA · MED-05 · Distribuição e PWA | `sw.js` em `networkFirst`, `firebase.json`, `vercel.json`, `index.html` | Config/Rede/Deps | Cache genérico de recursos externos, hospedagem na raiz, política de origem voltada ao backend antigo e ausência de proteção explícita contra enquadramento. | Arquivos públicos permitidos em `dist/`, CSP por origem, cabeçalhos HTTP, dependências fixadas e worker com cache local fechado. | Build de teste não inclui dados privados. Cache offline validado. Conferir cabeçalhos reais após o deploy. |
| MÉDIA · MED-06 · Limites de uso | `firestore.rules` em `orders`, `questions`, `coupons` e `wishlist` | Lógica de Negócio/Concorrência | Ausência de limites de frequência por operação no código. | `nv.consume`, cota de tentativas e limite de pedidos pendentes por comprador e loja. | Consulta de cupom acima da cota é recusada. Verificar limites de Auth e rede no provedor. |
| BAIXA · BAI-01 · Retorno após login | `js/router.js` em `render` e `match`, `js/card-preview.js` | Falha Boba/Descuido | Destino lido do armazenamento sem nova validação. A gravação normal usava hash local. Segmentos inválidos podiam interromper a rota. | Lista de fragmentos internos, validação de segmentos e descarte de respostas antigas. | Confirmar navegação interna e página indisponível para rota inválida. |
| BAIXA · BAI-02 · Referência em nova aba | `js/consent.js` em `links` | Falha Boba/Descuido | Links já usavam noopener, mas não suprimiam a referência. | `noopener noreferrer` e política de referência global. | Conferir todos os links com destino em nova aba. |

### 3. Arquivos Alterados e Ajustes de Contrato

| Arquivo | Mudança |
| --- | --- |
| `supabase/migrations/20261217000100_nova.sql` | Tabelas, RLS, grants, funções, transações, papéis e validações. |
| `js/supabase-config.js`, `js/supabase.js`, `js/data.js` | Configuração pública, Auth PKCE e acesso ao Postgres com descarte de respostas obsoletas na interface. |
| `js/app.js`, `js/router.js`, `js/state.js` | Inicialização, rotas, identidade, encerramento e carrinho. |
| `js/views/auth.js`, `js/consent.js` | Login, OAuth, confirmação, senha, perfil e consentimento. |
| `js/views/conta.js`, `js/views/criar-loja.js` | Perfil privado, seleção e criação de lojas. |
| `js/views/admin.js`, `js/views/admin-perfil.js`, `js/views/admin-perguntas.js` | Permissões, estoque e catálogo, dados comerciais, PIX e atendimento. |
| `js/views/shop.js`, `js/views/catalog.js`, `js/views/social.js` | Checkout, disponibilidade, busca e autoria verificada. |
| `js/views/dev.js`, `js/flags.js` | Consulta privilegiada, moderação e flags. |
| `js/rebuy.js`, `js/recent.js`, `js/recentbar.js`, `js/wishlist.js` | Recompra, histórico por aba e favoritos por titular. |
| `js/shipping.js`, `js/timeline.js`, `js/filters.js` | CEP por conta, datas e disponibilidade. |
| `js/card-preview.js`, `js/util.js`, `js/pwa.js` | Validação, imagens, mensagens e navegação. |
| `js/legal.js`, `js/legal-config.js`, `js/views/legal.js` | Informações públicas e política atualizada para revisão. |
| `js/firebase-config.js`, `js/firebase.js`, `js/sdk.js` | Removidos os clientes anteriores. |
| `js/telemetry.js`, `js/chaos.js`, `css/dev.css` | Removidos monitor, simulador e estilos do painel antigo. |
| `js/dev/access.js`, `js/dev/export.js`, `js/dev/mirror.js`, `js/dev/palette.js`, `js/dev/popularity.js`, `js/dev/ranking.js`, `js/dev/seed.js`, `js/dev/tabs.js`, `js/dev/tools.js` | Removidos módulos do painel antigo. Moderação e cálculo de prioridade passam ao Postgres. |
| `firebase.json`, `firestore.rules` | Configuração isolada para bloquear o legado no corte. |
| `index.html`, `sw.js`, `vercel.json`, `scripts/build.mjs` | Origem, cache, cabeçalhos, servidor local e distribuição. |
| `package.json`, `package-lock.json`, `.env.example`, `.gitignore`, `.vercelignore` | Dependências e exclusão dos dados de trabalho. |
| `scripts/legacy.mjs`, `scripts/legacy.sql` | Conversão offline e transferência transacional. |
| `tests/db.mjs`, `tests/isolation.test.mjs`, `tests/legacy.test.mjs`, `tests/build.test.mjs`, `tests/browser.py` | PostgreSQL em memória, permissões, transferência, conteúdo publicado e navegador. |
| `README.md`, `docs/transferencia.md`, `docs/seguranca.md` | Operação, corte e esta revisão. |

O ajuste já existente em `css/styles.css` foi preservado. A versão do worker passou da revisão local 23 para 24 com hash de conteúdo. Os contratos de papéis, cargas, IDs, atualização de tela e encerramento do legado estão descritos no [README](../README.md) e no [procedimento de transferência](transferencia.md).

### 4. Veredito Final (Pós-Correção)

**REPROVADO para entrada em produção.** A ligação ao Supabase hospedado foi verificada. Permanecem pendentes a homologação dos fluxos reais de Auth, a validação entre contas, a concorrência, a transferência dos dados, o teste de dispositivos com cache legado, o deploy e o encerramento do acesso antigo.

Em 17/12/2026, as consultas de metadados ao banco hospedado confirmaram as 15 tabelas com RLS, 12 políticas e 5 funções públicas da aplicação com execução restrita aos clientes autenticados. O papel anônimo não tem acesso às tabelas da aplicação e o autenticado não pode escrever diretamente nelas. As definições de colunas, funções, índices, restrições e políticas foram comparadas com as da migração local. A Data API expõe apenas `public`.

A segunda migração retirou dos clientes a permissão de executar diretamente `public.rls_auto_enable()`. O gatilho de DDL continuou ativo. O verificador de segurança do banco retornou zero erros e zero alertas. Os três itens informativos correspondem às tabelas internas `nv.developers`, `nv.dev_notes` e `nv.rate_limits`, com RLS sem políticas de acesso direto. Essa verificação não cobre o login nos provedores nem o envio de e-mails.

A terceira migração removeu privilégios automáticos residuais dos papéis da API nas tabelas futuras, inclusive `TRUNCATE`. Em 17/12/2026, a consulta de privilégios padrão no projeto hospedado confirmou o resultado. As permissões das tabelas da aplicação permaneceram iguais. Uma consulta de cabeçalhos sem sessão ao endpoint de perfis retornou HTTP 401.

A suíte local executou dez testes, incluindo as permissões de novos objetos. O navegador percorreu o fluxo em 390 e 1366 px com respostas sintéticas da API, além do teste offline com worker real. A verificação de OAuth cobriu visibilidade, identificação do provedor, PKCE e destino de retorno até a saída da aplicação. O build isolado passou. A geração de produção está bloqueada pelos dados públicos de identificação e contato pendentes. O npm audit não apontou vulnerabilidades conhecidas na árvore instalada. Não há lint nem verificação estática de tipos configurados.

### 5. Pendências Externas e Testes em Ambiente Real

- Validar em projeto dedicado o esquema `nv` fora da API, privilégios efetivos, confirmação e recuperação por e-mail, OAuth, renovação, revogação, proteção de senha, limites de Auth, MFA para administradores e restrições de rede. Se ativar CAPTCHA, integrar o desafio ao cliente antes de exigir tokens.
- Repetir com duas contas e duas lojas independentes, um operador e um dev. Verificar titularidade, perfis, dados de pagamento, cupons, permissões removidas, loja suspensa e troca de contas com abas abertas.
- Simular em homologação compras simultâneas para a última unidade, produto e combo em conjunto, repetição após perda de rede, cancelamento e alteração concorrente de preço ou estoque. Conferir dados paginados com volume real.
- Confirmar política de retenção, dados legais, recuperação de backup, conciliação de identidade, inventário, pedidos e transição das PWAs antigas. Testar CSP, HTTPS e cache no domínio real.
- Não foram identificados no fluxo implementado processamento bancário, webhooks, servidor de download de URL ou bucket Storage. A configuração efetiva de serviços remotos ficou fora do teste local.

O isolamento segue a orientação de [RLS do Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security). A verificação da sessão segue a [documentação de sessões](https://supabase.com/docs/guides/auth/sessions). Para o ambiente de publicação, confira as [chaves de API](https://supabase.com/docs/guides/api/api-keys) e a [lista de implantação](https://supabase.com/docs/guides/deployment/going-into-prod).
