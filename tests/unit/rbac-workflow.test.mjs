import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rbac, Workflow } from './helpers.mjs';

test('proprietário tem todas as permissões; só ele muda preço e equipe', () => {
  for (const p of Object.keys(Rbac.PERMISSIONS)) assert.equal(Rbac.can('owner', p), true, p);
  for (const role of ['admin', 'sales', 'production', 'customer']) {
    assert.equal(Rbac.can(role, 'price_rule.manage'), false, role);
    assert.equal(Rbac.can(role, 'member.manage'), false, role);
  }
});

test('comercial não vê custo; produção não acessa o comercial', () => {
  assert.equal(Rbac.can('sales', 'cost.view'), false);
  assert.equal(Rbac.can('admin', 'cost.view'), true);
  for (const p of ['quote.read', 'customer.read', 'payment.record', 'cost.view']) assert.equal(Rbac.can('production', p), false, p);
  assert.equal(Rbac.can('production', 'production.update'), true);
});

test('cliente só configura, envia arte e cria orçamento', () => {
  assert.deepEqual(Rbac.permissionsOf('customer').sort(), ['artwork.upload', 'product.read', 'quote.create']);
});

test('função desconhecida não tem permissão nenhuma', () => {
  assert.equal(Rbac.can('hacker', 'quote.read'), false);
  assert.deepEqual(Rbac.permissionsOf('hacker'), []);
});

test('assert lança erro com código PERMISSION_DENIED', () => {
  assert.throws(() => Rbac.assert('sales', 'price_rule.manage'), (e) => e.code === 'PERMISSION_DENIED' && e.permission === 'price_rule.manage');
  assert.equal(Rbac.assert('owner', 'price_rule.manage'), true);
});

test('limite de desconto por função', () => {
  assert.deepEqual(Rbac.canApplyDiscount('sales', 500).allowed, true);
  const acima = Rbac.canApplyDiscount('sales', 501);
  assert.equal(acima.allowed, false); assert.equal(acima.needsApproval, true);
  assert.equal(Rbac.canApplyDiscount('admin', 1500).allowed, true);
  assert.equal(Rbac.canApplyDiscount('owner', 10000).allowed, true);
  assert.equal(Rbac.canApplyDiscount('production', 1).needsApproval, false);
});

/* ---------- máquinas de estado ---------- */
const itemOk = { priceTotalCents: 10000, requiresArtwork: true, artworkApproved: true };

test('orçamento: transição inválida é rejeitada com motivo', () => {
  const r = Workflow.evaluate('quote', { status: 'draft', items: [itemOk] }, 'converted', 'owner');
  assert.equal(r.allowed, false);
  assert.match(r.reason, /Transição inválida/);
  assert.equal(Workflow.evaluate('quote', { status: 'draft' }, 'inexistente').allowed, false);
});

test('orçamento sem item ou com item sem preço não é enviado', () => {
  assert.equal(Workflow.evaluate('quote', { status: 'draft', items: [] }, 'sent', 'owner').allowed, false);
  const r = Workflow.evaluate('quote', { status: 'draft', items: [{ needsManualQuote: true }] }, 'sent', 'owner');
  assert.equal(r.allowed, false); assert.match(r.reason, /orçamento manual/);
  assert.equal(Workflow.evaluate('quote', { status: 'draft', items: [itemOk] }, 'sent', 'owner').allowed, true);
});

test('fluxo feliz do orçamento até a conversão', () => {
  let q = { status: 'draft', items: [itemOk] };
  for (const to of ['sent', 'approved', 'converted']) q = Workflow.apply('quote', q, to, { role: 'owner', actorId: 'u1', now: '2026-12-05T10:00:00Z' });
  assert.equal(q.status, 'converted');
  assert.equal(q.events.length, 3);
  assert.deepEqual(q.events.map((e) => e.to), ['sent', 'approved', 'converted']);
  assert.equal(q.events[0].actorId, 'u1');
  assert.deepEqual(Workflow.listTransitions('quote', 'converted'), []);
});

