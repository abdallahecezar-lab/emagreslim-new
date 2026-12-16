import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Download,
  FileText,
  Gift,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Utensils,
  Wallet
} from 'lucide-react';
import { PRESET_SCENARIOS } from '../shared/catalog';
import { computeFreeMappingAnalysis } from '../shared/clinicalEngine';
import type {
  AffiliateCommission,
  AffiliatePayoutRequest,
  AffiliateProfile,
  AssessmentInput,
  AssessmentRecord,
  LeadRecord,
  PixKeyType,
  RefundRequestRecord
} from '../shared/types';
import {
  exportAssessmentAnswersPdf,
  exportAssessmentPlanPdf,
  exportFreeMappingPdf,
  exportOnePageFridgePdf
} from '../utils/pdfExport';
import { DietDeliverableSection } from './DietDeliverableSection';

const CLIENT_TOKEN_KEY = 'emagreslim_client_token';

export interface PendingPaidDraft {
  orderId: string;
  includeChaFit21D: boolean;
  totalAmountBrl: number;
  updatedAt: string;
  resumeToken?: string;
  currentPaidStep?: number;
  paidStepLabel?: string;
  formData: AssessmentInput | null;
}

interface EligibleRefundOrder {
  orderId: string;
  assessmentId?: string;
  purchasedAt: string;
  amountBrl: number;
  expiresAt: string;
  daysLeft: number;
}

interface ClientAffiliateData {
  profile: AffiliateProfile;
  referralLink: string;
  balances: {
    pendingHoldBrl: number;
    availableBrl: number;
    requestedBrl: number;
    paidBrl: number;
    cancelledBrl: number;
  };
  commissions: AffiliateCommission[];
  payoutRequests: AffiliatePayoutRequest[];
}

interface ClientPortalData {
  email: string;
  memberName: string;
  latestLead: LeadRecord | null;
  assessments: AssessmentRecord[];
  pendingDrafts: PendingPaidDraft[];
  hasChaFit21D: boolean;
  affiliate?: ClientAffiliateData | null;
  refundRequests?: RefundRequestRecord[];
  eligibleRefundOrders?: EligibleRefundOrder[];
}

function formatBrl(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('pt-BR');
}

interface ClientPortalViewProps {
  onStartReassessment: (prefill: {
    email: string;
    memberName: string;
    whatsapp?: string;
    lastAssessment?: AssessmentRecord;
    latestLead?: LeadRecord | null;
  }) => void;
  onResumePendingOrder: (draft: PendingPaidDraft) => void;
  onDownloadChaFitEbook: (orderId: string, assessmentId?: string) => Promise<void>;
  onPurchaseChaFitUpsell: (orderId: string, assessmentId?: string) => Promise<void>;
  onBackHome: () => void;
}

