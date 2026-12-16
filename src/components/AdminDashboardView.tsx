import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  Calendar,
  CheckCircle2,
  DollarSign,
  Percent,
  Sparkles,
  Tag,
  TrendingUp,
  Users
} from 'lucide-react';
import type {
  AffiliateCommission,
  AffiliatePayoutRequest,
  AffiliateProfile,
  AssessmentRecord,
  CouponRecord,
  LeadRecord,
  LeadStage,
  RefundRequestRecord
} from '../shared/types';

interface AdminDashboardViewProps {
  leads: LeadRecord[];
  assessments: AssessmentRecord[];
  affiliates: Record<string, AffiliateProfile>;
  commissions: AffiliateCommission[];
  coupons: CouponRecord[];
  payoutRequests: AffiliatePayoutRequest[];
  refundRequests: RefundRequestRecord[];
  onOpenCrmFilter: (filter: 'all' | 'pending_paid_questionnaire' | LeadStage) => void;
  onOpenClinicalQueue: () => void;
  onOpenAffiliates: () => void;
}

type PeriodFilter = '7d' | '30d' | '90d' | 'all';

const WEEKDAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function formatBrl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function toLocalDayKey(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayShort(dayKey: string): string {
  const [, m, d] = dayKey.split('-');
  return `${d}/${m}`;
}

function formatDayFull(dayKey: string): string {
  const [y, m, d] = dayKey.split('-');
  const dt = new Date(Number(y), Number(m) - 1, Number(d));
  const wd = WEEKDAY_LABELS[dt.getDay()] || '';
  return `${wd}, ${d}/${m}/${y}`;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  leads,
  assessments,
  affiliates,
  commissions,
  coupons,
  payoutRequests,
  refundRequests,
  onOpenCrmFilter,
  onOpenClinicalQueue,
  onOpenAffiliates
}) => {
  const [period, setPeriod] = useState<PeriodFilter>('30d');
  const [hoveredDayKey, setHoveredDayKey] = useState<string | null>(null);

  const periodStartMs = useMemo(() => {
    if (period === 'all') return 0;
    const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now.getTime() - (days - 1) * 86_400_000;
  }, [period]);

  const inPeriod = (iso?: string): boolean => {
    if (period === 'all') return true;
    if (!iso) return false;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) && ms >= periodStartMs;
  };

  const metrics = useMemo(() => {
    const filteredLeads = leads.filter(l => inPeriod(l.createdAt || l.updatedAt));
    const filteredPaidLeads = leads.filter(l => {
      const isPaid = l.stage === 'cliente_pago' || l.stage === 'cliente_com_chafit';
      if (!isPaid) return false;
      return inPeriod(l.paidAt || l.updatedAt || l.createdAt);
    });

    const realPaidSales = filteredPaidLeads.filter(l => !l.isCourtesy);
    const courtesyGrants = filteredPaidLeads.filter(l => l.isCourtesy);
    const chaFitSales = realPaidSales.filter(l => l.stage === 'cliente_com_chafit');

    const totalRevenue = realPaidSales.reduce((acc, l) => {
      const amount =
        typeof l.totalAmountBrl === 'number'
          ? l.totalAmountBrl
          : l.stage === 'cliente_com_chafit'
            ? 95.8
            : 67.9;
      return acc + Math.max(0, amount);
    }, 0);

    const avgTicket = realPaidSales.length > 0 ? totalRevenue / realPaidSales.length : 0;

    // Funil no período
    const startedOrBeyond = filteredLeads.length;
    const abandonedQuiz = filteredLeads.filter(l => l.stage === 'quiz_em_andamento').length;
    const completedFree = filteredLeads.filter(l => l.stage !== 'quiz_em_andamento').length;
    const checkoutOrPaid = filteredLeads.filter(
      l =>
        l.stage === 'checkout_iniciado' ||
        l.stage === 'cliente_pago' ||
        l.stage === 'cliente_com_chafit'
    ).length;
    const dietGeneratedCount = assessments.filter(
      a => a.status === 'completed' && inPeriod(a.submittedAt)
    ).length;

    const quizCompletionRate =
      startedOrBeyond > 0 ? (completedFree / startedOrBeyond) * 100 : 0;
    const leadToSaleRate =
      completedFree > 0 ? (realPaidSales.length / completedFree) * 100 : 0;

    // Pendências operacionais (sempre atuais, independente do período)
    const pendingPaidNotFilled = leads.filter(
      l => l.paidQuestionnaireStatus === 'pending_questionnaire' && !l.isManualGrant
    ).length;
    const pendingClinicalReview = assessments.filter(
      a => a.status === 'awaiting_review' || a.status === 'awaiting_member_clarification'
    ).length;
    const pendingPayouts =
      payoutRequests.filter(p => p.status === 'requested').length +
      refundRequests.filter(r => r.status === 'requested').length;

    // Afiliados no período
    const validCommissions = commissions.filter(
      c => c.status !== 'cancelled_refund' && inPeriod(c.createdAt)
    );
    const affiliateSalesCount = validCommissions.length;
    const affiliateRevenue = validCommissions.reduce((acc, c) => acc + (c.orderAmountBrl || 0), 0);
    const affiliateCommissionTotal = validCommissions.reduce(
      (acc, c) => acc + (c.commissionBrl || 0),
      0
    );

    const affiliateRankMap = new Map<
      string,
      {
        code: string;
        name: string;
        email: string;
        rate: number;
        salesCount: number;
        revenueBrl: number;
        commissionTotalBrl: number;
        availableBrl: number;
        pendingHoldBrl: number;
        paidBrl: number;
      }
    >();

    // Inicializa com afiliados cadastrados
    for (const aff of Object.values(affiliates || {})) {
      const key = aff.email.trim().toLowerCase();
      affiliateRankMap.set(key, {
        code: aff.referralCode,
        name: aff.memberName,
        email: aff.email,
        rate: Math.round((aff.commissionRate ?? 0.5) * 100),
        salesCount: 0,
        revenueBrl: 0,
        commissionTotalBrl: 0,
        availableBrl: 0,
        pendingHoldBrl: 0,
        paidBrl: 0
      });
    }

    for (const c of validCommissions) {
      const key = c.affiliateEmail.trim().toLowerCase();
      const existing = affiliateRankMap.get(key) || {
        code: c.affiliateCode,
        name: c.affiliateCode,
        email: c.affiliateEmail,
        rate: Math.round((c.commissionRate || 0.5) * 100),
        salesCount: 0,
        revenueBrl: 0,
        commissionTotalBrl: 0,
        availableBrl: 0,
        pendingHoldBrl: 0,
        paidBrl: 0
      };
      existing.salesCount += 1;
      existing.revenueBrl += c.orderAmountBrl || 0;
      existing.commissionTotalBrl += c.commissionBrl || 0;
      if (c.status === 'available') existing.availableBrl += c.commissionBrl || 0;
      if (c.status === 'pending_hold') existing.pendingHoldBrl += c.commissionBrl || 0;
      if (c.status === 'paid') existing.paidBrl += c.commissionBrl || 0;
      affiliateRankMap.set(key, existing);
    }

    const affiliateRanking = Array.from(affiliateRankMap.values()).sort(
      (a, b) => b.salesCount - a.salesCount || b.revenueBrl - a.revenueBrl
    );

    // Série diária (preenchimentos vs vendas vs faturamento)
    const dayMap = new Map<
      string,
      { dayKey: string; leadsCount: number; salesCount: number; revenueBrl: number }
    >();

    // Se período for 7d ou 30d, garante continuidade de todos os dias no eixo X
    if (period === '7d' || period === '30d') {
      const numDays = period === '7d' ? 7 : 30;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      for (let i = numDays - 1; i >= 0; i -= 1) {
        const d = new Date(today.getTime() - i * 86_400_000);
        const key = toLocalDayKey(d.toISOString());
        if (key) {
          dayMap.set(key, { dayKey: key, leadsCount: 0, salesCount: 0, revenueBrl: 0 });
        }
      }
    }

    for (const l of filteredLeads) {
      const key = toLocalDayKey(l.createdAt || l.updatedAt);
      if (!key) continue;
      const entry = dayMap.get(key) || {
        dayKey: key,
        leadsCount: 0,
        salesCount: 0,
        revenueBrl: 0
      };
      entry.leadsCount += 1;
      dayMap.set(key, entry);
    }

    for (const l of realPaidSales) {
      const key = toLocalDayKey(l.paidAt || l.updatedAt || l.createdAt);
      if (!key) continue;
      const entry = dayMap.get(key) || {
        dayKey: key,
        leadsCount: 0,
        salesCount: 0,
        revenueBrl: 0
      };
      const amount =
        typeof l.totalAmountBrl === 'number'
          ? l.totalAmountBrl
          : l.stage === 'cliente_com_chafit'
            ? 95.8
            : 67.9;
      entry.salesCount += 1;
      entry.revenueBrl += Math.max(0, amount);
      dayMap.set(key, entry);
    }

    const dailySeries = Array.from(dayMap.values()).sort((a, b) =>
      a.dayKey.localeCompare(b.dayKey)
    );

    let peakLeadsDay = dailySeries[0] || null;
    let peakSalesDay = dailySeries[0] || null;
    for (const item of dailySeries) {
      if (!peakLeadsDay || item.leadsCount > peakLeadsDay.leadsCount) peakLeadsDay = item;
      if (
        !peakSalesDay ||
        item.salesCount > peakSalesDay.salesCount ||
        (item.salesCount === peakSalesDay.salesCount && item.revenueBrl > peakSalesDay.revenueBrl)
      ) {
        peakSalesDay = item;
      }
    }

    // Distribuição por dia da semana (Seg a Dom)
    const weekdayBuckets = WEEKDAY_LABELS.map((label, idx) => ({
      dayIndex: idx,
      label,
      leadsCount: 0,
      salesCount: 0,
      revenueBrl: 0
    }));

    for (const l of filteredLeads) {
      const iso = l.createdAt || l.updatedAt;
      if (!iso) continue;
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) {
        weekdayBuckets[d.getDay()].leadsCount += 1;
      }
    }
    for (const l of realPaidSales) {
      const iso = l.paidAt || l.updatedAt || l.createdAt;
      if (!iso) continue;
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) {
        const amount =
          typeof l.totalAmountBrl === 'number'
            ? l.totalAmountBrl
            : l.stage === 'cliente_com_chafit'
              ? 95.8
              : 67.9;
        weekdayBuckets[d.getDay()].salesCount += 1;
        weekdayBuckets[d.getDay()].revenueBrl += Math.max(0, amount);
      }
    }

    // Reordena de Segunda (1) até Domingo (0)
    const weekdayOrdered = [
      weekdayBuckets[1],
      weekdayBuckets[2],
      weekdayBuckets[3],
      weekdayBuckets[4],
      weekdayBuckets[5],
      weekdayBuckets[6],
      weekdayBuckets[0]
    ];

    const topWeekdayByLeads = [...weekdayOrdered].sort((a, b) => b.leadsCount - a.leadsCount)[0];
    const topCoupons = [...coupons].sort((a, b) => (b.usesCount || 0) - (a.usesCount || 0));

    return {
      totalRevenue,
      avgTicket,
      realPaidSalesCount: realPaidSales.length,
      courtesyCount: courtesyGrants.length,
      chaFitSalesCount: chaFitSales.length,
      startedOrBeyond,
      abandonedQuiz,
      completedFree,
      checkoutOrPaid,
      dietGeneratedCount,
      quizCompletionRate,
      leadToSaleRate,
      pendingPaidNotFilled,
      pendingClinicalReview,
      pendingPayouts,
      affiliateSalesCount,
      affiliateRevenue,
      affiliateCommissionTotal,
      affiliateRanking,
      dailySeries,
      peakLeadsDay,
      peakSalesDay,
      weekdayOrdered,
      topWeekdayByLeads,
      topCoupons
    };
  }, [leads, assessments, affiliates, commissions, coupons, payoutRequests, refundRequests, period, periodStartMs]);

  const maxDailyValue = useMemo(() => {
    let max = 1;
    for (const d of metrics.dailySeries) {
      if (d.leadsCount > max) max = d.leadsCount;
      if (d.salesCount > max) max = d.salesCount;
    }
    return max;
  }, [metrics.dailySeries]);

  const maxWeekdayLeads = useMemo(() => {
    let max = 1;
    for (const w of metrics.weekdayOrdered) {
      if (w.leadsCount > max) max = w.leadsCount;
    }
    return max;
  }, [metrics.weekdayOrdered]);

  const activeDayTooltip = useMemo(() => {
    if (!hoveredDayKey) return null;
    return metrics.dailySeries.find(d => d.dayKey === hoveredDayKey) || null;
  }, [hoveredDayKey, metrics.dailySeries]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Cabeçalho + Seletor de Período */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-serif font-semibold text-stone-900 flex items-center gap-2.5">
            <BarChart3 className="w-6 h-6 text-[#03422A]" />
            <span>Dashboard CRM & Resultados EmagreSLIM</span>
          </h1>
          <p className="text-xs text-stone-500">
            Visão completa de preenchimentos diários, conversão do funil, faturamento, afiliados e pendências operacionais em tempo real.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-white border border-stone-200 rounded-xl shadow-xs text-xs self-start">
          {(
            [
              { id: '7d', label: '7 dias' },
              { id: '30d', label: '30 dias' },
              { id: '90d', label: '90 dias' },
              { id: 'all', label: 'Todo período' }
            ] as const
          ).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                period === opt.id
                  ? 'bg-[#03422A] text-white'
                  : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white border border-[#03422A]/20 rounded-xl p-4 space-y-1.5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-[#03422A] font-medium">
            <span>Faturamento Real</span>
            <DollarSign className="w-4 h-4 text-[#03422A]" />
          </div>
          <p className="text-2xl font-serif font-semibold text-[#03422A] tabular-nums">
            {formatBrl(metrics.totalRevenue)}
          </p>
          <p className="text-[11px] text-stone-500 tabular-nums">
            Ticket médio: {formatBrl(metrics.avgTicket)}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1.5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-stone-600 font-medium">
            <span>Vendas Pagas</span>
            <CheckCircle2 className="w-4 h-4 text-[#73AF04]" />
          </div>
          <p className="text-2xl font-serif font-semibold text-stone-900 tabular-nums">
            {metrics.realPaidSalesCount}
          </p>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {metrics.chaFitSalesCount} com CháFit 21D · {metrics.courtesyCount} cortesia(s)
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1.5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-stone-600 font-medium">
            <span>Preenchimentos</span>
            <Users className="w-4 h-4 text-stone-500" />
          </div>
          <p className="text-2xl font-serif font-semibold text-stone-900 tabular-nums">
            {metrics.startedOrBeyond}
          </p>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {metrics.completedFree} concluíram grátis ({metrics.quizCompletionRate.toFixed(0)}%)
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1.5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-stone-600 font-medium">
            <span>Conversão Grátis→Pago</span>
            <Percent className="w-4 h-4 text-[#03422A]" />
          </div>
          <p className="text-2xl font-serif font-semibold text-stone-900 tabular-nums">
            {metrics.leadToSaleRate.toFixed(1)}%
          </p>
          <p className="text-[11px] text-stone-500 tabular-nums">
            {metrics.dietGeneratedCount} dieta(s) gerada(s) no período
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-1.5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-stone-600 font-medium">
            <span>Vendas Afiliados</span>
            <Award className="w-4 h-4 text-[#73AF04]" />
          </div>
          <p className="text-2xl font-serif font-semibold text-stone-900 tabular-nums">
            {metrics.affiliateSalesCount}
          </p>
          <p className="text-[11px] text-stone-500 tabular-nums">
            Comissões: {formatBrl(metrics.affiliateCommissionTotal)}
          </p>
        </div>

        <div
          className={`rounded-xl p-4 space-y-1.5 border shadow-2xs ${
            metrics.pendingPaidNotFilled + metrics.pendingClinicalReview > 0
              ? 'bg-amber-50 border-amber-300'
              : 'bg-white border-stone-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-amber-950">
            <span>Pendências Agora</span>
            <AlertTriangle className="w-4 h-4 text-amber-700" />
          </div>
          <p className="text-2xl font-serif font-semibold text-amber-950 tabular-nums">
            {metrics.pendingPaidNotFilled + metrics.pendingClinicalReview}
          </p>
          <p className="text-[11px] text-amber-900 tabular-nums">
            {metrics.pendingPaidNotFilled} pago s/ resp · {metrics.pendingClinicalReview} fila clínica
          </p>
        </div>
      </div>

      {/* Gráfico Diário + Dias da Semana */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Gráfico de Evolução Diária */}
        <section className="lg:col-span-8 bg-white border border-stone-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-serif font-semibold text-stone-900 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#03422A]" />
                <span>Preenchimentos e Vendas por Dia</span>
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Passe o mouse sobre qualquer barra para ver os números exatos daquele dia.
              </p>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-medium text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#03422A]/25 border border-[#03422A]/50" />
                Preenchimentos (Leads)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#73AF04]" />
                Vendas Pagas
              </span>
            </div>
          </div>

          {/* Destaques de Recorde */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-[#F9F8F4] border border-stone-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#03422A] shrink-0" />
                <span className="text-stone-600">Dia com mais preenchimentos:</span>
              </div>
              <strong className="text-stone-900 tabular-nums">
                {metrics.peakLeadsDay && metrics.peakLeadsDay.leadsCount > 0
                  ? `${formatDayShort(metrics.peakLeadsDay.dayKey)} (${metrics.peakLeadsDay.leadsCount})`
                  : '—'}
              </strong>
            </div>

            <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#73AF04] shrink-0" />
                <span className="text-stone-700">Melhor dia de vendas:</span>
              </div>
              <strong className="text-[#03422A] tabular-nums">
                {metrics.peakSalesDay && metrics.peakSalesDay.salesCount > 0
                  ? `${formatDayShort(metrics.peakSalesDay.dayKey)} (${metrics.peakSalesDay.salesCount} · ${formatBrl(metrics.peakSalesDay.revenueBrl)})`
                  : '—'}
              </strong>
            </div>
          </div>

          {/* Tooltip fixo superior */}
          <div className="h-7 flex items-center justify-between px-3 rounded-lg bg-stone-50 border border-stone-200/80 text-xs">
            {activeDayTooltip ? (
              <>
                <span className="font-semibold text-stone-900">
                  {formatDayFull(activeDayTooltip.dayKey)}
                </span>
                <span className="text-stone-700 tabular-nums">
                  <strong>{activeDayTooltip.leadsCount}</strong> preenchimento(s) ·{' '}
                  <strong className="text-[#03422A]">{activeDayTooltip.salesCount}</strong> venda(s) ·{' '}
                  <strong className="text-[#03422A]">{formatBrl(activeDayTooltip.revenueBrl)}</strong>
                </span>
              </>
            ) : (
              <span className="text-stone-500">
                Mostrando {metrics.dailySeries.length} dia(s) no período selecionado.
              </span>
            )}
          </div>

          {metrics.dailySeries.length === 0 ? (
            <div className="h-44 flex items-center justify-center rounded-xl bg-[#F9F8F4] border border-stone-200 text-xs text-stone-500">
              Ainda não há registros neste período.
            </div>
          ) : (
            <div className="overflow-x-auto pb-1">
              <div
                className="h-48 flex items-end gap-1.5 pt-4 px-1"
                style={{ minWidth: Math.max(420, metrics.dailySeries.length * 24) }}
              >
                {metrics.dailySeries.map(d => {
                  const leadsPct = Math.round((d.leadsCount / maxDailyValue) * 100);
                  const salesPct = Math.round((d.salesCount / maxDailyValue) * 100);
                  const isHovered = hoveredDayKey === d.dayKey;
                  return (
                    <div
                      key={d.dayKey}
                      onMouseEnter={() => setHoveredDayKey(d.dayKey)}
                      onMouseLeave={() => setHoveredDayKey(null)}
                      className={`flex-1 flex flex-col items-center justify-end h-full rounded-t-md px-0.5 transition-colors ${
                        isHovered ? 'bg-stone-100' : ''
                      }`}
                    >
                      <div className="w-full flex-1 flex items-end justify-center gap-0.5">
                        <div
                          className="w-2.5 sm:w-3 rounded-t bg-[#03422A]/30 border border-[#03422A]/40 transition-all"
                          style={{
                            height: d.leadsCount > 0 ? `${Math.max(8, leadsPct)}%` : '2px',
                            opacity: d.leadsCount > 0 ? 1 : 0.25
                          }}
                          title={`${formatDayFull(d.dayKey)}: ${d.leadsCount} preenchimento(s)`}
                        />
                        <div
                          className="w-2.5 sm:w-3 rounded-t bg-[#73AF04] transition-all"
                          style={{
                            height: d.salesCount > 0 ? `${Math.max(8, salesPct)}%` : '2px',
                            opacity: d.salesCount > 0 ? 1 : 0.2
                          }}
                          title={`${formatDayFull(d.dayKey)}: ${d.salesCount} venda(s) (${formatBrl(d.revenueBrl)})`}
                        />
                      </div>
                      <span className="text-[10px] text-stone-500 tabular-nums mt-1.5 leading-none select-none">
                        {formatDayShort(d.dayKey)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Melhores Dias da Semana */}
        <section className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-serif font-semibold text-stone-900">
              Desempenho por Dia da Semana
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Identifique em quais dias seu público mais preenche e compra para otimizar anúncios.
            </p>
          </div>

          <div className="space-y-3">
            {metrics.weekdayOrdered.map(w => {
              const barPct = Math.round((w.leadsCount / maxWeekdayLeads) * 100);
              const isTop =
                metrics.topWeekdayByLeads &&
                metrics.topWeekdayByLeads.leadsCount > 0 &&
                w.label === metrics.topWeekdayByLeads.label;
              return (
                <div key={w.label} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className={`font-semibold ${isTop ? 'text-[#03422A]' : 'text-stone-700'}`}>
                      {w.label}
                      {isTop && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-[#03422A] font-bold">
                          Pico
                        </span>
                      )}
                    </span>
                    <span className="text-stone-600 tabular-nums">
                      <strong>{w.leadsCount}</strong> leads ·{' '}
                      <strong className="text-[#03422A]">{w.salesCount}</strong> vendas
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-stone-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isTop ? 'bg-[#03422A]' : 'bg-[#03422A]/45'
                      }`}
                      style={{ width: `${w.leadsCount > 0 ? Math.max(6, barPct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Funil de Conversão + Ações Rápidas */}
      <section className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-serif font-semibold text-stone-900">
              Funil de Conversão & Atalhos Operacionais
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Clique em qualquer etapa para abrir os contatos filtrados diretamente no CRM ou Fila Clínica.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            {
              label: '1. Pararam no Quiz',
              value: metrics.abandonedQuiz,
              sub: 'Oportunidade de resgate',
              tone: 'border-orange-200 bg-orange-50/70 text-orange-950',
              onClick: () => onOpenCrmFilter('quiz_em_andamento')
            },
            {
              label: '2. Concluíram Grátis',
              value: metrics.completedFree,
              sub: `${metrics.quizCompletionRate.toFixed(0)}% dos iniciados`,
              tone: 'border-stone-200 bg-[#F9F8F4] text-stone-900',
              onClick: () => onOpenCrmFilter('lead_gratuito')
            },
            {
              label: '3. Iniciaram Checkout',
              value: metrics.checkoutOrPaid,
              sub: 'Intenção de compra',
              tone: 'border-amber-200 bg-amber-50/70 text-amber-950',
              onClick: () => onOpenCrmFilter('checkout_iniciado')
            },
            {
              label: '4. Vendas Confirmadas',
              value: metrics.realPaidSalesCount,
              sub: formatBrl(metrics.totalRevenue),
              tone: 'border-[#03422A]/30 bg-emerald-50/70 text-[#03422A]',
              onClick: () => onOpenCrmFilter('cliente_pago')
            },
            {
              label: '5. Dietas Geradas',
              value: metrics.dietGeneratedCount,
              sub: `${metrics.pendingClinicalReview} na fila clínica`,
              tone: 'border-[#73AF04]/40 bg-[#73AF04]/10 text-[#03422A]',
              onClick: onOpenClinicalQueue
            }
          ].map(card => (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className={`p-4 rounded-xl border text-left space-y-1 hover:shadow-sm transition-all group ${card.tone}`}
            >
              <div className="flex items-center justify-between text-[11px] font-semibold opacity-80">
                <span>{card.label}</span>
                <ArrowRight className="w-3.5 h-3.5 opacity-60 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <p className="text-2xl font-serif font-semibold tabular-nums">{card.value}</p>
              <p className="text-[11px] opacity-80 tabular-nums">{card.sub}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Ranking de Afiliados + Desempenho de Cupons */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-white border border-stone-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-serif font-semibold text-stone-900 flex items-center gap-2">
                <Award className="w-4 h-4 text-[#73AF04]" />
                <span>Desempenho de Afiliados e Parceiros</span>
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Veja quem mais vendeu no período, faturamento gerado e comissões acumuladas.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAffiliates}
              className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <span>Gerenciar Afiliados</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {metrics.affiliateRanking.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-[#F9F8F4] border border-stone-200 text-xs text-stone-500">
              Nenhum afiliado cadastrado ou com vendas ainda.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-stone-500">
                    <th className="py-2 px-2.5 font-medium">Afiliado</th>
                    <th className="py-2 px-2.5 font-medium">Código</th>
                    <th className="py-2 px-2.5 font-medium text-right">Vendas</th>
                    <th className="py-2 px-2.5 font-medium text-right">Faturamento</th>
                    <th className="py-2 px-2.5 font-medium text-right">Comissão</th>
                    <th className="py-2 px-2.5 font-medium text-right">Status Comissão</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200/80">
                  {metrics.affiliateRanking.map(aff => (
                    <tr key={aff.email} className="hover:bg-stone-50/70">
                      <td className="py-2.5 px-2.5">
                        <p className="font-semibold text-stone-900">{aff.name}</p>
                        <p className="text-[11px] text-stone-500">{aff.email}</p>
                      </td>
                      <td className="py-2.5 px-2.5">
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-stone-100 border border-stone-200 text-stone-800">
                          {aff.code}
                        </span>
                        <span className="ml-1.5 text-[11px] text-stone-500">{aff.rate}%</span>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-semibold text-stone-900 tabular-nums">
                        {aff.salesCount}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-stone-800 tabular-nums">
                        {formatBrl(aff.revenueBrl)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-semibold text-[#03422A] tabular-nums">
                        {formatBrl(aff.commissionTotalBrl)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[11px] text-stone-600 tabular-nums">
                        {aff.availableBrl > 0 && (
                          <span className="inline-block mr-1.5 text-emerald-700 font-semibold">
                            Disp: {formatBrl(aff.availableBrl)}
                          </span>
                        )}
                        {aff.pendingHoldBrl > 0 && (
                          <span className="inline-block mr-1.5 text-amber-700">
                            7d: {formatBrl(aff.pendingHoldBrl)}
                          </span>
                        )}
                        {aff.paidBrl > 0 && (
                          <span className="inline-block text-stone-500">
                            Pago: {formatBrl(aff.paidBrl)}
                          </span>
                        )}
                        {aff.commissionTotalBrl === 0 && '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Cupons mais utilizados */}
        <section className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-serif font-semibold text-stone-900 flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#03422A]" />
              <span>Cupons de Desconto</span>
            </h2>
            <span className="text-[11px] text-stone-500">{metrics.topCoupons.length} cadastrado(s)</span>
          </div>

          {metrics.topCoupons.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-[#F9F8F4] border border-stone-200 text-xs text-stone-500">
              Nenhum cupom criado.
            </div>
          ) : (
            <div className="space-y-2.5">
              {metrics.topCoupons.slice(0, 8).map(cpn => (
                <div
                  key={cpn.id}
                  className="p-3 rounded-lg bg-[#F9F8F4] border border-stone-200 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-stone-900">{cpn.code}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                          cpn.active
                            ? 'bg-emerald-100 text-[#03422A]'
                            : 'bg-stone-200 text-stone-600'
                        }`}
                      >
                        {cpn.active ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 truncate">
                      {cpn.discountType === 'percent'
                        ? `${cpn.discountValue}% OFF`
                        : `${formatBrl(cpn.discountValue)} OFF`}
                      {cpn.description ? ` · ${cpn.description}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className="font-bold text-[#03422A]">{cpn.usesCount || 0} uso(s)</p>
                    {cpn.maxUses ? (
                      <p className="text-[10px] text-stone-500">de {cpn.maxUses}</p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
