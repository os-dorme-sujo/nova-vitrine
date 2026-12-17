# Transferência e corte

O migrador é offline e não acessa contas externas. Requer uma exportação autorizada e normalizada dos documentos do Firestore e uma associação de identidades conferida pelo responsável. Não consome diretamente arquivos binários de backup. Não importe senhas, hashes, tokens, privilégios dev, dados de teste nem chaves privadas.

## Preparar a homologação

1. Faça backup protegido e confira a restauração. Registre a versão do código, a quantidade de registros e os totais por loja. Prepare uma janela de manutenção. Não use dados de produção para testes destrutivos.
2. Crie as identidades no Supabase por convite ou cadastro confirmado. O titular conclui o perfil e aceita a versão atual dos termos. Os titulares antigos devem concluir como clientes antes da transferência. O importador vincula as lojas antigas. Não atribua a uma pessoa um novo UUID pela simples coincidência do nome, do documento ou de um e-mail digitado em um perfil.
3. Concilie a identidade de origem usando a exportação administrativa de Auth e o vínculo de titularidade. Confira os comprovantes dos pedidos, descontos, clientes, itens e saldos. Encerre ou concilie separadamente os pedidos ainda em andamento. Confira se cada compra aponta para itens daquela loja. Estoque importado é o saldo final conciliado.
4. Em pasta protegida e ignorada pelo Git, prepare `private-data/legacy.json` com os seis vetores abaixo. Datas e horas devem ser ISO 8601 com fuso. Converta timestamps do Firestore na preparação. Valores monetários são centavos inteiros. Preserve os IDs legados como strings no export. Use vetores vazios para coleções sem registros.

| Vetor | Formato |
| --- | --- |
| `accounts` | `uid` antigo, `supabaseId` confirmado, `authEmail` verificado na origem, `verified` verdadeiro após conferência, `address`, `phone` e `cep` opcionais. O destino preserva os campos já preenchidos. |
| `stores` | Campos comerciais de `stores/{uid}`, incluindo `id`, `ownerId`, `active`, `name`, `style` e o `document` obtido de forma autorizada do perfil do titular. Os vetores aninhados `products`, `combos` e `coupons` seguem os campos anteriores em camelCase. Inclua o `id` dos itens e o `code` dos cupons. |
| `orders` | Campos de pedido antigos com `id`, `storeId`, `customerId`, `customer`, `items`, `subtotal`, `discount`, `total`, `createdAt`, `status` entregue ou cancelado e `reconciled` verdadeiro somente após conferência externa. |
| `wishlist` | `uid`, `storeId` e `productId` de cada favorito. |
| `reviews` | `uid` do autor confirmado, `orderId`, `storeId`, `productId`, `rating`, `comment` e `createdAt`. Exige produto individual entregue ao autor. |
| `questions` | `authorId`, `storeId`, `productId`, `text`, `createdAt`, `answer` e `answeredAt`. |

5. Execute `node scripts/legacy.mjs`. O destino é `private-data/import.sql`, criado sem sobrescrever arquivos. O conteúdo hexadecimal é reversível e contém dados pessoais. Proteja ambos os arquivos, inclusive em backups. Nenhum deles faz parte da distribuição.
6. Revise o arquivo em ambiente privado. Execute uma vez em homologação, via conexão administrativa com TLS e sem registro dos valores de entrada. A transação confere o e-mail confirmado do perfil de destino e aplica as restrições. A tabela privada `nv.legacy_cutover` impede reaplicação. Em caso de falha, reverta a transação, corrija o export e gere outro arquivo protegido.
7. Confira totais monetários, quantidades, vínculos, cupons usados, PIX, favoritos e acesso por loja e comprador. Registros sem referência ou com inconsistências exigem reconciliação antes da transferência. As URLs antigas de produto e loja mudam porque recebem novos UUIDs. Preserve um inventário privado para reconciliação. Não publique uma tabela de correspondência entre UIDs e perfis.

O importador não transporta sessões, poderes de equipe, avaliações gerais de loja sem tela ativa, ranking, flags, notas internas, contadores antigos de resgate ou estimativas históricas de frete. Reconfigure os controles administrativos após revisão. Os resgates são recalculados por pedidos. Revise manualmente imagens legadas fora dos formatos aceitos, produtos excluídos e referências históricas a itens de combo.

## Entrada em produção

Após homologar, bloqueie novas escritas no legado, faça o último backup e reconcilie diferenças antes de executar a transferência em produção. Mantenha o domínio sob manutenção até validar o novo backend. Publique somente a distribuição validada. Aplique as regras de encerramento de `firestore.rules` no projeto Firebase correto e revogue as sessões, provedores, acessos e recursos antigos quando a transição estiver concluída. Revise também Storage, IAM e hospedagem antigos. A edição do repositório não desativa serviços remotos.

Em aparelhos que usaram a versão anterior, trate os bancos locais do Firebase, sessões antigas e caches ainda ativos como dados residuais. Planeje a limpeza dos dados da origem dedicada na transição. Teste abas e PWAs instaladas antes do corte, incluindo clientes que ficaram offline. O novo worker só remove caches versionados da própria aplicação. Não apaga bancos IndexedDB compartilhados com outros aplicativos.

Se houver divergência, interrompa as escritas no destino, preserve o registro das mudanças e restaure o último estado conciliado em ambiente isolado. Não reabra o serviço anterior com as permissões inseguras. Remova os arquivos de trabalho privados de acordo com a política de retenção adotada.
