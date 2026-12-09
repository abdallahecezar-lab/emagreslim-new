import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Gift,
  Plus,
  RotateCcw,
  Save,
  Tag,
  Trash2,
  UserPlus,
  Wallet,
  XCircle
} from 'lucide-react';
import type {
  AffiliateCommission,
  AffiliatePayoutRequest,
  AffiliateProfile,
  CouponRecord,
  RefundRequestRecord
} from '../shared/types';

interface AdminCouponsAffiliatesViewProps {
  adminToken: string;
  coupons: CouponRecord[];
  affiliates: Record<string, AffiliateProfile>;
  commissions: AffiliateCommission[];
  payoutRequests: AffiliatePayoutRequest[];
  refundRequests: RefundRequestRecord[];
  onRefreshAdminState: () => Promise<void>;
}

function formatBrl(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('pt-BR');
}

export const AdminCouponsAffiliatesView: React.FC<AdminCouponsAffiliatesViewProps> = ({
  adminToken,
  coupons,
  affiliates,
  commissions,
  payoutRequests,
  refundRequests,
  onRefreshAdminState
}) => {
  const [subTab, setSubTab] = useState<'coupons' | 'affiliates' | 'refunds'>('coupons');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Formulário de Cupom
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [discountValue, setDiscountValue] = useState('10');

  // Formulário de Afiliado Manual
  const [affName, setAffName] = useState('');
  const [affEmail, setAffEmail] = useState('');
  const [affWhatsapp, setAffWhatsapp] = useState('');
  const [affCommissionPct, setAffCommissionPct] = useState('50');
  const [affCustomCode, setAffCustomCode] = useState('');
  const [affNotes, setAffNotes] = useState('');
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [maxUses, setMaxUses] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [description, setDescription] = useState('');

  const pendingPayoutsCount = payoutRequests.filter(p => p.status === 'requested').length;
  const pendingRefundsCount = refundRequests.filter(r => r.status === 'requested').length;

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/coupons', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          discountType,
          discountValue: Number(discountValue),
          active: true,
          maxUses: maxUses ? Number(maxUses) : undefined,
          expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59`).toISOString() : undefined,
          description
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao criar cupom.' });
        return;
      }
      setCode('');
      setDiscountValue('10');
      setMaxUses('');
      setExpiresAt('');
      setDescription('');
      setFeedback({ type: 'ok', text: `Cupom ${data.coupon.code} criado com sucesso!` });
      await onRefreshAdminState();
    } catch {
      setFeedback({ type: 'error', text: 'Erro de conexão ao salvar cupom.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCoupon = async (coupon: CouponRecord) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/coupons', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          id: coupon.id,
          code: coupon.code,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          active: !coupon.active,
          maxUses: coupon.maxUses,
          expiresAt: coupon.expiresAt,
          description: coupon.description
        })
      });
      if (res.ok) {
        await onRefreshAdminState();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCoupon = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/coupons/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      if (res.ok) {
        setFeedback({ type: 'ok', text: 'Cupom removido.' });
        await onRefreshAdminState();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePayout = async (id: string, status: 'paid' | 'rejected') => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/payouts/${encodeURIComponent(id)}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          status,
          adminNote:
            status === 'paid'
              ? 'PIX realizado pela equipe financeira EmagreSLIM.'
              : 'Solicitação recusada — saldo devolvido para disponível.'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao atualizar saque.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text:
          status === 'paid'
            ? 'Saque marcado como PAGO via PIX!'
            : 'Saque recusado e saldo restituído ao afiliado.'
      });
      await onRefreshAdminState();
    } catch {
      setFeedback({ type: 'error', text: 'Falha ao atualizar status do saque.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateRefund = async (id: string, status: 'approved_refunded' | 'rejected') => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/refunds/${encodeURIComponent(id)}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          status,
          adminNote:
            status === 'approved_refunded'
              ? 'Reembolso aprovado (Garantia 7 dias). Comissão de afiliado cancelada automaticamente.'
              : 'Solicitação encerrada/recusada pela administração.'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao atualizar reembolso.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text:
          status === 'approved_refunded'
            ? 'Reembolso marcado como ESTORNADO (comissão vinculada cancelada automaticamente).'
            : 'Solicitação de reembolso recusada.'
      });
      await onRefreshAdminState();
    } catch {
      setFeedback({ type: 'error', text: 'Falha ao atualizar reembolso.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateManualAffiliate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!affName.trim() || !affEmail.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/affiliates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          memberName: affName.trim(),
          email: affEmail.trim(),
          whatsapp: affWhatsapp.trim(),
          commissionPercent: Number(affCommissionPct || 50),
          customReferralCode: affCustomCode.trim() || undefined,
          notes: affNotes.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao cadastrar afiliado.' });
        return;
      }
      setAffName('');
      setAffEmail('');
      setAffWhatsapp('');
      setAffCommissionPct('50');
      setAffCustomCode('');
      setAffNotes('');
      setFeedback({
        type: 'ok',
        text: `Afiliado ${data.affiliate.memberName} salvo (${Math.round(
          (data.affiliate.commissionRate ?? 0.5) * 100
        )}%)! Link: ${data.referralLink}`
      });
      await onRefreshAdminState();
    } catch {
      setFeedback({ type: 'error', text: 'Erro de conexão ao salvar afiliado.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateAffiliateRate = async (email: string, currentRate: number) => {
    const raw = rateDrafts[email] ?? String(Math.round(currentRate * 100));
    const pct = Number(raw);
    if (!Number.isFinite(pct) || pct < 1 || pct > 90) {
      setFeedback({ type: 'error', text: 'Informe uma comissão entre 1% e 90%.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/affiliates/${encodeURIComponent(email)}/rate`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ commissionPercent: pct })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao atualizar comissão.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Comissão de ${data.affiliate.memberName} atualizada para ${pct}%!`
      });
      await onRefreshAdminState();
    } catch {
      setFeedback({ type: 'error', text: 'Erro de conexão ao atualizar comissão.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyPix = (id: string, pixKey: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(pixKey);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const affiliateList = Object.values(affiliates || {});

  return (
    <section className="space-y-6">
      <div className="border-b border-stone-200 pb-4">
        <h2 className="text-2xl font-serif font-semibold text-stone-900">
          Cupons, Afiliados & Garantia de 7 Dias
        </h2>
        <p className="text-xs text-stone-500 mt-1">
          Gerencie cupons de desconto do Mercado Pago, comissões de 50% (carência de 10 dias · saque sem mínimo), pagamentos PIX e reembolsos CDC.
        </p>
      </div>

      {/* Sub-abas */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('coupons')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
            subTab === 'coupons'
              ? 'bg-[#03422A] text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
          }`}
        >
          <Tag className="w-3.5 h-3.5" />
          <span>Cupons ({coupons.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('affiliates')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
            subTab === 'affiliates'
              ? 'bg-[#03422A] text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
          }`}
        >
          <Gift className="w-3.5 h-3.5" />
          <span>Afiliados & Saques PIX</span>
          {pendingPayoutsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-bold">
              {pendingPayoutsCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('refunds')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
            subTab === 'refunds'
              ? 'bg-[#03422A] text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reembolsos 7 dias</span>
          {pendingRefundsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold">
              {pendingRefundsCount}
            </span>
          )}
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs border font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* SUB-ABA 1: CUPONS DE DESCONTO */}
      {subTab === 'coupons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateCoupon}
            className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-serif font-semibold text-stone-900 inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#03422A]" />
              <span>Criar Novo Cupom</span>
            </h3>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Código do cupom
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                placeholder="Ex.: PROMO15"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs font-mono font-semibold uppercase"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Tipo</label>
                <select
                  value={discountType}
                  onChange={e => setDiscountType(e.target.value as 'percent' | 'fixed')}
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs bg-white"
                >
                  <option value="percent">Percentual (%)</option>
                  <option value="fixed">Valor Fixo (R$)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Valor ({discountType === 'percent' ? '%' : 'R$'})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={1}
                  max={90}
                  required
                  value={discountValue}
                  onChange={e => setDiscountValue(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Limite de usos (opcional)
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxUses}
                  onChange={e => setMaxUses(e.target.value)}
                  placeholder="Ilimitado"
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Validade (opcional)
                </label>
                <input
                  type="date"
                  value={expiresAt}
                  onChange={e => setExpiresAt(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Descrição interna / para cliente
              </label>
              <input
                type="text"
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Ex.: Campanha Instagram desta semana"
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-xs font-semibold"
            >
              {busy ? 'Salvando...' : 'Criar Cupom de Desconto'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-serif font-semibold text-stone-900">
              Cupons Cadastrados ({coupons.length})
            </h3>
            {coupons.length === 0 ? (
              <p className="text-xs text-stone-500">Nenhum cupom cadastrado.</p>
            ) : (
              <div className="space-y-3">
                {coupons.map(c => (
                  <div
                    key={c.id}
                    className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-[#03422A]">{c.code}</span>
                        <span className="text-xs font-semibold text-stone-700">
                          {c.discountType === 'percent'
                            ? `${c.discountValue}% OFF`
                            : `${formatBrl(c.discountValue)} OFF`}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            c.active
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-stone-200 text-stone-600'
                          }`}
                        >
                          {c.active ? 'Ativo' : 'Pausado'}
                        </span>
                      </div>
                      <p className="text-[11px] text-stone-500">
                        Usos: <strong>{c.usesCount}</strong>
                        {c.maxUses ? ` / ${c.maxUses}` : ' (ilimitado)'}
                        {c.expiresAt ? ` · Expira em ${formatDate(c.expiresAt)}` : ''}
                        {c.description ? ` · ${c.description}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleCoupon(c)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-stone-300 hover:bg-stone-50 text-xs font-semibold text-stone-700"
                      >
                        {c.active ? 'Pausar' : 'Ativar'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteCoupon(c.id)}
                        className="p-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700"
                        title="Excluir cupom"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-ABA 2: AFILIADOS (COMISSÃO VARIÁVEL) & SAQUES PIX */}
      {subTab === 'affiliates' && (
        <div className="space-y-6">
          {/* Cadastrar Afiliado / Parceiro Manualmente */}
          <form
            onSubmit={handleCreateManualAffiliate}
            className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4"
          >
            <div className="space-y-1">
              <h3 className="text-lg font-serif font-semibold text-stone-900 inline-flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#03422A]" />
                <span>Cadastrar Afiliado / Parceiro Manualmente</span>
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                Adicione personais, médicos, influenciadores ou clientes VIP com comissão personalizada (ex.: 50%, 60%, 70%). Depois basta eles entrarem em <strong>/cliente</strong> com o e-mail abaixo para pegar o link e acompanhar os ganhos.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-stone-700 mb-1">Nome do parceiro *</label>
                <input
                  type="text"
                  required
                  value={affName}
                  onChange={e => setAffName(e.target.value)}
                  placeholder="Ex: Personal João Henrique"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-stone-700 mb-1">E-mail (login em /cliente) *</label>
                <input
                  type="email"
                  required
                  value={affEmail}
                  onChange={e => setAffEmail(e.target.value)}
                  placeholder="parceiro@email.com"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-stone-700 mb-1">WhatsApp (opcional)</label>
                <input
                  type="text"
                  value={affWhatsapp}
                  onChange={e => setAffWhatsapp(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-stone-700 mb-1">Comissão (%) *</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    required
                    value={affCommissionPct}
                    onChange={e => setAffCommissionPct(e.target.value)}
                    className="w-24 px-3 py-2 rounded-lg border border-stone-300 bg-white font-semibold tabular-nums"
                  />
                  {(['50', '60', '70'] as const).map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAffCommissionPct(preset)}
                      className={`px-2.5 py-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                        affCommissionPct === preset
                          ? 'bg-[#03422A] text-white border-[#03422A]'
                          : 'bg-[#F9F8F4] text-stone-700 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-semibold text-stone-700 mb-1">
                  Código personalizado (opcional)
                </label>
                <input
                  type="text"
                  value={affCustomCode}
                  onChange={e => setAffCustomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                  placeholder="Ex: PERSONALJOAO (ou vazio p/ automático)"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-semibold text-stone-700 mb-1">Observação (opcional)</label>
                <input
                  type="text"
                  value={affNotes}
                  onChange={e => setAffNotes(e.target.value)}
                  placeholder="Ex: Personal parceiro · acordo 70%"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>{busy ? 'Salvando...' : 'Cadastrar Afiliado e Gerar Link'}</span>
              </button>
            </div>
          </form>

          {/* Diretório de Afiliados + Edição de % de Comissão */}
          <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-serif font-semibold text-stone-900">
                Afiliados Ativos e Taxa de Comissão ({affiliateList.length})
              </h3>
              <span className="text-xs text-stone-500">
                Edite a % de qualquer afiliado (vale imediatamente para as próximas vendas)
              </span>
            </div>

            {affiliateList.length === 0 ? (
              <p className="text-xs text-stone-500">
                Nenhum afiliado cadastrado ainda. Todo cliente pago ganha um link automaticamente, ou cadastre um parceiro manualmente acima.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500">
                      <th className="py-2 pr-3 font-semibold">Parceiro / Cliente</th>
                      <th className="py-2 pr-3 font-semibold">Código e Link</th>
                      <th className="py-2 pr-3 font-semibold">Vendas</th>
                      <th className="py-2 font-semibold">Comissão (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {affiliateList.map(aff => {
                      const currentRate = aff.commissionRate ?? 0.5;
                      const currentPct = Math.round(currentRate * 100);
                      const draftVal = rateDrafts[aff.email] ?? String(currentPct);
                      const salesCount = commissions.filter(
                        c => c.affiliateEmail.toLowerCase() === aff.email.toLowerCase()
                      ).length;
                      const refUrl = `${
                        typeof window !== 'undefined' ? window.location.origin : 'https://www.emagreslim.com.br'
                      }/?ref=${aff.referralCode}`;

                      return (
                        <tr key={aff.email}>
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-stone-900">
                              {aff.memberName}
                              {aff.addedManually && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#03422A] text-[10px] font-semibold">
                                  Parceiro
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-stone-500">{aff.email}</p>
                            {aff.notes && (
                              <p className="text-[11px] text-stone-400 italic">{aff.notes}</p>
                            )}
                          </td>
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-[#03422A]">
                                {aff.referralCode}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyPix(`link:${aff.email}`, refUrl)}
                                className="px-2 py-1 rounded border border-stone-200 hover:bg-stone-50 text-[11px] text-stone-700 inline-flex items-center gap-1"
                              >
                                {copiedId === `link:${aff.email}` ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-700" />
                                    <span>Copiado</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copiar Link</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </td>
                          <td className="py-3 pr-3 tabular-nums text-stone-700 font-medium">
                            {salesCount}
                          </td>
                          <td className="py-3">
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="number"
                                min={1}
                                max={90}
                                value={draftVal}
                                onChange={e =>
                                  setRateDrafts(prev => ({ ...prev, [aff.email]: e.target.value }))
                                }
                                className="w-16 px-2 py-1 rounded-lg border border-stone-300 bg-white font-semibold tabular-nums text-center"
                              />
                              <span className="text-stone-500 font-semibold">%</span>
                              <button
                                type="button"
                                disabled={busy || Number(draftVal) === currentPct}
                                onClick={() => void handleUpdateAffiliateRate(aff.email, currentRate)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-40 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                              >
                                <Save className="w-3 h-3" />
                                <span>Salvar</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Fila de Saques PIX */}
          <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-serif font-semibold text-stone-900 inline-flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#03422A]" />
              <span>Pedidos de Saque PIX ({payoutRequests.length})</span>
            </h3>
            {payoutRequests.length === 0 ? (
              <p className="text-xs text-stone-500">
                Nenhuma solicitação de saque registrada até o momento.
              </p>
            ) : (
              <div className="space-y-3">
                {payoutRequests.map(p => (
                  <div
                    key={p.id}
                    className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-stone-900">{p.id}</span>
                        <span className="font-bold text-base text-[#03422A] tabular-nums">
                          {formatBrl(p.amountBrl)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                            p.status === 'paid'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : p.status === 'rejected'
                                ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {p.status === 'paid'
                            ? 'Pago via PIX'
                            : p.status === 'rejected'
                              ? 'Recusado'
                              : 'Pendente de PIX'}
                        </span>
                      </div>
                      <p className="text-stone-700">
                        <strong>Titular:</strong> {p.holderName} (CPF {p.holderCpf}) ·{' '}
                        <strong>Afiliado:</strong> {p.affiliateEmail} ({p.referralCode})
                      </p>
                      <p className="text-stone-700 font-mono">
                        <strong>Chave PIX ({p.pixKeyType.toUpperCase()}):</strong> {p.pixKey}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        Solicitado em {formatDate(p.requestedAt)} · {p.commissionIds.length}{' '}
                        comissão(ões) incluída(s)
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyPix(p.id, p.pixKey)}
                        className="px-3 py-2 rounded-lg bg-white border border-stone-300 hover:bg-stone-50 text-xs font-semibold text-stone-800 inline-flex items-center gap-1.5"
                      >
                        {copiedId === p.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedId === p.id ? 'PIX copiado!' : 'Copiar PIX'}</span>
                      </button>
                      {p.status === 'requested' && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdatePayout(p.id, 'paid')}
                            className="px-3.5 py-2 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Marcar Pago</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleUpdatePayout(p.id, 'rejected')}
                            className="px-3 py-2 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Recusar</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Extrato Geral de Comissões */}
          <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-serif font-semibold text-stone-900">
              Extrato de Comissões ({commissions.length})
            </h3>
            {commissions.length === 0 ? (
              <p className="text-xs text-stone-500">
                Nenhuma venda via link de afiliado registrada ainda.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 text-stone-500">
                      <th className="py-2 pr-3 font-semibold">Afiliado</th>
                      <th className="py-2 pr-3 font-semibold">Comprador / Pedido</th>
                      <th className="py-2 pr-3 font-semibold">Venda</th>
                      <th className="py-2 pr-3 font-semibold">Comissão</th>
                      <th className="py-2 pr-3 font-semibold">Liberação (10d)</th>
                      <th className="py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {commissions.map(c => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-3">
                          <span className="font-mono font-semibold text-[#03422A]">
                            {c.affiliateCode}
                          </span>
                          <span className="block text-[11px] text-stone-500">
                            {c.affiliateEmail}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="font-medium text-stone-900">{c.buyerName}</span>
                          <span className="block text-[10px] font-mono text-stone-400">
                            {c.orderId}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{formatBrl(c.orderAmountBrl)}</td>
                        <td className="py-2.5 pr-3 tabular-nums font-semibold text-[#03422A]">
                          {formatBrl(c.commissionBrl)}{' '}
                          <span className="text-[10px] font-normal text-stone-500">
                            ({Math.round((c.commissionRate ?? 0.5) * 100)}%)
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums text-stone-600">
                          {formatDate(c.availableAt)}
                        </td>
                        <td className="py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                              c.status === 'available'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : c.status === 'paid'
                                  ? 'bg-stone-100 text-stone-800 border border-stone-200'
                                  : c.status === 'requested'
                                    ? 'bg-sky-50 text-sky-800 border border-sky-200'
                                    : c.status === 'cancelled_refund'
                                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {c.status === 'pending_hold'
                              ? 'Carência (10d)'
                              : c.status === 'available'
                                ? 'Disponível'
                                : c.status === 'requested'
                                  ? 'Saque solicitado'
                                  : c.status === 'paid'
                                    ? 'Pago'
                                    : 'Cancelada (reembolso)'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-ABA 3: REEMBOLSOS (GARANTIA 7 DIAS) */}
      {subTab === 'refunds' && (
        <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
          <div className="space-y-1">
            <h3 className="text-lg font-serif font-semibold text-stone-900">
              Solicitações de Reembolso — Garantia Legal de 7 Dias ({refundRequests.length})
            </h3>
            <p className="text-xs text-stone-500">
              Ao aprovar um reembolso (ou quando o Mercado Pago notificar estorno via webhook), a comissão do afiliado vinculada ao pedido é cancelada automaticamente.
            </p>
          </div>

          {refundRequests.length === 0 ? (
            <p className="text-xs text-stone-500">Nenhuma solicitação de reembolso registrada.</p>
          ) : (
            <div className="space-y-3">
              {refundRequests.map(r => (
                <div
                  key={r.id}
                  className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-stone-900">{r.orderId}</span>
                      <span className="font-bold text-stone-900">{formatBrl(r.amountBrl)}</span>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                          r.status === 'approved_refunded'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : r.status === 'rejected'
                              ? 'bg-rose-50 text-rose-800 border border-rose-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {r.status === 'approved_refunded'
                          ? 'Reembolsado'
                          : r.status === 'rejected'
                            ? 'Recusado'
                            : 'Aguardando estorno no MP'}
                      </span>
                    </div>
                    <p className="text-stone-700">
                      <strong>Cliente:</strong> {r.memberName} ({r.email}) · Solicitado em{' '}
                      {formatDate(r.requestedAt)}
                    </p>
                    <p className="text-stone-600">
                      <strong>Motivo:</strong> {r.reason}
                    </p>
                  </div>

                  {r.status === 'requested' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUpdateRefund(r.id, 'approved_refunded')}
                        className="px-3.5 py-2 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-xs font-semibold"
                      >
                        Confirmar Estorno Feito
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUpdateRefund(r.id, 'rejected')}
                        className="px-3 py-2 rounded-lg border border-stone-300 hover:bg-white text-stone-700 text-xs font-semibold"
                      >
                        Recusar
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
