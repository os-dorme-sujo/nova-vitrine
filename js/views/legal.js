// Termos de Uso e Política de Privacidade. Modelos de texto: revise com um(a) advogado(a) antes de publicar.
import { LEGAL, LEGAL_VERSION } from '../legal.js';
import { esc } from '../util.js';

const who = () => {
  const name = LEGAL.legalName ? esc(LEGAL.legalName) : '<span class="legal-missing">[razão social em js/legal-config.js]</span>';
  const doc = LEGAL.document ? esc(LEGAL.document) : '<span class="legal-missing">[CNPJ/CPF]</span>';
  const addr = LEGAL.address ? esc(LEGAL.address) : '<span class="legal-missing">[endereço]</span>';
  return { name, doc, addr };
};
const channel = () => {
  const mail = LEGAL.dpoEmail || LEGAL.supportEmail;
  return mail ? `<a href="mailto:${esc(mail)}">${esc(mail)}</a>` : '<span class="legal-missing">[e-mail em js/legal-config.js]</span>';
};
const section = (n, title, body) => `<section><h2>${n}. ${title}</h2>${body}</section>`;
const ul = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const page = (title, intro, sections) => `
  <article class="page legal-doc">
    <a class="back" href="#/">&larr; Voltar</a>
    <h1>${title}</h1>
    <p class="muted small">Versão ${esc(LEGAL_VERSION)}</p>
    ${intro}
    ${sections.join('')}
  </article>`;

