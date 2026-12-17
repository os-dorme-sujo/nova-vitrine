# NOVA Vitrine

PWA em módulos JavaScript com Supabase Auth e Postgres. A distribuição estática inclui o SDK local, a interface e os ícones. A raiz do repositório contém scripts de administração e não deve ser publicada.

## Preparação

1. Use Node 22.12 ou superior e execute `npm ci`.
2. Em um projeto Supabase dedicado de homologação, aplique as [migrações](supabase/migrations/) em ordem. Confira o destino e o histórico com `supabase migration list --remote=<ref>` e pré-visualize com `supabase db push --dry-run --remote=<ref>`. O projeto hospedado Nova vitrine já tem as três migrações registradas em 17/12/2026. Não repita o SQL inicial nele. Exponha apenas `public` pela Data API. Mantenha `nv` fora dos esquemas expostos, inclusive GraphQL.
3. Em Auth habilite confirmação de e-mail, SMTP, limites de requisições, proteção de senhas e política de pelo menos 12 caracteres. Desabilite login anônimo. Configure Google com as credenciais no painel do provedor. Confira a URL de retorno informada pelo Supabase. Use como Site URL a origem de produção HTTPS. Autorize exatamente os retornos da PWA `/?flow=signup`, `/?flow=store`, `/?flow=oauth` e `/?flow=reset` nessa origem. Na homologação local use a origem `http://127.0.0.1:3000`. O e-mail deve preservar o destino de confirmação. Abra o link no mesmo navegador que iniciou o fluxo.
4. Copie `.env.example` para `.env`. Informe a URL canônica `https://<referência>.supabase.co` e a chave pública `sb_publishable_`. Os campos `PUBLIC_*` são exibidos no site. Use somente informações institucionais autorizadas. As credenciais administrativas de banco e de provedores não pertencem ao ambiente da PWA.
5. Execute `npm start` e abra `http://127.0.0.1:3000`. O servidor monta os arquivos em memória. Reinicie após alterações. Sem configuração, a interface fica indisponível. `npm run build` gera `dist/` e falha quando faltam configurações obrigatórias, inclusive a identificação pública. Na Vercel configure essas variáveis por ambiente. Hospede somente `dist/`, com HTTPS e os cabeçalhos de `vercel.json`.

### Configuração do projeto hospedado

O arquivo [supabase/config.toml](supabase/config.toml) separa a origem local da origem de produção `https://nova-vitrine-two.vercel.app`. A CLI 3.6.0 seleciona o bloco `remotes.production` pela referência do projeto. Confira o destino e as diferenças com `supabase config diff --remote=<ref>` antes de sincronizar. O projeto de produção permite os quatro retornos HTTPS da Vercel. Para testar retornos em localhost, use um projeto de homologação com os endereços locais.

Novas tabelas, sequências e funções criadas por `postgres` em `public` precisam de permissões explícitas para os papéis da API. A restrição de execução por `PUBLIC` vale para futuras funções criadas por `postgres` em todos os esquemas. Inclua os privilégios necessários às funções de RLS na mesma migração. O arquivo `.mcp.json` oferece acesso de leitura restrito ao projeto para clientes compatíveis, com autenticação separada.

Para o login com Google na web, cadastre `https://vumejttwfcgdwyiqgwvd.supabase.co/auth/v1/callback` no Google Cloud. Use a origem HTTPS da Vercel e um cliente OAuth do tipo **Aplicativo da Web**. Guarde as credenciais em **Authentication → Sign In / Providers** no Supabase. A tela de login consulta se o Google está ativo a cada abertura. O acesso por e-mail permanece disponível se essa consulta falhar. Antes de abrir o cadastro ao público, configure o envio SMTP e teste confirmação e recuperação de senha.

O empacotamento com esbuild substitui o carregamento do SDK por CDN. Os módulos da aplicação continuam em `js/`. Não edite arquivos de `dist/`. O cache do worker é versionado pelo conteúdo dos arquivos. Adicione arquivos estáticos novos à lista de `scripts/build.mjs`. O modo offline contém a interface. Compras, perfis e operações de loja exigem rede.

## Acesso

