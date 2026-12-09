# Aplicação do tema cinza e azul

> Plano para executar nesta sessão por autorização explícita do usuário.

**Objetivo:** Aplicar ao projeto NOVA Vitrine o estilo de base cinza escura com destaque azul da identidade visual aprovado na prévia, preservando fluxos e regras atuais.

**Arquitetura:** Manter o tema central em `css/theme-nova.css` e propagar os mesmos tokens para o painel técnico e para os metadados/offline da PWA. Alterar o ícone do carrinho na navegação via SVG inline já usado pelo projeto.

**Arquivos:** `css/theme-nova.css`, `css/dev.css`, `index.html`, `manifest.webmanifest`, `sw.js`, `js/util.js`, `js/app.js`. Não mudar rotas, Firebase, regras de negócio ou segurança.

**Cuidados:** Preservar o azul do símbolo da marca; garantir contraste azul/fundo; evitar resíduos azul-marinho em superfícies; atualizar cache offline; conferir responsividade e movimento reduzido.

## Etapas

- [x] Atualizar tokens e superfícies globais para cinza escuro e azul.
- [x] Alinhar painel técnico, tema de instalação e tela offline da PWA.
- [x] Substituir o ícone de sacola por carrinho sem alterar o rótulo acessível nem as rotas.
- [x] Atualizar a prévia anotada para exibir o mesmo ícone.
- [x] Executar `git diff --check`, verificações de sintaxe JS e validação JSON; registrar que a conferência visual no navegador e a captura das imagens do manifesto continuam pendentes.