test('apply não muta a entidade original e lança em transição rejeitada', () => {
  const q = { status: 'draft', items: [itemOk] };
  const next = Workflow.apply('quote', q, 'sent', { role: 'owner' });
  assert.equal(q.status, 'draft'); assert.equal(next.status, 'sent');
  assert.throws(() => Workflow.apply('quote', q, 'approved', { role: 'owner' }), (e) => e.code === 'TRANSITION_REJECTED');
});

test('função sem permissão não executa transição', () => {
  const r = Workflow.evaluate('quote', { status: 'approved', items: [itemOk] }, 'converted', 'production');
  assert.equal(r.allowed, false); assert.match(r.reason, /Sua função não pode/);
});

test('produção exige sinal pago (50% padrão, arredondado para cima)', () => {
  const base = { status: 'pending_payment', grandTotalCents: 10001, items: [itemOk] };
  assert.equal(Workflow.evaluate('order', { ...base, paidCents: 5000 }, 'pending_production', 'owner').allowed, false);
  assert.equal(Workflow.evaluate('order', { ...base, paidCents: 5001 }, 'pending_production', 'owner').allowed, true);
  const custom = { ...base, paymentTerms: { depositBps: 10000 }, paidCents: 10000 };
  assert.equal(Workflow.evaluate('order', custom, 'pending_production', 'owner').allowed, false);
  const semSinal = { ...base, paymentTerms: { depositBps: 0 }, paidCents: 0 };
  assert.equal(Workflow.evaluate('order', semSinal, 'pending_production', 'owner').allowed, true);
});

test('aplicação exige arte aprovada em todo item que pede arte', () => {
  const o = { status: 'pending_production', items: [itemOk, { requiresArtwork: true, artworkApproved: false }] };
  const r = Workflow.evaluate('order', o, 'in_production', 'owner');
  assert.equal(r.allowed, false); assert.match(r.reason, /Item 2 aguarda aprovação da arte/);
  const semArte = { status: 'pending_production', items: [{ requiresArtwork: false }] };
  assert.equal(Workflow.evaluate('order', semArte, 'in_production', 'owner').allowed, true);
});

test('entrega exige saldo quitado, por todos os caminhos', () => {
  for (const from of ['pending_pickup', 'in_transit', 'ready']) {
    const o = { status: from, grandTotalCents: 20000, items: [] };
    assert.equal(Workflow.evaluate('order', { ...o, paidCents: 19999 }, 'delivered', 'owner').allowed, false, from);
    assert.equal(Workflow.evaluate('order', { ...o, paidCents: 20000 }, 'delivered', 'owner').allowed, true, from);
  }
});

test('pedido finalizado ou cancelado não tem saída', () => {
  assert.deepEqual(Workflow.listTransitions('order', 'delivered'), []);
  assert.deepEqual(Workflow.listTransitions('order', 'cancelled'), []);
});

test('todo destino de transição existe na tabela de status', () => {
  for (const [kind, T, S] of [['quote', Workflow.QUOTE_TRANSITIONS, Workflow.QUOTE_STATUS], ['order', Workflow.ORDER_TRANSITIONS, Workflow.ORDER_STATUS]]) {
    for (const from of Object.keys(T)) {
      assert.ok(S[from], kind + ':' + from);
      for (const t of T[from]) {
        assert.ok(S[t.to], `${kind}: ${from} → ${t.to}`);
        if (t.guard) assert.equal(typeof Workflow.GUARDS[t.guard], 'function', t.guard);
      }
    }
  }
});

test('expiração e numeração sequencial', () => {
  assert.equal(Workflow.isExpired({ status: 'sent', validUntil: '2026-12-01' }, '2026-12-05'), true);
  assert.equal(Workflow.isExpired({ status: 'approved', validUntil: '2026-12-01' }, '2026-12-05'), false);
  assert.equal(Workflow.isExpired({ status: 'sent' }, '2026-12-05'), false);
  assert.equal(Workflow.nextNumber('ORC', 2026, 0), 'ORC-2026-0001');
  assert.equal(Workflow.nextNumber('OS', 2026, 41), 'OS-2026-0042');
  assert.equal(Workflow.nextNumber('OS', 2026, undefined), 'OS-2026-0001');
});