export function termsView({ root }) {
  const { name, doc, addr } = who();
  root.innerHTML = page('Termos de Uso', `<p>Estes Termos regulam o uso da plataforma NOVA Vitrine, operada por ${name} (CNPJ/CPF ${doc}), com sede em ${addr}. Ao criar uma conta ou usar a plataforma, você declara ter lido e aceitado estes Termos e a <a href="#/privacidade">Política de Privacidade</a>.</p>`, [
    section(1, 'O que é a NOVA Vitrine', `<p>É uma plataforma que reúne vitrines de lojas de moda ("Lojistas") e permite que consumidores ("Clientes") conheçam produtos, montem pedidos e acompanhem a entrega. A venda é feita pelo Lojista, que é o fornecedor responsável pela oferta, preço, estoque, entrega e documento fiscal. A plataforma não vende os produtos.</p>`),
    section(2, 'Cadastro e idade mínima', ul([
      'O cadastro exige informações verdadeiras e atualizadas. A senha é pessoal e não deve ser compartilhada.',
      'O cadastro é permitido a partir de 14 anos. Entre 14 e 17 anos, é necessária a autorização do responsável legal, declarada no cadastro.',
      'Para abrir uma loja é preciso ter 18 anos ou mais.',
    ])),
    section(3, 'Pedidos, pagamento e entrega', ul([
      'O pedido é enviado ao Lojista, que o confirma, separa e envia. O andamento aparece em "Meus pedidos".',
      'O pagamento é combinado diretamente com o Lojista, por exemplo via PIX. A plataforma não processa pagamentos nem guarda dados de cartão.',
      'O prazo e o frete exibidos são estimativas por região do CEP. Os valores e prazos finais são combinados com o Lojista.',
      'Preços, estoque e descrições são de responsabilidade do Lojista e podem mudar sem aviso, respeitado o pedido já confirmado.',
    ])),
    section(4, 'Direito de arrependimento (art. 49 do CDC)', `<p>Em compras feitas pela internet, o Cliente pode desistir em até 7 dias corridos, contados da assinatura do contrato ou do recebimento do produto, sem precisar justificar. Nesse caso, os valores pagos devem ser devolvidos integralmente e de imediato, incluindo o frete. Para exercer o direito, entre em contato com o Lojista ou pelo canal ${channel()}. Quando for necessário, a plataforma encaminha a solicitação ao Lojista.</p>`),
    section(5, 'Avaliações, perguntas e conteúdo publicado', ul([
      'Avaliações e perguntas devem ser verdadeiras, respeitosas e sem conteúdo ilícito, ofensivo ou que exponha dados de terceiros.',
      'Você mantém a autoria do que publica e autoriza a exibição na plataforma. Conteúdo que viole estes Termos pode ser removido.',
      'Avaliações de produtos são permitidas a quem recebeu o produto naquela loja.',
    ])),
    section(6, 'Obrigações do Lojista', ul([
      'Informar com clareza os dados do produto, preço, frete, prazo, condições de pagamento e a própria identificação (nome ou razão social, CNPJ/CPF, endereço e contato), conforme o CDC e o Decreto 7.962/2013.',
      'Atender o Cliente de forma facilitada, responder perguntas, processar pedidos de arrependimento e emitir o documento fiscal quando exigido.',
      'Tratar os dados pessoais recebidos nos pedidos apenas para realizar a entrega e cumprir obrigações legais, respeitando a LGPD. Nesse tratamento o Lojista é controlador dos dados.',
    ])),
    section(7, 'Condutas proibidas', ul([
      'Usar a plataforma para fraude, venda de produtos ilícitos ou falsificados, ou violação de direitos de terceiros.',
      'Tentar acessar dados de outros usuários, contornar controles de segurança ou sobrecarregar o serviço.',
    ])),
    section(8, 'Propriedade intelectual', '<p>A marca, o código e o design da NOVA Vitrine pertencem ao responsável pela plataforma. Fotos e textos das lojas pertencem aos respectivos Lojistas, que declaram ter direito de usá-los.</p>'),
    section(9, 'Responsabilidade', '<p>Fazemos o possível para manter o serviço disponível, mas ele pode sofrer interrupções. Nada nestes Termos afasta a responsabilidade que a lei, em especial o CDC, atribui ao fornecedor e ao prestador de serviços.</p>'),
    section(10, 'Suspensão e encerramento', '<p>Você pode pedir a exclusão da conta a qualquer momento pelo canal de privacidade. Contas que violem estes Termos podem ser suspensas, com direito de explicação.</p>'),
    section(11, 'Alterações', '<p>Podemos atualizar estes Termos. A versão vigente e sua data aparecem no topo desta página. Mudanças relevantes serão comunicadas e, quando necessário, será pedido novo aceite.</p>'),
    section(12, 'Lei aplicável e foro', '<p>Aplica-se a lei brasileira. Para relações de consumo, fica eleito o foro do domicílio do consumidor.</p>'),
    section(13, 'Contato', `<p>Dúvidas sobre estes Termos: ${channel()}.</p>`),
  ]);
}