A identidade do Auth é confirmada antes do preenchimento de `#/completar` ou `#/completar-loja`. O banco verifica a sessão ativa, a idade declarada e o consentimento. O perfil não tem papel administrativo. Quem interromper o cadastro antes do aceite mantém uma identidade sem acesso aos dados da aplicação. Defina prazo externo para limpar identidades incompletas.

| Papel | Escopo |
| --- | --- |
| Cliente | Perfil e favoritos próprios, vitrines ativas, pedidos próprios e conteúdo social publicado |
| Operador | Catálogo, atendimento e andamento dos pedidos da loja vinculada |
| Dono | Também gerencia cupons, perfil comercial e chave PIX daquela loja |
| Dev | Configurações da plataforma, notas, moderação, prioridade de vitrines e totais agregados |

Use `#/conta` para criar outras lojas e alternar entre vínculos. O CPF/CNPJ do titular permanece no perfil privado e deve ser o mesmo nas lojas criadas por essa conta. O endereço e o telefone comerciais ficam na vitrine. Uma chave PIX configurada para recebimento é compartilhada com o comprador no pedido. Prefira uma chave aleatória. Não há cobrança, confirmação bancária, webhook nem tratamento de cartões. O frete é estimado separadamente.

A criação de loja atribui `owner` em uma transação. A inclusão ou revogação de operadores e devs é administrativa. Confira primeiro os UUIDs do titular confirmado e da loja. As instruções abaixo são modelos parametrizados para conexão administrativa, com os parâmetros vinculados pelo cliente SQL. Não exponha essa conexão ao navegador.

```sql
insert into public.store_members (store_id, user_id, role) values ($1, $2, 'operator');
delete from public.store_members where store_id = $1 and user_id = $2 and role = 'operator';
insert into nv.developers (user_id) values ($1);
delete from nv.developers where user_id = $1;
```

Todas as alterações passam por `public.nv_command`. As funções privilegiadas estão no esquema fechado `nv` e verificam o usuário da sessão. A consulta de dados usa RLS e projeções específicas. O painel dev não cria contas nem acessa perfis, espelhos ou listagens operacionais de terceiros. A prioridade pode ser manual ou recalculada em lote pelas avaliações de produtos e entregas. As telas atualizam após gravações, ao recuperar visibilidade e a cada 30 segundos. A busca global continua limitada aos primeiros 150 produtos. Valide paginação e limites do PostgREST para catálogos e históricos grandes.

Preços e valores são inteiros em centavos. O banco recebe identificadores e quantidades e compara o total calculado com o esperado. Cada checkout tem um UUID de repetição. Produto e componentes de combo disputam o mesmo saldo. O estoque fica reservado até envio ou cancelamento. Os usos dos cupons são derivados dos pedidos não cancelados. Um pedido pendente exige ação da loja, sem expiração automática. O catálogo mantém fotos JPEG limitadas no Postgres e links HTTPS para imagens de combos. Não há bucket Supabase Storage. Evite buckets públicos e revise permissões preexistentes.

## Transição e testes

Leia [a transferência do legado](docs/transferencia.md) e [o relatório de segurança](docs/seguranca.md) antes do corte. O aplicativo não consulta o Firebase. Os dois arquivos de configuração Firebase na raiz servem exclusivamente ao encerramento do acesso anterior e não são publicados.

- `npm test` executa o build isolado e os testes de autorização, transações e importação com PostgreSQL em memória. O arquivo `tests/db.mjs` representa somente as interfaces de Auth necessárias aos testes.
- `npm audit` verifica os pacotes fixados pelo lockfile.
- `tests/browser.py` exige Python com Playwright e Edge local, ou outro canal Chromium em `BROWSER_CHANNEL`. Use exclusivamente o servidor de teste da seção seguinte. O teste intercepta Auth e Data API com dados fictícios no navegador. A verificação offline usa o worker real em um contexto separado sem autenticação.

### Navegador em PowerShell

No primeiro terminal, inicie a aplicação com a configuração isolada abaixo. Não use variáveis reais no teste.

```powershell
$env:PORT = '4275'
$env:SUPABASE_URL = 'https://abcdefghijklmnopqrst.supabase.co'
$env:SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_' + [guid]::NewGuid().ToString('N')
node scripts/build.mjs --serve
```

Em outro terminal execute `python tests/browser.py`. Encerre o servidor de teste ao terminar.