test('lembrete: dias sem resposta contam do envio ou do último lembrete', () => {
  const agora = '2026-12-11T15:00:00.000Z';
  const q = { status: 'sent', updatedAt: '2026-12-10T10:00:00.000Z',
    events: [{ at: '2026-12-01T12:00:00.000Z', from: 'draft', to: 'sent' }] };
  assert.equal(Workflow.diasSemResposta(q, agora), 10);
  const lembrado = Workflow.registrarLembrete(q, { now: '2026-12-10T16:00:00.000Z', role: 'owner', actorId: 'u1' });
  assert.equal(lembrado.status, 'sent');
  assert.equal(q.events.length, 1, 'não muta o original');
  assert.equal(lembrado.events.at(-1).kind, 'lembrete');
  assert.equal(Workflow.diasSemResposta(lembrado, agora), 0, 'menos de 24 h desde o lembrete');
  assert.equal(Workflow.diasSemResposta({ status: 'approved', events: [] }, agora), null);
  assert.equal(Workflow.diasSemResposta({ status: 'pending_approval', updatedAt: '2026-12-07T15:00:00.000Z' }, agora), 4, 'sem evento usa updatedAt');
  assert.equal(Workflow.diasSemResposta({ status: 'sent' }, agora), null);
  assert.equal(Workflow.LEMBRETE_DIAS, 3);
});

test('pedido: caminho curto agendar → instalar → concluir → finalizar', () => {
  const principais = (st) => Workflow.listTransitions('order', st).filter((t) => !t.rara && t.to !== 'cancelled').map((t) => t.to);
  assert.deepEqual(principais('pending_production'), ['in_production']);
  assert.deepEqual(principais('in_production'), ['ready']);
  assert.deepEqual(principais('ready'), ['delivered']);
  const o = { status: 'in_production', items: [] };
  assert.equal(Workflow.evaluate('order', o, 'ready', 'production').allowed, true);
  assert.equal(Workflow.evaluate('order', o, 'in_review', 'owner').allowed, true, 'etapa rara continua valendo');
});

test('editar: qualquer orçamento que não virou pedido reabre como rascunho, com histórico', () => {
  for (const st of ['sent', 'pending_approval', 'approved', 'rejected', 'expired', 'pending_review']) {
    const q = { status: st, events: [] };
    const r = Workflow.reabrirParaEditar(q, { now: '2026-12-11T10:00:00.000Z', role: 'owner' });
    assert.equal(r.status, 'draft', st);
    assert.equal(r.events.at(-1).label, 'Reaberto para edição');
    assert.equal(q.status, st, 'não muta o original');
  }
  assert.equal(Workflow.reabrirParaEditar({ status: 'draft', events: [] }).events.length, 0, 'rascunho não ganha evento');
  assert.throws(() => Workflow.reabrirParaEditar({ status: 'converted' }), /virou pedido/);
});

test('excluir orçamento e pedido: só proprietário e administrador', () => {
  for (const [role, pode] of [['owner', true], ['admin', true], ['sales', false], ['production', false], ['customer', false]]) {
    assert.equal(Rbac.can(role, 'quote.delete'), pode, role);
    assert.equal(Rbac.can(role, 'order.delete'), pode, role);
  }
});

test('pedido excluído devolve o orçamento a aprovado, sem o vínculo', () => {
  const q = { status: 'converted', orderId: 'o1', orderNumber: 'OS-2026-0001', events: [] };
  const r = Workflow.desfazerConversao(q, 'OS-2026-0001', { now: '2026-12-11T10:00:00.000Z', role: 'owner' });
  assert.equal(r.status, 'approved');
  assert.equal(r.orderId, undefined);
  assert.match(r.events.at(-1).label, /OS-2026-0001 excluído/);
  assert.equal(q.status, 'converted');
  assert.equal(Workflow.desfazerConversao({ status: 'draft', events: [] }, 'x').status, 'draft');
});