export function privacyView({ root }) {
  const { name, doc, addr } = who();
  root.innerHTML = page('Política de Privacidade', `<p>Esta política explica como ${name} (CNPJ/CPF ${doc}), com sede em ${addr}, trata dados pessoais na NOVA Vitrine, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018, "LGPD").</p>`, [
    section(1, 'Controlador e encarregado', `<p>O controlador é o responsável identificado acima. O canal para assuntos de privacidade${LEGAL.dpoName ? ` (encarregado: ${esc(LEGAL.dpoName)})` : ''} é ${channel()}.</p>`),
    section(2, 'Dados que tratamos', ul([
      '<strong>Conta:</strong> nome, e-mail e senha (gerenciada pelo Supabase Auth) ou acesso pela sua conta Google ou Apple.',
      '<strong>Idade e consentimentos:</strong> data de nascimento, autorização do responsável (quando aplicável), data e versão do aceite dos Termos e preferência de e-mail.',
      '<strong>Entrega e contato:</strong> telefone, endereço e CEP.',
      '<strong>Lojistas:</strong> CPF ou CNPJ e os dados públicos da loja (nome, endereço, telefone, horário, cidade, logotipo). Se configurada, a chave PIX é exibida ao comprador no pagamento do pedido.',
      '<strong>Pedidos:</strong> itens, valores, cupom, observação e os dados de entrega informados.',
      '<strong>Atividade:</strong> favoritos, avaliações e perguntas (exibimos apenas o primeiro nome e a inicial do sobrenome).',
    ])),
    section(3, 'Finalidades e bases legais', ul([
      '<strong>Execução de contrato (art. 7º, V):</strong> criar a conta, processar e acompanhar pedidos e permitir a entrega.',
      '<strong>Obrigação legal (art. 7º, II):</strong> guardar registros de pedidos pelos prazos fiscais e verificar a idade mínima.',
      '<strong>Legítimo interesse (art. 7º, IX):</strong> segurança, prevenção a fraudes e melhoria do serviço, sempre com o mínimo de dados.',
      '<strong>Consentimento (art. 7º, I):</strong> e-mails de novidades e ofertas, que você pode desativar a qualquer momento.',
      '<strong>Exercício regular de direitos (art. 7º, VI):</strong> defesa em processos judiciais, administrativos ou arbitrais.',
    ])),
    section(4, 'CPF e CNPJ', '<p>O CPF ou CNPJ do Lojista é usado exclusivamente para emissão de comprovante fiscal e prevenção a fraudes. Fica no perfil privado do titular e não aparece na vitrine pública.</p>'),
    section(5, 'Com quem compartilhamos', ul([
      '<strong>Lojista:</strong> recebe os dados do pedido (nome, telefone, endereço e itens) para entregar e emitir o documento fiscal.',
      '<strong>Supabase:</strong> hospeda os dados e a autenticação, como operador, podendo tratá-los fora do Brasil, com as garantias contratuais do provedor (art. 33 da LGPD).',
      '<strong>Equipe técnica da plataforma:</strong> pessoas autorizadas podem consultar pedidos para suporte, prevenção a fraudes e auditoria.',
      '<strong>Autoridades:</strong> quando exigido por lei ou ordem judicial.',
      'Não vendemos dados pessoais.',
    ])),
    section(6, 'Por quanto tempo guardamos', '<p>Mantemos sua conta enquanto ela estiver ativa. Registros de pedidos são guardados pelo prazo exigido pela legislação tributária e para defesa em processos. Ao excluir a conta, eliminamos os dados pessoais ou os anonimizamos, exceto o que a lei obrigar a manter.</p>'),
    section(7, 'Seus direitos (art. 18 da LGPD)', `${ul([
      'Confirmação da existência de tratamento e acesso aos dados.',
      'Correção de dados incompletos, inexatos ou desatualizados.',
      'Anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desconformidade.',
      'Portabilidade dos dados e informação sobre o compartilhamento.',
      'Revogação do consentimento e oposição a tratamentos.',
    ])}<p>Para exercer seus direitos, escreva para ${channel()}. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</p>`),
    section(8, 'Crianças e adolescentes', '<p>Não aceitamos cadastro de menores de 14 anos. Entre 14 e 17 anos, o cadastro exige a autorização do responsável legal, e o tratamento dos dados observa o melhor interesse do adolescente (art. 14 da LGPD).</p>'),
    section(9, 'Segurança', '<p>Usamos conexão segura (HTTPS), controle de acesso por conta e regras que limitam cada usuário aos próprios dados e a lojista apenas aos pedidos da sua loja. Em caso de incidente com risco relevante, comunicaremos os titulares e a ANPD, conforme a lei.</p>'),
    section(10, 'Armazenamento no seu dispositivo', '<p>Usamos o armazenamento do navegador apenas para o funcionamento do app: sessão, carrinho, produtos recentes e CEP na aba, verificador temporário de login e cache de arquivos da interface. Não usamos cookies de publicidade. Os provedores de login podem usar cookies próprios.</p>'),
    section(11, 'Alterações', '<p>Podemos atualizar esta política. A versão vigente e sua data aparecem no topo desta página.</p>'),
  ]);
}
