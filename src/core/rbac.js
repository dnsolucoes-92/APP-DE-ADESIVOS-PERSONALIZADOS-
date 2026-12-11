/* =====================================================================
 * CONTROLE DE ACESSO (Parte 3.2) — matriz de permissões por função.
 * A interface esconde o que a função não pode fazer, mas esconder botão
 * não é segurança: toda escrita passa por `assert` antes de persistir.
 * ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rbac = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PERMISSIONS = {
    'org.manage': 'Configurar a organização',
    'member.manage': 'Gerenciar usuários e funções',
    'product.read': 'Consultar catálogo',
    'product.manage': 'Cadastrar e editar produtos',
    'price_rule.read': 'Consultar regras de preço',
    'price_rule.manage': 'Criar versões de regra de preço',
    'cost.view': 'Ver composição de custo e margem',
    'customer.read': 'Consultar clientes',
    'customer.manage': 'Cadastrar e editar clientes',
    'customer.pii.view': 'Ver dados pessoais completos',
    'quote.read': 'Consultar orçamentos',
    'quote.create': 'Criar orçamentos',
    'quote.send': 'Enviar orçamento ao cliente',
    'quote.discount': 'Aplicar desconto',
    'quote.discount.approve': 'Aprovar desconto acima do limite',
    'quote.approve': 'Registrar aprovação do cliente',
    'quote.convert': 'Converter orçamento em pedido',
    'order.read': 'Consultar pedidos',
    'order.manage': 'Editar condições comerciais do pedido',
    'order.status': 'Avançar status do pedido',
    'order.cancel': 'Cancelar pedido',
    'quote.delete': 'Excluir orçamento',
    'order.delete': 'Excluir pedido sem pagamento',
    'production.read': 'Ver fila de produção',
    'production.update': 'Atualizar etapas e ocorrências',
    'artwork.upload': 'Enviar arte',
    'artwork.approve': 'Aprovar arte tecnicamente',
    'artwork.download': 'Baixar arquivo de arte',
    'payment.record': 'Registrar pagamento',
    'report.view': 'Ver indicadores',
    'audit.read': 'Consultar auditoria'
  };

  var ROLES = {
    platform_admin: {
      label: 'Superadministrador da plataforma',
      description: 'Administração global. Não participa da operação comercial.',
      permissions: ['org.manage', 'member.manage', 'report.view', 'audit.read', 'product.read', 'price_rule.read']
    },
    owner: {
      label: 'Proprietário da empresa',
      description: 'Acesso total à sua organização.',
      permissions: Object.keys(PERMISSIONS)
    },
    admin: {
      label: 'Administrador',
      description: 'Opera tudo, menos trocar regra de preço e mexer em usuários.',
      permissions: ['product.read', 'product.manage', 'price_rule.read', 'cost.view', 'customer.read', 'customer.manage',
        'customer.pii.view', 'quote.read', 'quote.create', 'quote.send', 'quote.discount', 'quote.approve', 'quote.convert',
        'order.read', 'order.manage', 'order.status', 'order.cancel', 'quote.delete', 'order.delete', 'production.read', 'production.update',
        'artwork.upload', 'artwork.approve', 'artwork.download', 'payment.record', 'report.view', 'audit.read']
    },
    sales: {
      label: 'Comercial',
      description: 'Cadastra cliente, orça, negocia e acompanha. Não vê custo nem muda produção.',
      permissions: ['product.read', 'customer.read', 'customer.manage', 'customer.pii.view', 'quote.read', 'quote.create',
        'quote.send', 'quote.discount', 'quote.approve', 'quote.convert', 'order.read', 'production.read',
        'artwork.upload', 'artwork.download', 'report.view']
    },
    production: {
      label: 'Produção',
      description: 'Vê pedidos aprovados e arquivos técnicos. Nenhum acesso comercial.',
      permissions: ['product.read', 'order.read', 'production.read', 'production.update', 'order.status',
        'artwork.download', 'artwork.approve']
    },
    customer: {
      label: 'Cliente',
      description: 'Consulta catálogo, configura, envia arte, aprova proposta e acompanha o que é dele.',
      permissions: ['product.read', 'quote.create', 'artwork.upload']
    }
  };

  // Limite de desconto por função, em bps. Acima disso exige aprovação.
  var DISCOUNT_LIMIT_BPS = { owner: 10000, admin: 1500, sales: 500, platform_admin: 0, production: 0, customer: 0 };

  function permissionsOf(role) {
    var r = ROLES[role];
    return r ? r.permissions.slice() : [];
  }

  function can(role, permission) {
    var r = ROLES[role];
    if (!r) return false;
    return r.permissions.indexOf(permission) >= 0;
  }

  function assert(role, permission) {
    if (!can(role, permission)) {
      var e = new Error('Permissão negada: a função "' + ((ROLES[role] && ROLES[role].label) || role) +
        '" não pode "' + (PERMISSIONS[permission] || permission) + '".');
      e.code = 'PERMISSION_DENIED';
      e.permission = permission;
      e.role = role;
      throw e;
    }
    return true;
  }

  function discountLimitBps(role) {
    return Object.prototype.hasOwnProperty.call(DISCOUNT_LIMIT_BPS, role) ? DISCOUNT_LIMIT_BPS[role] : 0;
  }

  function canApplyDiscount(role, bps) {
    if (!can(role, 'quote.discount')) return { allowed: false, needsApproval: false, reason: 'Função não pode aplicar desconto.' };
    var limit = discountLimitBps(role);
    if (bps <= limit) return { allowed: true, needsApproval: false, limitBps: limit };
    return { allowed: false, needsApproval: true, limitBps: limit, reason: 'Desconto acima do limite da função (' + (limit / 100) + '%). Exige aprovação.' };
  }

  return {
    PERMISSIONS: PERMISSIONS, ROLES: ROLES,
    permissionsOf: permissionsOf, can: can, assert: assert,
    discountLimitBps: discountLimitBps, canApplyDiscount: canApplyDiscount
  };
});