export const ClientPortalView: React.FC<ClientPortalViewProps> = ({
  onStartReassessment,
  onResumePendingOrder,
  onDownloadChaFitEbook,
  onPurchaseChaFitUpsell,
  onBackHome
}) => {
  const [token, setToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem(CLIENT_TOKEN_KEY) || '';
  });
  const [emailInput, setEmailInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [devPreviewCode, setDevPreviewCode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [portalData, setPortalData] = useState<ClientPortalData | null>(null);
  const [openedAssessmentId, setOpenedAssessmentId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'diets' | 'affiliate'>('diets');

  // Estado de Afiliado (PIX + Saque)
  const [pixKeyType, setPixKeyType] = useState<PixKeyType>('cpf');
  const [pixKey, setPixKey] = useState('');
  const [holderName, setHolderName] = useState('');
  const [holderCpf, setHolderCpf] = useState('');
  const [affiliateBusy, setAffiliateBusy] = useState(false);
  const [affiliateFeedback, setAffiliateFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  // Estado de Reembolso (Garantia 7 dias CDC)
  const [refundOrderId, setRefundOrderId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundFeedback, setRefundFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const fetchPortal = useCallback(async (authToken: string) => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/client/portal', {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (res.status === 401) {
        localStorage.removeItem(CLIENT_TOKEN_KEY);
        setToken('');
        setPortalData(null);
        return;
      }
      const data = (await res.json()) as ClientPortalData & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível carregar sua Área do Cliente.');
        return;
      }
      setPortalData(data);
      if (data.affiliate?.profile) {
        const p = data.affiliate.profile;
        setPixKeyType(p.pixKeyType || 'cpf');
        setPixKey(p.pixKey || '');
        setHolderName(p.holderName || data.memberName || '');
        setHolderCpf(p.holderCpf || '');
        if (data.assessments.length === 0 && data.pendingDrafts.length === 0) {
          setActiveTab('affiliate');
        }
      }
    } catch {
      setErrorMsg('Erro de conexão ao carregar sua Área do Cliente.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      fetchPortal(token);
    }
  }, [token, fetchPortal]);

  const handleSavePixInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setAffiliateBusy(true);
    setAffiliateFeedback(null);
    try {
      const res = await fetch('/api/client/affiliate/payout-info', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ pixKeyType, pixKey, holderName, holderCpf })
      });
      const data = await res.json();
      if (!res.ok) {
        setAffiliateFeedback({ type: 'error', text: data.error || 'Erro ao salvar chave PIX.' });
        return;
      }
      setAffiliateFeedback({
        type: 'ok',
        text: 'Dados de recebimento PIX salvos com sucesso!'
      });
      await fetchPortal(token);
    } catch {
      setAffiliateFeedback({ type: 'error', text: 'Erro de conexão ao salvar dados PIX.' });
    } finally {
      setAffiliateBusy(false);
    }
  };

  const handleRequestWithdraw = async () => {
    if (!token) return;
    setAffiliateBusy(true);
    setAffiliateFeedback(null);
    try {
      const res = await fetch('/api/client/affiliate/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }
      });
      const data = await res.json();
      if (!res.ok) {
        setAffiliateFeedback({
          type: 'error',
          text: data.error || 'Não foi possível registrar seu pedido de saque.'
        });
        return;
      }
      setAffiliateFeedback({
        type: 'ok',
        text: `Pedido de saque ${data.payout.id} no valor de ${formatBrl(data.payout.amountBrl)} registrado! Nossa equipe realizará o PIX em breve.`
      });
      await fetchPortal(token);
    } catch {
      setAffiliateFeedback({ type: 'error', text: 'Falha de comunicação ao solicitar saque.' });
    } finally {
      setAffiliateBusy(false);
    }
  };

  const handleSubmitRefund = async (orderId: string) => {
    if (!token) return;
    if (refundReason.trim().length < 5) {
      setRefundFeedback({
        type: 'error',
        text: 'Escreva brevemente o motivo (mínimo 5 caracteres) para registrar o pedido.'
      });
      return;
    }
    setRefundBusy(true);
    setRefundFeedback(null);
    try {
      const res = await fetch('/api/client/refund-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ orderId, reason: refundReason.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        setRefundFeedback({
          type: 'error',
          text: data.error || 'Não foi possível registrar a solicitação de reembolso.'
        });
        return;
      }
      setRefundOrderId(null);
      setRefundReason('');
      setRefundFeedback({
        type: 'ok',
        text: 'Solicitação de reembolso (Garantia 7 dias) registrada com sucesso. Nossa equipe fará o estorno pelo Mercado Pago.'
      });
      await fetchPortal(token);
    } catch {
      setRefundFeedback({ type: 'error', text: 'Erro de conexão ao enviar solicitação.' });
    } finally {
      setRefundBusy(false);
    }
  };

  const handleCopyLink = (url: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(url);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2500);
    }
  };

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMessage(null);
    setDevPreviewCode(null);
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Informe o e-mail que você usou na avaliação ou compra.');
      return;
    }
    setIsLoading(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18000);
    try {
      const res = await fetch('/api/client/request-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
        signal: controller.signal
      });
      const text = await res.text();
      let data: { error?: string; message?: string; devPreviewCode?: string } = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = {};
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível enviar o código agora. Tente novamente.');
        return;
      }
      setOtpRequested(true);
      setInfoMessage(
        data.message ||
          'Enviamos um código de 6 dígitos para o seu e-mail. Confira também a pasta Spam/Promoções.'
      );
      if (data.devPreviewCode) {
        setDevPreviewCode(data.devPreviewCode);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('O servidor demorou para responder. Tente novamente em alguns segundos.');
      } else {
        setErrorMsg('Falha de comunicação com o servidor.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanEmail = emailInput.trim().toLowerCase();
    const cleanCode = codeInput.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setErrorMsg('Digite os 6 dígitos do código enviado para seu e-mail.');
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch('/api/client/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, code: cleanCode })
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setErrorMsg(data.error || 'Código inválido ou expirado.');
        return;
      }
      localStorage.setItem(CLIENT_TOKEN_KEY, data.token);
      setToken(data.token);
      setCodeInput('');
      setOtpRequested(false);
    } catch {
      setErrorMsg('Erro ao validar código de acesso.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(CLIENT_TOKEN_KEY);
    setToken('');
    setPortalData(null);
    setOpenedAssessmentId(null);
    setOtpRequested(false);
  };

  const handleDownloadFreeMappingFromPortal = () => {
    if (!portalData) return;
    const latestAsm = portalData.assessments[0];
    const lead = portalData.latestLead;
    const baseInput: AssessmentInput = latestAsm
      ? latestAsm.input
      : {
          ...PRESET_SCENARIOS.preset_a_eligible.data,
          memberName: portalData.memberName,
          email: portalData.email,
          whatsapp: lead?.whatsapp || '',
          sex: lead?.sex || 'feminino',
          age: lead?.age || 32,
          weightKg: lead?.weightKg || 75,
          heightCm: lead?.heightCm || 165,
          targetWeightKg: lead?.targetWeightKg || 65,
          freePrimaryBarrier: lead?.primaryBarrier || 'fome_noturna_tarde',
          healthConditions: ['nenhuma'],
          bariatricHistory: false
        };
    const analysis = computeFreeMappingAnalysis(baseInput);
    exportFreeMappingPdf(baseInput, analysis);
  };

  // Tela de acesso (sem login ainda)
  if (!token || !portalData) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
          <div className="space-y-2">
            <span className="text-xs font-semibold text-[#03422A] inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>Área do Cliente · Acesso Protegido</span>
            </span>
            <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
              Acesse sua dieta, PDFs e reavaliações
            </h1>
            <p className="text-sm text-stone-600 leading-relaxed">
              Perdeu seu plano alimentar ou quer acompanhar sua evolução? Informe o e-mail usado no cadastro para receber um código seguro de 6 dígitos.
            </p>
          </div>

          {!otpRequested ? (
            <form onSubmit={handleRequestCode} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Seu e-mail cadastrado
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={e => setEmailInput(e.target.value)}
                    placeholder="seuemail@exemplo.com.br"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-stone-300 text-sm focus:border-[#03422A] focus:outline-none"
                  />
                </div>
              </div>

              {errorMsg && (
                <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <KeyRound className="w-4 h-4" />
                <span>{isLoading ? 'Enviando código...' : 'Receber código por e-mail'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyCode} className="space-y-4">
              {infoMessage && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 leading-relaxed">
                  {infoMessage}
                </div>
              )}

              {devPreviewCode && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
                  Modo preview local (SMTP não ativo): use o código <strong className="font-mono">{devPreviewCode}</strong>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Código de 6 dígitos enviado para <strong>{emailInput}</strong>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={codeInput}
                  onChange={e => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-4 py-3 rounded-xl border border-stone-300 text-center text-2xl font-mono tracking-[0.4em] tabular-nums focus:border-[#03422A] focus:outline-none"
                />
              </div>

              {errorMsg && (
                <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-sm font-semibold"
              >
                {isLoading ? 'Validando...' : 'Entrar na Área do Cliente'}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setOtpRequested(false);
                    setErrorMsg(null);
                  }}
                  className="text-stone-500 hover:text-stone-800 font-medium"
                >
                  Trocar e-mail
                </button>
                <button
                  type="button"
                  onClick={handleRequestCode}
                  disabled={isLoading}
                  className="text-[#03422A] hover:underline font-semibold"
                >
                  Reenviar código
                </button>
              </div>
            </form>
          )}

          <div className="pt-4 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500">
            <span>Seus dados são protegidos pela LGPD.</span>
            <button
              type="button"
              onClick={onBackHome}
              className="font-semibold text-stone-700 hover:text-[#03422A]"
            >
              Voltar ao início
            </button>
          </div>
        </div>
      </div>
    );
  }

  const latestAssessment = portalData.assessments[0];
  const currentWeight = latestAssessment?.input.weightKg ?? portalData.latestLead?.weightKg ?? 0;
  const targetWeight =
    latestAssessment?.input.targetWeightKg ?? portalData.latestLead?.targetWeightKg ?? 0;
  const openedRecord = portalData.assessments.find(a => a.id === openedAssessmentId) || null;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Cabeçalho do Cliente */}
      <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <span className="text-xs font-semibold text-[#03422A]">Área do Cliente EmagreSLIM</span>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
            Olá, {portalData.memberName}
          </h1>
          <p className="text-xs sm:text-sm text-stone-600">
            E-mail verificado: <strong>{portalData.email}</strong> · Todos os seus planos, PDFs e reavaliações ficam guardados aqui.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              onStartReassessment({
                email: portalData.email,
                memberName: portalData.memberName,
                whatsapp: latestAssessment?.input.whatsapp || portalData.latestLead?.whatsapp,
                lastAssessment: latestAssessment,
                latestLead: portalData.latestLead
              })
            }
            className="px-4 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Nova Reavaliação de Evolução</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="px-3.5 py-2.5 rounded-xl border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </div>

      {/* Navegação Interna: Dietas vs Indique e Ganhe (50%) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('diets')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            activeTab === 'diets'
              ? 'bg-[#03422A] text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
          }`}
        >
          <Utensils className="w-3.5 h-3.5" />
          <span>Minhas Dietas, PDFs e Pedidos</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('affiliate')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
            activeTab === 'affiliate'
              ? 'bg-[#03422A] text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
          }`}
        >
          <Gift className="w-3.5 h-3.5" />
          <span>
            Indique e Ganhe ({Math.round((portalData.affiliate?.profile.commissionRate ?? 0.5) * 100)}%)
          </span>
          {portalData.affiliate && portalData.affiliate.balances.availableBrl > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-[#73AF04] text-white text-[10px] font-bold tabular-nums">
              {formatBrl(portalData.affiliate.balances.availableBrl)}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'diets' ? (
        <>
          {/* Resumo Rápido */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-1">
              <span className="text-xs text-stone-500">Último Peso → Meta</span>
              <p className="text-2xl font-serif font-semibold text-stone-900 tabular-nums">
                {currentWeight > 0 ? `${currentWeight} kg → ${targetWeight} kg` : 'Em definição'}
              </p>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-1">
              <span className="text-xs text-stone-500">Planos & Ciclos Salvos</span>
              <p className="text-2xl font-serif font-semibold text-[#03422A] tabular-nums">
                {portalData.assessments.length}
              </p>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-1">
              <span className="text-xs text-stone-500">Complemento CháFit 21D</span>
              <p className="text-lg font-serif font-semibold text-stone-900">
                {portalData.hasChaFit21D ? 'Liberado para download' : 'Disponível por R$ 27,90'}
              </p>
            </div>
          </div>

          {/* Pedidos Pagos Pendentes de Preenchimento */}
          {portalData.pendingDrafts.length > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#03422A]">
                  Você tem uma avaliação paga pronta para finalizar!
                </p>
                <p className="text-xs text-stone-700">
                  Pedido <strong className="font-mono">{portalData.pendingDrafts[0].orderId}</strong> confirmado.{' '}
                  {portalData.pendingDrafts[0].currentPaidStep &&
                  portalData.pendingDrafts[0].currentPaidStep > 1
                    ? `Você parou na etapa ${portalData.pendingDrafts[0].currentPaidStep}${
                        portalData.pendingDrafts[0].paidStepLabel
                          ? ` (${portalData.pendingDrafts[0].paidStepLabel})`
                          : ''
                      } — clique ao lado para continuar exatamente de onde parou.`
                    : 'Clique ao lado para concluir suas respostas e liberar sua dieta.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onResumePendingOrder(portalData.pendingDrafts[0])}
                className="px-4 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <span>
                  {portalData.pendingDrafts[0].currentPaidStep &&
                  portalData.pendingDrafts[0].currentPaidStep > 1
                    ? 'Continuar de onde parei'
                    : 'Continuar Avaliação'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Meus Planos Alimentares & Histórico */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-serif font-semibold text-stone-900">
                Meus Planos Alimentares & Avaliações
              </h2>
              <span className="text-xs text-stone-500">
                Baixe seus PDFs quantas vezes precisar
              </span>
            </div>

            {portalData.assessments.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-2xl p-6 text-sm text-stone-600 space-y-3">
                <p>
                  Você ainda não possui um plano alimentar completo gerado neste e-mail. Sua avaliação inicial gratuita está logo abaixo!
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {portalData.assessments.map(record => {
                  const isOpen = openedAssessmentId === record.id;
                  const rx = record.engineResult.prescription;
                  return (
                    <div
                      key={record.id}
                      className="bg-white border border-stone-200 rounded-2xl p-5 sm:p-6 space-y-4"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-stone-500 tabular-nums">
                            <span>{record.id}</span>
                            <span>·</span>
                            <span>
                              {record.input.journeyType === 'reassessment'
                                ? `Reavaliação #${record.assessmentNumber}`
                                : `Avaliação Completa #${record.assessmentNumber}`}
                            </span>
                            <span>·</span>
                            <span>{formatShortDate(record.submittedAt)}</span>
                          </div>
                          <h3 className="text-lg font-serif font-semibold text-stone-900">
                            {record.status === 'completed'
                              ? `Plano Alimentar Liberado — ${rx?.targetKcal ?? '--'} kcal/dia`
                              : record.status === 'awaiting_review' ||
                                  record.status === 'awaiting_member_clarification'
                                ? 'Em Revisão Individual pela Equipe Clínica (até 24h)'
                                : 'Registro Clínico'}
                          </h3>
                          <p className="text-xs text-stone-600 tabular-nums">
                            Peso registrado: <strong>{record.input.weightKg} kg</strong> → Meta{' '}
                            <strong>{record.input.targetWeightKg} kg</strong>
                            {rx
                              ? ` · Proteína ${rx.macros.proteinG}g · Água ${(rx.waterTargetMl / 1000).toFixed(1)} L/dia`
                              : ''}
                          </p>
                          {rx?.reassessmentStrategySummary && (
                            <p className="text-xs text-[#03422A] font-medium pt-0.5">
                              {rx.reassessmentStrategySummary}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {record.status === 'completed' && rx && (
                            <>
                              <button
                                type="button"
                                onClick={() => setOpenedAssessmentId(isOpen ? null : record.id)}
                                className="px-3.5 py-2 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <Utensils className="w-3.5 h-3.5" />
                                <span>{isOpen ? 'Ocultar Dieta' : 'Abrir Dieta na Tela'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => exportOnePageFridgePdf(record)}
                                className="px-3.5 py-2 rounded-lg border border-[#03422A]/40 bg-[#03422A]/[0.04] hover:bg-[#03422A]/10 text-[#03422A] text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Dieta Resumida (1 Folha)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => exportAssessmentPlanPdf(record)}
                                className="px-3.5 py-2 rounded-lg border border-stone-300 hover:bg-stone-50 text-stone-800 text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Plano Completo (PDF)</span>
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => exportAssessmentAnswersPdf(record)}
                            className="px-3.5 py-2 rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <ClipboardList className="w-3.5 h-3.5" />
                            <span>Respostas (PDF)</span>
                          </button>

                          {record.includeChaFit21D ? (
                            <button
                              type="button"
                              onClick={() => onDownloadChaFitEbook(record.orderId, record.id)}
                              className="px-3.5 py-2 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-[#03422A] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>Baixar CháFit 21D</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onPurchaseChaFitUpsell(record.orderId, record.id)}
                              className="px-3.5 py-2 rounded-lg border border-emerald-300 hover:bg-emerald-50 text-[#03422A] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>Adicionar CháFit 21D (R$ 27,90)</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {record.status !== 'completed' && (
                        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center gap-2">
                          <Clock className="w-4 h-4 shrink-0" />
                          <span>
                            {record.engineResult.blockedMessage ||
                              'Sua avaliação está em análise clínica individual. Assim que a equipe liberar, sua dieta completa aparecerá automaticamente aqui e no seu e-mail.'}
                          </span>
                        </div>
                      )}

                      {isOpen && openedRecord && openedRecord.status === 'completed' && (
                        <div className="pt-4 border-t border-stone-200">
                          <DietDeliverableSection evaluation={openedRecord} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Minha Avaliação Inicial Gratuita */}
          <section className="bg-white border border-stone-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs font-semibold text-[#03422A] inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Mapeamento Inicial Salvo</span>
              </span>
              <h3 className="text-lg font-serif font-semibold text-stone-900">
                Sua Avaliação Inicial Gratuita (PDF)
              </h3>
              <p className="text-xs text-stone-600">
                Baixe novamente seu ponto de partida com IMC, estimativa energética, meta hídrica e previsão de ciclos.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadFreeMappingFromPortal}
              className="px-4 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-50 text-stone-800 text-xs font-semibold inline-flex items-center gap-2 shrink-0"
            >
              <FileText className="w-4 h-4 text-[#03422A]" />
              <span>Baixar Avaliação Inicial (PDF)</span>
            </button>
          </section>

          {/* Garantia Legal de 7 Dias (CDC) */}
          {((portalData.eligibleRefundOrders && portalData.eligibleRefundOrders.length > 0) ||
            (portalData.refundRequests && portalData.refundRequests.length > 0)) && (
            <section className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-stone-600 inline-flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Garantia Legal de 7 Dias (Código de Defesa do Consumidor)</span>
                </span>
                <h3 className="text-lg font-serif font-semibold text-stone-900">
                  Pedidos dentro do prazo de garantia
                </h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Conforme a legislação brasileira, você pode solicitar o cancelamento e estorno integral em até 7 dias corridos após a compra.
                </p>
              </div>

              {refundFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs border ${
                    refundFeedback.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {refundFeedback.text}
                </div>
              )}

              {portalData.eligibleRefundOrders?.map(order => (
                <div
                  key={order.orderId}
                  className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-stone-900 font-mono">
                        Pedido {order.orderId} · {formatBrl(order.amountBrl)}
                      </p>
                      <p className="text-stone-500">
                        Compra em {formatShortDate(order.purchasedAt)} · Restam{' '}
                        <strong>{order.daysLeft} dia(s)</strong> de garantia
                      </p>
                    </div>
                    {refundOrderId !== order.orderId && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundFeedback(null);
                          setRefundOrderId(order.orderId);
                          setRefundReason('');
                        }}
                        className="px-3.5 py-2 rounded-lg border border-stone-300 hover:bg-white text-stone-700 text-xs font-semibold shrink-0"
                      >
                        Solicitar reembolso
                      </button>
                    )}
                  </div>

                  {refundOrderId === order.orderId && (
                    <div className="pt-2 border-t border-stone-200 space-y-2.5">
                      <label className="block text-xs font-semibold text-stone-700">
                        Conte brevemente o motivo da solicitação:
                      </label>
                      <textarea
                        rows={2}
                        value={refundReason}
                        onChange={e => setRefundReason(e.target.value)}
                        placeholder="Ex.: Não me adaptei ao formato neste momento."
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 text-xs bg-white"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={refundBusy}
                          onClick={() => void handleSubmitRefund(order.orderId)}
                          className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-xs font-semibold"
                        >
                          {refundBusy ? 'Registrando...' : 'Confirmar pedido de reembolso'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRefundOrderId(null)}
                          className="px-3 py-2 rounded-lg border border-stone-200 text-xs font-semibold text-stone-600"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {portalData.refundRequests && portalData.refundRequests.length > 0 && (
                <div className="space-y-2 pt-2">
                  <p className="text-xs font-semibold text-stone-700">Solicitações registradas:</p>
                  {portalData.refundRequests.map(reqItem => (
                    <div
                      key={reqItem.id}
                      className="p-3 rounded-xl border border-stone-200 text-xs flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-semibold text-stone-900">
                          {reqItem.orderId}
                        </span>{' '}
                        · {formatBrl(reqItem.amountBrl)} · Solicitado em{' '}
                        {formatShortDate(reqItem.requestedAt)}
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded font-semibold ${
                          reqItem.status === 'approved_refunded'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : reqItem.status === 'rejected'
                              ? 'bg-rose-50 text-rose-800 border border-rose-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {reqItem.status === 'approved_refunded'
                          ? 'Estornado'
                          : reqItem.status === 'rejected'
                            ? 'Recusado'
                            : 'Em análise'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      ) : (
        /* ABA INDIQUE E GANHE (50% COMISSÃO · 10 DIAS CARÊNCIA · SAQUE PIX SEM VALOR MÍNIMO) */
        <section className="space-y-6">
          {!portalData.affiliate ? (
            <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center space-y-3">
              <Gift className="w-8 h-8 text-[#03422A] mx-auto" />
              <h2 className="text-2xl font-serif font-semibold text-stone-900">
                Programa Indique e Ganhe 50%
              </h2>
              <p className="text-sm text-stone-600 max-w-xl mx-auto leading-relaxed">
                Assim que você adquirir seu Plano Personalizado EmagreSLIM, seu link exclusivo de indicação e seu painel de comissões de 50% são liberados automaticamente aqui.
              </p>
            </div>
          ) : (
            <>
              {/* Card Principal do Link de Afiliado */}
              <div className="bg-[#03422A] text-white rounded-2xl p-6 sm:p-8 space-y-5">
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#A3E635] inline-flex items-center gap-1.5">
                    <Gift className="w-4 h-4" />
                    <span>
                      Programa Oficial de Afiliados EmagreSLIM ·{' '}
                      {Math.round((portalData.affiliate.profile.commissionRate ?? 0.5) * 100)}% de Comissão
                    </span>
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-serif font-semibold">
                    Indique o EmagreSLIM e ganhe{' '}
                    {Math.round((portalData.affiliate.profile.commissionRate ?? 0.5) * 100)}% de cada compra feita pelo seu link
                  </h2>
                  <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed max-w-2xl">
                    Compartilhe seu link exclusivo nas redes sociais ou no WhatsApp. Cada comissão fica em carência por <strong>10 dias</strong> (prazo de segurança da garantia legal de 7 dias) e depois fica liberada para saque via PIX <strong>sem valor mínimo</strong>.
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-white/10 border border-emerald-700/70 space-y-3">
                  <p className="text-[11px] font-semibold text-emerald-200 uppercase tracking-wider">
                    Seu link exclusivo de indicação (Código: {portalData.affiliate.profile.referralCode})
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      readOnly
                      value={portalData.affiliate.referralLink}
                      className="flex-1 px-3.5 py-2.5 rounded-lg bg-white text-stone-900 text-xs font-mono select-all"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopyLink(portalData.affiliate!.referralLink)}
                      className="px-4 py-2.5 rounded-lg bg-[#73AF04] hover:bg-[#5E9103] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{linkCopied ? 'Link copiado!' : 'Copiar link'}</span>
                    </button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `Estou fazendo o plano nutricional EmagreSLIM e gostando muito! Faz sua avaliação gratuita pelo meu link: ${portalData.affiliate.referralLink}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2.5 rounded-lg bg-white text-[#03422A] hover:bg-emerald-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  </div>
                </div>
              </div>

              {/* 4 Cards de Saldo */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-1">
                  <span className="text-xs text-stone-500">Em Carência (10 dias)</span>
                  <p className="text-2xl font-serif font-semibold text-amber-700 tabular-nums">
                    {formatBrl(portalData.affiliate.balances.pendingHoldBrl)}
                  </p>
                </div>
                <div className="bg-white border border-emerald-300 rounded-xl p-5 space-y-1">
                  <span className="text-xs font-semibold text-[#03422A]">Disponível p/ Saque</span>
                  <p className="text-2xl font-serif font-semibold text-[#03422A] tabular-nums">
                    {formatBrl(portalData.affiliate.balances.availableBrl)}
                  </p>
                </div>
                <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-1">
                  <span className="text-xs text-stone-500">Saque Solicitado</span>
                  <p className="text-2xl font-serif font-semibold text-stone-800 tabular-nums">
                    {formatBrl(portalData.affiliate.balances.requestedBrl)}
                  </p>
                </div>
                <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-1">
                  <span className="text-xs text-stone-500">Total Já Recebido</span>
                  <p className="text-2xl font-serif font-semibold text-emerald-700 tabular-nums">
                    {formatBrl(portalData.affiliate.balances.paidBrl)}
                  </p>
                </div>
              </div>

              {affiliateFeedback && (
                <div
                  className={`p-4 rounded-xl text-xs border font-medium ${
                    affiliateFeedback.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {affiliateFeedback.text}
                </div>
              )}

              {/* Conta PIX + Botão de Saque (Sem Valor Mínimo) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <form
                  onSubmit={handleSavePixInfo}
                  className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl p-6 space-y-4"
                >
                  <div className="space-y-1">
                    <h3 className="text-lg font-serif font-semibold text-stone-900">
                      Dados Bancários (PIX) para Recebimento
                    </h3>
                    <p className="text-xs text-stone-600">
                      Cadastre sua chave PIX para receber suas comissões assim que solicitar o saque.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Tipo de chave PIX
                      </label>
                      <select
                        value={pixKeyType}
                        onChange={e => setPixKeyType(e.target.value as PixKeyType)}
                        className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs bg-white"
                      >
                        <option value="cpf">CPF</option>
                        <option value="email">E-mail</option>
                        <option value="telefone">Telefone / Celular</option>
                        <option value="aleatoria">Chave Aleatória</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Chave PIX
                      </label>
                      <input
                        type="text"
                        required
                        value={pixKey}
                        onChange={e => setPixKey(e.target.value)}
                        placeholder="Digite sua chave PIX"
                        className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Nome completo do titular
                      </label>
                      <input
                        type="text"
                        required
                        value={holderName}
                        onChange={e => setHolderName(e.target.value)}
                        placeholder="Nome conforme conta bancária"
                        className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        CPF do titular
                      </label>
                      <input
                        type="text"
                        required
                        value={holderCpf}
                        onChange={e => setHolderCpf(e.target.value)}
                        placeholder="000.000.000-00"
                        className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs tabular-nums"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={affiliateBusy}
                    className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    {affiliateBusy ? 'Salvando...' : 'Salvar Dados PIX'}
                  </button>
                </form>

                <div className="lg:col-span-5 bg-[#F9F8F4] border border-stone-200 rounded-2xl p-6 flex flex-col justify-between space-y-4">
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-[#03422A] inline-flex items-center gap-1.5">
                      <Wallet className="w-4 h-4" />
                      <span>Solicitar Recebimento (Sem Valor Mínimo)</span>
                    </span>
                    <p className="text-3xl font-serif font-semibold text-stone-900 tabular-nums">
                      {formatBrl(portalData.affiliate.balances.availableBrl)}
                    </p>
                    <p className="text-xs text-stone-600 leading-relaxed">
                      Qualquer comissão que já completou 10 dias sem reembolso pode ser sacada imediatamente para sua chave PIX cadastrada.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={
                      affiliateBusy ||
                      portalData.affiliate.balances.availableBrl <= 0 ||
                      !portalData.affiliate.profile.pixKey
                    }
                    onClick={() => void handleRequestWithdraw()}
                    className="w-full py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
                  >
                    <Wallet className="w-4 h-4" />
                    <span>
                      {portalData.affiliate.balances.availableBrl > 0
                        ? `Solicitar Saque de ${formatBrl(portalData.affiliate.balances.availableBrl)}`
                        : 'Sem saldo liberado no momento'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Histórico de Indicações / Comissões */}
              <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-4">
                <h3 className="text-lg font-serif font-semibold text-stone-900">
                  Minhas Indicações e Comissões (50%)
                </h3>
                {portalData.affiliate.commissions.length === 0 ? (
                  <p className="text-xs text-stone-500">
                    Ainda não há compras registradas pelo seu link. Compartilhe acima para começar a acumular 50% em cada indicação!
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-stone-200 text-stone-500">
                          <th className="py-2 pr-3 font-semibold">Indicado</th>
                          <th className="py-2 pr-3 font-semibold">Valor Pago</th>
                          <th className="py-2 pr-3 font-semibold">Sua Comissão (50%)</th>
                          <th className="py-2 pr-3 font-semibold">Liberação (10d)</th>
                          <th className="py-2 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {portalData.affiliate.commissions.map(c => (
                          <tr key={c.id}>
                            <td className="py-2.5 pr-3 font-medium text-stone-900">
                              {c.buyerName.split(' ')[0]}
                              <span className="block text-[10px] text-stone-400 font-mono">
                                {c.orderId}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums text-stone-700">
                              {formatBrl(c.orderAmountBrl)}
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums font-semibold text-[#03422A]">
                              {formatBrl(c.commissionBrl)}{' '}
                              <span className="text-[10px] font-normal text-stone-500">
                                ({Math.round((c.commissionRate ?? 0.5) * 100)}%)
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 tabular-nums text-stone-600">
                              {formatShortDate(c.availableAt)}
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
                                  ? 'Em carência (10d)'
                                  : c.status === 'available'
                                    ? 'Disponível'
                                    : c.status === 'requested'
                                      ? 'Saque solicitado'
                                      : c.status === 'paid'
                                        ? 'Pago via PIX'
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

              {/* Histórico de Saques PIX */}
              {portalData.affiliate.payoutRequests.length > 0 && (
                <div className="bg-white border border-stone-200 rounded-2xl p-6 space-y-3">
                  <h3 className="text-lg font-serif font-semibold text-stone-900">
                    Histórico de Pedidos de Saque
                  </h3>
                  <div className="space-y-2">
                    {portalData.affiliate.payoutRequests.map(p => (
                      <div
                        key={p.id}
                        className="p-3.5 rounded-xl bg-[#F9F8F4] border border-stone-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold text-stone-900">{p.id}</span> ·{' '}
                          <strong className="text-[#03422A]">{formatBrl(p.amountBrl)}</strong> · PIX{' '}
                          {p.pixKeyType.toUpperCase()}: {p.pixKey}
                          <span className="block text-[11px] text-stone-500">
                            Solicitado em {formatShortDate(p.requestedAt)}
                            {p.adminNote ? ` · ${p.adminNote}` : ''}
                          </span>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded font-semibold ${
                            p.status === 'paid'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : p.status === 'rejected'
                                ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {p.status === 'paid'
                            ? 'PIX Pago'
                            : p.status === 'rejected'
                              ? 'Recusado'
                              : 'Aguardando pagamento'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
};
