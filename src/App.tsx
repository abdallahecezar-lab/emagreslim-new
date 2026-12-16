import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ExternalLink, MessageCircle } from 'lucide-react';
import { AdminBlogView } from './components/AdminBlogView';
import { AdminCouponsAffiliatesView } from './components/AdminCouponsAffiliatesView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AdminLoginView } from './components/AdminLoginView';
import { ArchitectureSpecsView } from './components/ArchitectureSpecsView';
import { BlogPublicView } from './components/BlogPublicView';
import { ClientPortalView } from './components/ClientPortalView';
import { ClinicalQueueView } from './components/ClinicalQueueView';
import { EmailGtmAuditView } from './components/EmailGtmAuditView';
import { LeadsCrmView, type ManualClientGrantPayload } from './components/LeadsCrmView';
import type { PendingPaidOrderPayload } from './components/FreeAssessmentInteractive';
import { MemberJourneyView, type JourneyStep } from './components/MemberJourneyView';
import { TopBar, type AppTab } from './components/TopBar';
import { PRESET_SCENARIOS } from './shared/catalog';
import { evaluateDataSanityLock } from './shared/clinicalEngine';
import type {
  AffiliateCommission,
  AffiliatePayoutRequest,
  AffiliateProfile,
  AssessmentInput,
  AssessmentRecord,
  BlogPost,
  CouponRecord,
  EmailOutboxItem,
  GtmAuditEvent,
  LeadRecord,
  LeadStage,
  MarketingCampaignRecord,
  RefundRequestRecord
} from './shared/types';
import {
  createMetaEventId,
  getMetaBrowserContext,
  pushDataLayerEvent
} from './utils/analytics';
import emagreslimLogo from './assets/images/emagreslim-logo.png';

interface AdminServerState {
  assessments: AssessmentRecord[];
  emailOutbox: EmailOutboxItem[];
  gtmEvents: GtmAuditEvent[];
  leads?: LeadRecord[];
  blogPosts?: BlogPost[];
  coupons?: CouponRecord[];
  affiliates?: Record<string, AffiliateProfile>;
  commissions?: AffiliateCommission[];
  payoutRequests?: AffiliatePayoutRequest[];
  refundRequests?: RefundRequestRecord[];
  marketingCampaigns?: MarketingCampaignRecord[];
  unsubscribedEmails?: string[];
}

const ADMIN_TOKEN_KEY = 'emagreslim_admin_token';
const PENDING_DRAFT_KEY = 'emagreslim_pending_draft';
const PENDING_EVALUATION_KEY = 'emagreslim_pending_evaluation';
const ACTIVE_ORDER_ID_KEY = 'emagreslim_active_order_id';
const ACTIVE_RESUME_TOKEN_KEY = 'emagreslim_active_resume_token';
const ACTIVE_PAID_STEP_KEY = 'emagreslim_active_paid_step';
const ACTIVE_PAID_FORM_KEY = 'emagreslim_active_paid_form';
const PURCHASE_FIRED_PREFIX = 'emagreslim_purchase_fired_';
const REFERRAL_CODE_KEY = 'emagreslim_ref_code';
const REFERRAL_EXP_KEY = 'emagreslim_ref_exp';
const REFERRAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function persistActivePaidSession(
  orderIdVal: string,
  tokenVal?: string,
  stepVal?: number,
  formVal?: AssessmentInput | null
) {
  if (typeof window === 'undefined' || !orderIdVal) return;
  try {
    localStorage.setItem(ACTIVE_ORDER_ID_KEY, orderIdVal);
    if (tokenVal) localStorage.setItem(ACTIVE_RESUME_TOKEN_KEY, tokenVal);
    if (typeof stepVal === 'number' && stepVal >= 1) {
      localStorage.setItem(ACTIVE_PAID_STEP_KEY, String(stepVal));
    }
    if (formVal) {
      localStorage.setItem(ACTIVE_PAID_FORM_KEY, JSON.stringify(formVal));
    }
  } catch {
    // Ignora caso storage privado esteja bloqueado
  }
}

function clearActivePaidSession() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(ACTIVE_ORDER_ID_KEY);
    localStorage.removeItem(ACTIVE_RESUME_TOKEN_KEY);
    localStorage.removeItem(ACTIVE_PAID_STEP_KEY);
    localStorage.removeItem(ACTIVE_PAID_FORM_KEY);
    localStorage.removeItem(PENDING_DRAFT_KEY);
  } catch {
    // Ignora
  }
}

function extractBlogSlug(pathname: string): string | null {
  if (!pathname.startsWith('/blog/')) return null;
  const raw = pathname.slice('/blog/'.length).replace(/\/+$/, '');
  return raw ? decodeURIComponent(raw) : null;
}

function readValidReferralCode(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const code = localStorage.getItem(REFERRAL_CODE_KEY);
    const exp = Number(localStorage.getItem(REFERRAL_EXP_KEY) || '0');
    if (!code) return undefined;
    if (exp > 0 && Date.now() > exp) {
      localStorage.removeItem(REFERRAL_CODE_KEY);
      localStorage.removeItem(REFERRAL_EXP_KEY);
      return undefined;
    }
    return code.trim().toUpperCase();
  } catch {
    return undefined;
  }
}

function markPurchaseFiredOnce(key: string): boolean {
  if (typeof window === 'undefined') return true;
  const storageKey = `${PURCHASE_FIRED_PREFIX}${key}`;
  try {
    if (localStorage.getItem(storageKey)) return false;
    localStorage.setItem(storageKey, String(Date.now()));
    return true;
  } catch {
    return true;
  }
}

const BLANK_ASSESSMENT_INPUT: AssessmentInput = {
  ...PRESET_SCENARIOS.preset_a_eligible.data,
  memberName: '',
  email: '',
  whatsapp: '',
  emailConfirmed: false,
  goalDescription: '',
  deadlineEvent: '',
  recentWeightChange: 'estavel',
  healthConditions: ['nenhuma'],
  pregnantOrBreastfeeding: false,
  bariatricHistory: false,
  fluidRestriction: false,
  emergencySymptoms: false,
  medications: '',
  unknownMedicationDose: false,
  allergies: '',
  allergySeverityUnknown: false,
  intolerances: '',
  dietaryPreference: 'onivoro',
  shiftWorker: false,
  hasFridge: true,
  hasMicrowave: true,
  budgetPriority: false,
  preferredMealCount: 4,
  hungerPeakTime: 'tarde_noite',
  hungerCauseContext: '',
  lossOfControlFrequency: 'nunca_raramente',
  purgingOrCompensation: false,
  weekendChanges: '',
  keepFoods: '',
  avoidFoods: '',
  previousAttempts: '',
  whatWouldMakeHard: '',
  firstWeekChange: ''
};

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.location.pathname.startsWith('/admin') : false
  );
  const [isClientRoute, setIsClientRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.location.pathname.startsWith('/cliente') : false
  );
  const [isBlogRoute, setIsBlogRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.location.pathname.startsWith('/blog') : false
  );
  const [blogSlug, setBlogSlug] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractBlogSlug(window.location.pathname) : null
  );
  const [adminToken, setAdminToken] = useState<string | null>(() =>
    typeof window !== 'undefined' ? sessionStorage.getItem(ADMIN_TOKEN_KEY) : null
  );

  const [activeTab, setActiveTab] = useState<AppTab>(() =>
    typeof window !== 'undefined' &&
    window.location.pathname.startsWith('/admin') &&
    Boolean(sessionStorage.getItem(ADMIN_TOKEN_KEY))
      ? 'dashboard'
      : 'lead_journey'
  );
  const [journeyStep, setJourneyStep] = useState<JourneyStep>('home_landing');
  const [freeMappingStep, setFreeMappingStep] = useState(1);
  const [paidBlock, setPaidBlock] = useState(1);
  const [showPaidReviewSummary, setShowPaidReviewSummary] = useState(false);

  const [formData, setFormData] = useState<AssessmentInput>(BLANK_ASSESSMENT_INPUT);
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [resumeToken, setResumeToken] = useState('');
  const [pendingPaymentOrderId, setPendingPaymentOrderId] = useState('');
  const [isCheckingPendingPayment, setIsCheckingPendingPayment] = useState(false);
  const [includeChaFit21D, setIncludeChaFit21D] = useState(false);
  const [paidTotalBrl, setPaidTotalBrl] = useState(67.9);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Registro exclusivo do usuário atual na jornada pública
  const [ownEvaluation, setOwnEvaluation] = useState<AssessmentRecord | null>(null);

  // Estado administrativo completo (carregado apenas com login em /admin)
  const [assessments, setAssessments] = useState<AssessmentRecord[]>([]);
  const [emailOutbox, setEmailOutbox] = useState<EmailOutboxItem[]>([]);
  const [gtmEvents, setGtmEvents] = useState<GtmAuditEvent[]>([]);
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [blogPosts, setBlogPosts] = useState<BlogPost[]>([]);
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [affiliates, setAffiliates] = useState<Record<string, AffiliateProfile>>({});
  const [commissions, setCommissions] = useState<AffiliateCommission[]>([]);
  const [payoutRequests, setPayoutRequests] = useState<AffiliatePayoutRequest[]>([]);
  const [refundRequests, setRefundRequests] = useState<RefundRequestRecord[]>([]);
  const [marketingCampaigns, setMarketingCampaigns] = useState<MarketingCampaignRecord[]>([]);
  const [unsubscribedEmails, setUnsubscribedEmails] = useState<string[]>([]);
  const [selectedReviewId, setSelectedReviewId] = useState<string>('ASM-2026-0142');
  const [clinicalInitialTab, setClinicalInitialTab] = useState<'decision' | 'answers' | 'edit'>('decision');
  const [clinicalInitialTabKey, setClinicalInitialTabKey] = useState(0);
  const [isLoadingState, setIsLoadingState] = useState(false);
  const [freeQuizSessionKey, setFreeQuizSessionKey] = useState(1);
  const [crmInitialFilter, setCrmInitialFilter] = useState<
    'all' | 'pending_paid_questionnaire' | LeadStage
  >('all');

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4600);
  }, []);

  const applyAdminState = useCallback((data: AdminServerState) => {
    setAssessments(data.assessments || []);
    setEmailOutbox(data.emailOutbox || []);
    setGtmEvents(data.gtmEvents || []);
    setLeads(data.leads || []);
    if (Array.isArray(data.blogPosts)) setBlogPosts(data.blogPosts);
    if (Array.isArray(data.coupons)) setCoupons(data.coupons);
    if (data.affiliates) setAffiliates(data.affiliates);
    if (Array.isArray(data.commissions)) setCommissions(data.commissions);
    if (Array.isArray(data.payoutRequests)) setPayoutRequests(data.payoutRequests);
    if (Array.isArray(data.refundRequests)) setRefundRequests(data.refundRequests);
    if (Array.isArray(data.marketingCampaigns)) setMarketingCampaigns(data.marketingCampaigns);
    if (Array.isArray(data.unsubscribedEmails)) setUnsubscribedEmails(data.unsubscribedEmails);
  }, []);

  const activeNewsletterSubscribersCount = useMemo(() => {
    const unsubSet = new Set(unsubscribedEmails.map(e => e.trim().toLowerCase()).filter(Boolean));
    const unique = new Set<string>();
    for (const lead of leads) {
      const email = String(lead.email || '').trim().toLowerCase();
      if (email && email.includes('@') && !unsubSet.has(email)) {
        unique.add(email);
      }
    }
    return unique.size;
  }, [leads, unsubscribedEmails]);

  const fetchAdminState = useCallback(
    async (tokenToUse?: string) => {
      const token = tokenToUse || adminToken;
      if (!token) return;
      setIsLoadingState(true);
      try {
        const res = await fetch('/api/admin/state', {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.status === 401) {
          sessionStorage.removeItem(ADMIN_TOKEN_KEY);
          setAdminToken(null);
          return;
        }
        if (!res.ok) throw new Error('Falha ao carregar estado administrativo');
        const data = (await res.json()) as AdminServerState;
        applyAdminState(data);
      } catch {
        showToast('Não foi possível sincronizar o painel administrativo.', 'error');
      } finally {
        setIsLoadingState(false);
      }
    },
    [adminToken, applyAdminState, showToast]
  );

  useEffect(() => {
    if (adminToken) {
      fetchAdminState(adminToken);
    }
  }, [adminToken, fetchAdminState]);

  // Captura código de indicação (?ref=CODIGO) com validade de 30 dias
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get('ref');
    if (refParam && /^[A-Za-z0-9_-]{4,32}$/.test(refParam.trim())) {
      try {
        localStorage.setItem(REFERRAL_CODE_KEY, refParam.trim().toUpperCase());
        localStorage.setItem(REFERRAL_EXP_KEY, String(Date.now() + REFERRAL_TTL_MS));
      } catch {
        // Ignora se localStorage estiver bloqueado
      }
      params.delete('ref');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }

    if (params.get('preview') === 'oferta') {
      setFormData({
        ...PRESET_SCENARIOS.preset_a_eligible.data,
        memberName: 'Mariana Silva',
        email: 'mariana.exemplo@emagreslim.com.br',
        whatsapp: '(11) 99999-0000',
        sex: 'feminino',
        age: 34,
        weightKg: 78,
        heightCm: 165,
        targetWeightKg: 66,
        waterIntakeLiters: 1.5,
        exerciseMinutesPerWeek: 90,
        freePrimaryBarrier: 'fome_noturna_tarde'
      });
      setIsAdminRoute(false);
      setIsClientRoute(false);
      setIsBlogRoute(false);
      setActiveTab('lead_journey');
      setJourneyStep('free_result');
    }
  }, []);

  const handleResumePaidOrder = useCallback(
    (order: PendingPaidOrderPayload, toastMsg?: string) => {
      let localStep = 1;
      let localForm: Partial<AssessmentInput> | null = null;
      try {
        if (localStorage.getItem(ACTIVE_ORDER_ID_KEY) === order.orderId) {
          const savedStep = Number(localStorage.getItem(ACTIVE_PAID_STEP_KEY) || '1');
          if (Number.isFinite(savedStep) && savedStep > 1) localStep = savedStep;
          const rawLocalForm = localStorage.getItem(ACTIVE_PAID_FORM_KEY);
          if (rawLocalForm) localForm = JSON.parse(rawLocalForm) as Partial<AssessmentInput>;
        }
      } catch {
        // Ignora
      }

      const mergedForm: AssessmentInput = {
        ...BLANK_ASSESSMENT_INPUT,
        ...(localForm || {}),
        ...(order.formData || {}),
        memberName:
          order.formData?.memberName || localForm?.memberName || order.memberName || '',
        email: order.formData?.email || localForm?.email || order.email || '',
        whatsapp: order.formData?.whatsapp || localForm?.whatsapp || '',
        emailConfirmed: true
      };

      const targetStep = Math.max(1, order.currentPaidStep || 1, localStep);
      const tokenToKeep = order.resumeToken || '';

      setFormData(mergedForm);
      setOrderId(order.orderId);
      setResumeToken(tokenToKeep);
      setPendingPaymentOrderId('');
      setIncludeChaFit21D(Boolean(order.includeChaFit21D));
      setPaidTotalBrl(
        typeof order.totalAmountBrl === 'number'
          ? order.totalAmountBrl
          : order.includeChaFit21D
            ? 95.8
            : 67.9
      );
      setIsEmailVerified(true);
      setOwnEvaluation(null);
      setPaidBlock(targetStep);
      setActiveTab('lead_journey');
      setIsAdminRoute(false);
      setIsClientRoute(false);
      setIsBlogRoute(false);
      setJourneyStep('paid_6_blocks');

      persistActivePaidSession(order.orderId, tokenToKeep, targetStep, mergedForm);

      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.history.pushState({}, '', '/');
      }

      showToast(
        toastMsg ||
          (targetStep > 1
            ? `Pedido ${order.orderId} encontrado! Retomando exatamente da etapa ${targetStep}.`
            : `Pagamento confirmado (${order.orderId})! Continue agora o seu questionário pago.`)
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [showToast]
  );

  const handleSavePaidProgress = useCallback(
    (
      stepNumber: number,
      totalSteps: number,
      stepLabel: string,
      latestForm: AssessmentInput
    ) => {
      if (!orderId) return;
      persistActivePaidSession(orderId, resumeToken, stepNumber, latestForm);
      void fetch(`/api/orders/${encodeURIComponent(orderId)}/progress`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeToken: resumeToken || undefined,
          email: latestForm.email || undefined,
          stepNumber,
          totalSteps,
          stepLabel,
          formData: latestForm
        })
      }).catch(() => {
        // Silencioso: progresso já salvo localmente
      });
    },
    [orderId, resumeToken]
  );

  const verifyOrderAndRoute = useCallback(
    async (
      targetOrderId: string,
      options?: {
        paymentId?: string;
        urlResumeToken?: string;
        mpStatus?: string | null;
        silentIfPending?: boolean;
      }
    ): Promise<'approved' | 'submitted' | 'pending' | 'error'> => {
      const paymentId = options?.paymentId || '';
      const urlResumeToken = options?.urlResumeToken || '';
      const mpStatus = options?.mpStatus || null;
      const silentIfPending = Boolean(options?.silentIfPending);

      try {
        const res = await fetch(
          `/api/checkout/verify?orderId=${encodeURIComponent(targetOrderId)}&paymentId=${encodeURIComponent(
            paymentId
          )}`
        );
        const data = await res.json();

        if (res.ok && data.approved && data.alreadySubmitted && data.record) {
          clearActivePaidSession();
          setPendingPaymentOrderId('');
          setOwnEvaluation(data.record);
          setFormData(data.record.input);
          setOrderId(data.record.orderId);
          setIncludeChaFit21D(Boolean(data.record.includeChaFit21D));
          setJourneyStep('paid_deliverables');
          if (!silentIfPending) {
            showToast('Sua avaliação paga já foi concluída e seu plano alimentar está pronto!');
          }
          return 'submitted';
        }

        if (res.ok && data.approved) {
          const restoredForm = (data.formData || null) as AssessmentInput | null;
          const withChaFit = Boolean(data.includeChaFit21D);
          const totalVal =
            typeof data.totalAmountBrl === 'number'
              ? data.totalAmountBrl
              : withChaFit
                ? 95.8
                : 67.9;
          const isReassessmentOrder = restoredForm?.journeyType === 'reassessment';

          if (markPurchaseFiredOnce(data.orderId)) {
            pushDataLayerEvent('purchase', {
              event_id: `purchase_${data.orderId}`,
              transaction_id: data.orderId,
              value: totalVal,
              currency: 'BRL',
              include_chafit_21d: withChaFit
            });
          }
          localStorage.removeItem(PENDING_DRAFT_KEY);

          const targetStep =
            typeof data.currentPaidStep === 'number' && data.currentPaidStep >= 1
              ? data.currentPaidStep
              : 1;

          handleResumePaidOrder(
            {
              orderId: data.orderId,
              email: data.email || restoredForm?.email || '',
              memberName: data.memberName || restoredForm?.memberName || '',
              includeChaFit21D: withChaFit,
              totalAmountBrl: totalVal,
              resumeToken: data.resumeToken || urlResumeToken || '',
              currentPaidStep: targetStep,
              paidStepLabel: data.paidStepLabel,
              formData: restoredForm
            },
            isReassessmentOrder
              ? `Pagamento confirmado! Pedido ${data.orderId}. Responda agora o questionário de reavaliação.`
              : targetStep > 1
                ? `Pagamento confirmado (${data.orderId})! Retomando da etapa ${targetStep}.`
                : withChaFit
                  ? `Pagamento confirmado! Pedido ${data.orderId} (Plano + CháFit 21D). Vamos finalizar seu questionário.`
                  : `Pagamento confirmado! Pedido ${data.orderId}. Vamos finalizar seu questionário pago.`
          );
          return 'approved';
        }

        if (!silentIfPending) {
          setOrderId(targetOrderId);
          setPendingPaymentOrderId(targetOrderId);
          persistActivePaidSession(targetOrderId, urlResumeToken);
          setJourneyStep('payment_pending_sync');
          if (mpStatus === 'pending') {
            showToast(
              'Pagamento em confirmação no Mercado Pago (PIX/Boleto). Assim que compensar, liberaremos automaticamente seu questionário pago.',
              'error'
            );
          }
        }
        return 'pending';
      } catch {
        if (!silentIfPending) {
          showToast('Erro ao validar retorno do pagamento.', 'error');
        }
        return 'error';
      }
    },
    [handleResumePaidOrder, showToast]
  );

  // Verifica retorno do Mercado Pago ou link direto de retomada (?order_id=...&resume_token=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const mpUpsellStatus = params.get('mp_upsell_status');
    const mpStatus = params.get('mp_status') || params.get('status');
    const returnedOrderId = params.get('order_id') || params.get('external_reference');
    const urlResumeToken = params.get('resume_token') || '';
    const returnedAssessmentId = params.get('assessment_id') || '';
    const paymentId = params.get('payment_id') || params.get('collection_id') || '';

    if (returnedOrderId) {
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);

      // Retorno do Upsell Pós-Compra (CháFit 21D)
      if (mpUpsellStatus) {
        try {
          const rawEval = localStorage.getItem(PENDING_EVALUATION_KEY);
          if (rawEval) {
            const parsedEval = JSON.parse(rawEval) as AssessmentRecord;
            setOwnEvaluation(parsedEval);
            setFormData(parsedEval.input);
            setOrderId(parsedEval.orderId);
            setJourneyStep('paid_deliverables');
          }
        } catch {
          // Ignora caso localStorage esteja vazio
        }

        if (mpUpsellStatus === 'failure' || mpUpsellStatus === 'rejected') {
          showToast(
            'Pagamento do CháFit 21D não concluído. Seu plano alimentar continua normalmente liberado.',
            'error'
          );
          return;
        }

        setIsLoadingState(true);
        fetch(
          `/api/checkout/upsell-verify?orderId=${encodeURIComponent(
            returnedOrderId
          )}&assessmentId=${encodeURIComponent(returnedAssessmentId)}&paymentId=${encodeURIComponent(
            paymentId
          )}`
        )
          .then(async res => {
            const data = await res.json();
            if (res.ok && data.approved) {
              setIncludeChaFit21D(true);
              setPaidTotalBrl(95.8);
              if (data.record) {
                setOwnEvaluation(data.record);
                setFormData(data.record.input);
                setOrderId(data.record.orderId);
              } else {
                setOwnEvaluation(prev =>
                  prev ? { ...prev, includeChaFit21D: true, totalAmountBrl: 95.8 } : prev
                );
              }
              setJourneyStep('paid_deliverables');
              if (markPurchaseFiredOnce(`${returnedOrderId}:chafit`)) {
                pushDataLayerEvent('upsell_chafit_purchased', {
                  event_id: `upsell_chafit_${returnedOrderId}`,
                  transaction_id: `${returnedOrderId}:CHAFIT`,
                  value: 27.9,
                  currency: 'BRL'
                });
              }
              localStorage.removeItem(PENDING_EVALUATION_KEY);
              showToast('CháFit 21D liberado! Seu download em PDF já está disponível abaixo.');
            } else if (mpUpsellStatus === 'pending') {
              showToast(
                'Pagamento do CháFit 21D pendente no Mercado Pago. Assim que compensar, o PDF será liberado.',
                'error'
              );
            } else {
              showToast('Aguardando confirmação do pagamento do CháFit 21D.', 'error');
            }
          })
          .catch(() => {
            showToast('Erro ao validar retorno do pagamento complementar.', 'error');
          })
          .finally(() => {
            setIsLoadingState(false);
          });
        return;
      }

      if (mpStatus === 'failure' || mpStatus === 'rejected') {
        showToast('Pagamento não concluído no Mercado Pago. Você pode tentar novamente.', 'error');
        return;
      }

      try {
        const raw = localStorage.getItem(PENDING_DRAFT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as AssessmentInput;
          setFormData(parsed);
        }
      } catch {
        // Ignora caso localStorage esteja vazio
      }

      persistActivePaidSession(returnedOrderId, urlResumeToken);
      setIsLoadingState(true);
      void verifyOrderAndRoute(returnedOrderId, {
        paymentId,
        urlResumeToken,
        mpStatus,
        silentIfPending: false
      }).finally(() => {
        setIsLoadingState(false);
      });
      return;
    }

    // Retomada automática silenciosa ao reabrir o site (se havia pedido pago não finalizado neste navegador)
    const pathname = window.location.pathname;
    if (
      params.get('preview') === 'oferta' ||
      pathname.startsWith('/admin') ||
      pathname.startsWith('/cliente') ||
      pathname.startsWith('/blog')
    ) {
      return;
    }

    try {
      const savedOrderId = localStorage.getItem(ACTIVE_ORDER_ID_KEY) || '';
      const savedToken = localStorage.getItem(ACTIVE_RESUME_TOKEN_KEY) || '';
      if (savedOrderId) {
        void verifyOrderAndRoute(savedOrderId, {
          urlResumeToken: savedToken,
          silentIfPending: true
        });
      }
    } catch {
      // Ignora
    }
  }, [showToast, verifyOrderAndRoute]);

  // Polling automático a cada 4 segundos enquanto aguarda compensação do PIX/cartão
  useEffect(() => {
    if (journeyStep !== 'payment_pending_sync' || !pendingPaymentOrderId) return;
    const timer = setInterval(() => {
      void verifyOrderAndRoute(pendingPaymentOrderId, { silentIfPending: true });
    }, 4000);
    return () => clearInterval(timer);
  }, [journeyStep, pendingPaymentOrderId, verifyOrderAndRoute]);

  const handleManualVerifyPendingOrder = useCallback(async () => {
    const targetId = pendingPaymentOrderId || orderId;
    if (!targetId) return;
    setIsCheckingPendingPayment(true);
    try {
      const status = await verifyOrderAndRoute(targetId, { silentIfPending: false });
      if (status === 'pending') {
        showToast(
          'Ainda aguardando a confirmação do banco/Mercado Pago. Assim que compensar, liberará automaticamente.',
          'error'
        );
      }
    } finally {
      setIsCheckingPendingPayment(false);
    }
  }, [pendingPaymentOrderId, orderId, verifyOrderAndRoute, showToast]);

  // Suporta botão Voltar/Avançar do navegador entre /, /blog, /cliente e /admin
  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname;
      setIsAdminRoute(p.startsWith('/admin'));
      setIsClientRoute(p.startsWith('/cliente'));
      setIsBlogRoute(p.startsWith('/blog'));
      setBlogSlug(extractBlogSlug(p));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!adminToken) return;
    const timer = setInterval(() => {
      setNowTick(Date.now());
    }, 2500);
    return () => clearInterval(timer);
  }, [adminToken]);

  const navigateTo = (path: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setIsAdminRoute(path.startsWith('/admin'));
    setIsClientRoute(path.startsWith('/cliente'));
    setIsBlogRoute(path.startsWith('/blog'));
    setBlogSlug(extractBlogSlug(path));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const currentEvaluation = useMemo(() => {
    if (ownEvaluation) return ownEvaluation;
    return assessments.find(a => a.id === selectedReviewId) || null;
  }, [ownEvaluation, assessments, selectedReviewId]);

  const pendingReviewsCount = useMemo(
    () =>
      assessments.filter(
        a => a.status === 'awaiting_review' || a.status === 'awaiting_member_clarification'
      ).length,
    [assessments]
  );

  const pendingPayoutsAndRefundsCount = useMemo(
    () =>
      payoutRequests.filter(p => p.status === 'requested').length +
      refundRequests.filter(r => r.status === 'requested').length,
    [payoutRequests, refundRequests]
  );

  const pendingPaidLeads = useMemo(
    () =>
      leads.filter(
        l => l.paidQuestionnaireStatus === 'pending_questionnaire' && !l.isManualGrant
      ),
    [leads]
  );

  const handleTrackGtm = async (eventName: string, meta: Record<string, unknown> = {}) => {
    pushDataLayerEvent(eventName, meta);
    try {
      const res = await fetch('/api/gtm-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName, meta })
      });
      if (res.ok && adminToken) {
        const data = await res.json();
        if (data.event) {
          setGtmEvents(prev => [data.event, ...prev]);
        }
      }
    } catch {
      // Silencioso para telemetria não bloquear interação
    }
  };

  const handleLoadPreset = (presetKey: string) => {
    const preset = PRESET_SCENARIOS[presetKey];
    if (!preset) return;
    setFormData({ ...preset.data });
    setIsEmailVerified(true);
    setShowPaidReviewSummary(false);
    setPaidBlock(1);
    showToast(`Perfil carregado: ${preset.label}`);
  };

  const handleCompleteFreeMapping = async () => {
    const sanity = evaluateDataSanityLock({
      memberName: formData.memberName,
      whatsapp: formData.whatsapp,
      age: formData.age,
      heightCm: formData.heightCm,
      weightKg: formData.weightKg,
      targetWeightKg: formData.targetWeightKg,
      waterIntakeLiters: formData.waterIntakeLiters,
      exerciseMinutesPerWeek: formData.exerciseMinutesPerWeek
    });
    if (sanity.blocked) {
      showToast(sanity.message, 'error');
      return;
    }
    if (!formData.email || !formData.email.includes('@')) {
      showToast('Informe um endereço de e-mail válido para continuar.', 'error');
      return;
    }
    if (!formData.whatsapp || formData.whatsapp.replace(/\D/g, '').length < 8) {
      showToast('Informe um número de WhatsApp válido com DDD.', 'error');
      return;
    }
    setIsSubmitting(true);
    const leadEventId = createMetaEventId('lead');
    const metaTracking = getMetaBrowserContext();
    try {
      const res = await fetch('/api/free-mapping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          journeyType: formData.journeyType,
          memberName: formData.memberName,
          email: formData.email,
          whatsapp: formData.whatsapp,
          sex: formData.sex,
          age: formData.age,
          weightKg: formData.weightKg,
          heightCm: formData.heightCm,
          targetWeightKg: formData.targetWeightKg,
          freePrimaryBarrier: formData.freePrimaryBarrier,
          waterIntakeLiters: formData.waterIntakeLiters,
          exerciseMinutesPerWeek: formData.exerciseMinutesPerWeek,
          metaEventId: leadEventId,
          metaTracking
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro ao salvar mapeamento gratuito.', 'error');
        return;
      }
      pushDataLayerEvent('free_mapping_completed', {
        event_id: leadEventId
      });
      setJourneyStep('free_result');
      showToast('Análise gratuita gerada! Você já pode baixar seu PDF.');
      if (adminToken) fetchAdminState(adminToken);
    } catch {
      showToast('Falha na comunicação com o servidor.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmReturningProfile = async (confirmedProfile: AssessmentInput) => {
    setFormData(confirmedProfile);
    // Se é apenas lead gratuito abrindo a avaliação anterior para baixar PDF e ver a oferta,
    // vai direto para a página de resultado/vendas sem sobrescrever a data original da avaliação.
    if (confirmedProfile.journeyType !== 'reassessment') {
      setJourneyStep('free_result');
      showToast('Sua avaliação gratuita anterior foi carregada! Baixe o PDF e confira seu plano completo.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setIsSubmitting(true);
    try {
      await fetch('/api/free-mapping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          journeyType: 'reassessment',
          memberName: confirmedProfile.memberName,
          email: confirmedProfile.email,
          whatsapp: confirmedProfile.whatsapp,
          sex: confirmedProfile.sex,
          age: confirmedProfile.age,
          weightKg: confirmedProfile.weightKg,
          heightCm: confirmedProfile.heightCm,
          targetWeightKg: confirmedProfile.targetWeightKg,
          freePrimaryBarrier: confirmedProfile.freePrimaryBarrier,
          waterIntakeLiters: confirmedProfile.waterIntakeLiters,
          exerciseMinutesPerWeek: confirmedProfile.exerciseMinutesPerWeek,
          returningConfirmation: true
        })
      });
      setJourneyStep('free_result');
      showToast('Perfil confirmado! Seu resultado e PDF grátis já estão prontos.');
      if (adminToken) fetchAdminState(adminToken);
    } catch {
      setJourneyStep('free_result');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApproveCheckout = async (withChaFit21D: boolean, couponCode?: string) => {
    setIsSubmitting(true);
    const expectedTotal = withChaFit21D ? 95.8 : 67.9;
    const checkoutEventId = createMetaEventId('ic');
    const metaTracking = getMetaBrowserContext();
    const affiliateCode = readValidReferralCode();
    pushDataLayerEvent('begin_checkout', {
      event_id: checkoutEventId,
      value: expectedTotal,
      currency: 'BRL',
      include_chafit_21d: withChaFit21D
    });

    try {
      localStorage.setItem(PENDING_DRAFT_KEY, JSON.stringify(formData));
    } catch {
      // Ignora caso storage privado esteja bloqueado
    }

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: formData.email,
          memberName: formData.memberName,
          includeChaFit21D: withChaFit21D,
          couponCode: couponCode?.trim() || undefined,
          affiliateCode,
          formData,
          metaEventId: checkoutEventId,
          metaTracking
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro ao iniciar pagamento.', 'error');
        return;
      }

      if (data.mode === 'mercadopago' && data.checkoutUrl) {
        if (data.orderId) {
          persistActivePaidSession(data.orderId, undefined, 1, formData);
        }
        window.location.href = data.checkoutUrl;
        return;
      }

      const confirmedChaFit = Boolean(data.includeChaFit21D);
      const confirmedTotal =
        typeof data.totalAmountBrl === 'number' ? data.totalAmountBrl : expectedTotal;
      const isReassessmentFlow = formData.journeyType === 'reassessment';
      const nextForm: AssessmentInput = { ...formData, emailConfirmed: true };
      setOrderId(data.orderId);
      setResumeToken(data.resumeToken || '');
      setIncludeChaFit21D(confirmedChaFit);
      setPaidTotalBrl(confirmedTotal);
      setIsEmailVerified(true);
      setFormData(nextForm);
      setPaidBlock(1);
      setJourneyStep('paid_6_blocks');
      persistActivePaidSession(data.orderId, data.resumeToken || '', 1, nextForm);
      if (markPurchaseFiredOnce(data.orderId)) {
        pushDataLayerEvent('purchase', {
          event_id: `purchase_${data.orderId}`,
          transaction_id: data.orderId,
          value: confirmedTotal,
          currency: 'BRL',
          include_chafit_21d: confirmedChaFit
        });
      }
      showToast(
        isReassessmentFlow
          ? `Pagamento da reavaliação confirmado (${data.orderId}). Responda o questionário de evolução.`
          : confirmedChaFit
            ? `Pedido ${data.orderId} aprovado (Plano + CháFit 21D). Vamos finalizar seu questionário pago.`
            : `Pedido ${data.orderId} aprovado! Confirme seus dados e finalize seu questionário pago.`
      );
      if (adminToken) fetchAdminState(adminToken);
    } catch {
      showToast('Erro de conexão durante o checkout.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePurchaseChaFitUpsell = async (targetOrderId: string, assessmentId?: string) => {
    setIsSubmitting(true);
    const upsellCheckoutEventId = createMetaEventId('ic_upsell');
    const metaTracking = getMetaBrowserContext();
    pushDataLayerEvent('begin_upsell_chafit', {
      event_id: upsellCheckoutEventId,
      value: 27.9,
      currency: 'BRL'
    });

    if (currentEvaluation) {
      try {
        localStorage.setItem(PENDING_EVALUATION_KEY, JSON.stringify(currentEvaluation));
      } catch {
        // Ignora caso storage privado esteja bloqueado
      }
    }

    try {
      const res = await fetch('/api/checkout/upsell-chafit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: targetOrderId,
          assessmentId,
          metaEventId: upsellCheckoutEventId,
          metaTracking
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro ao iniciar pagamento do CháFit 21D.', 'error');
        return;
      }

      if (data.mode === 'mercadopago' && data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }

      setIncludeChaFit21D(true);
      setPaidTotalBrl(95.8);
      if (data.record) {
        setOwnEvaluation(data.record);
      } else {
        setOwnEvaluation(prev =>
          prev ? { ...prev, includeChaFit21D: true, totalAmountBrl: 95.8 } : prev
        );
      }
      if (markPurchaseFiredOnce(`${targetOrderId}:chafit`)) {
        pushDataLayerEvent('upsell_chafit_purchased', {
          event_id: `upsell_chafit_${targetOrderId}`,
          transaction_id: `${targetOrderId}:CHAFIT`,
          value: 27.9,
          currency: 'BRL'
        });
      }
      showToast('CháFit 21D adicionado com sucesso! Você já pode baixar o PDF.');
      if (adminToken) fetchAdminState(adminToken);
    } catch {
      showToast('Erro de conexão ao adicionar o CháFit 21D.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownloadChaFitEbook = async (targetOrderId: string, assessmentId?: string) => {
    try {
      const res = await fetch(
        `/api/ebooks/chafit-21d/access?orderId=${encodeURIComponent(
          targetOrderId
        )}&assessmentId=${encodeURIComponent(assessmentId || '')}`
      );
      const data = await res.json();
      if (!res.ok || !data.allowed || !data.downloadUrl) {
        showToast(data.error || 'O e-book CháFit 21D ainda não está liberado para este pedido.', 'error');
        return;
      }

      const link = document.createElement('a');
      link.href = data.downloadUrl;
      link.download = data.fileName || 'EmagreSLIM_ChaFit_21D.pdf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      showToast('Download do e-book CháFit 21D iniciado.');
    } catch {
      showToast('Erro ao validar o download do e-book CháFit 21D.', 'error');
    }
  };

  const handleVerifyEmail = async () => {
    try {
      const res = await fetch('/api/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, email: formData.email })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'E-mail inválido.', 'error');
        return;
      }
      setIsEmailVerified(true);
      setFormData(prev => ({ ...prev, emailConfirmed: true }));
      showToast(`Titularidade do e-mail ${formData.email} confirmada.`);
    } catch {
      showToast('Erro ao confirmar e-mail.', 'error');
    }
  };

  const handleSubmitFullAssessment = async () => {
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/assessments/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          input: { ...formData, emailConfirmed: isEmailVerified }
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro na validação clínica da avaliação.', 'error');
        return;
      }
      clearActivePaidSession();
      setResumeToken('');
      setPendingPaymentOrderId('');
      setOwnEvaluation(data.record);
      setJourneyStep('paid_deliverables');
      pushDataLayerEvent('paid_assessment_submitted', {});

      if (data.record.engineResult.emergencyRedirect) {
        showToast('Sinal de urgência identificado: atendimento presencial imediato orientado.', 'error');
      } else if (data.record.engineResult.requiresReview) {
        setSelectedReviewId(data.record.id);
        showToast('Caso encaminhado para revisão do nutricionista EmagreSLIM (até 24h).');
      } else {
        showToast('Avaliação concluída! Seu Plano Alimentar e PDF já estão liberados.');
      }

      if (adminToken) fetchAdminState(adminToken);
    } catch {
      showToast('Falha ao enviar avaliação completa.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmPan = async (assessmentId: string, feedback: string) => {
    try {
      const res = await fetch(`/api/assessments/${assessmentId}/pan-confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feedback })
      });
      const data = await res.json();
      if (res.ok && data.record) {
        setOwnEvaluation(data.record);
        showToast('Confirmação do PAN registrada no prontuário.');
        if (adminToken) fetchAdminState(adminToken);
      }
    } catch {
      showToast('Erro ao confirmar leitura do PAN.', 'error');
    }
  };

  const handleLogCheckin = async (
    assessmentId: string,
    weightKg: number,
    hungerScore: number,
    adherenceNote: string
  ) => {
    try {
      const res = await fetch(`/api/assessments/${assessmentId}/checkins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weightKg, hungerScore, adherenceNote })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Dados de check-in inválidos.', 'error');
        return;
      }
      if (data.record) setOwnEvaluation(data.record);
      showToast('Check-in registrado no seu acompanhamento.');
      if (adminToken) fetchAdminState(adminToken);
    } catch {
      showToast('Erro ao salvar check-in.', 'error');
    }
  };

  const handleSendClarification = async (assessmentId: string, question: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/assessments/${assessmentId}/clarify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ question })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Não foi possível enviar dúvida.', 'error');
        return;
      }
      applyAdminState(data.state);
      if (ownEvaluation?.id === assessmentId && data.record) {
        setOwnEvaluation(data.record);
      }
      showToast('Pergunta de esclarecimento enviada por e-mail e registrada.');
    } catch {
      showToast('Erro ao enviar esclarecimento.', 'error');
    }
  };

  const handleApproveAndRelease = async (
    assessmentId: string,
    payload: {
      reviewedByCrn: string;
      targetKcal: number;
      proteinG: number;
      waterTargetMl: number;
      manualPlanText: string;
      nutritionistClinicalNote: string;
    }
  ) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/assessments/${assessmentId}/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro ao aprovar plano clínico.', 'error');
        return;
      }
      applyAdminState(data.state);
      if (ownEvaluation?.id === assessmentId && data.record) {
        setOwnEvaluation(data.record);
      }
      showToast('Plano aprovado com CRN e enviado por e-mail ao membro.');
    } catch {
      showToast('Erro de rede ao aprovar plano.', 'error');
    }
  };

  const handleUpdatePatientInput = async (
    assessmentId: string,
    payload: Record<string, unknown>
  ) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/assessments/${assessmentId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro ao salvar correção do cadastro.', 'error');
        return;
      }
      if (data.state) applyAdminState(data.state);
      if (ownEvaluation?.id === assessmentId && data.record) {
        setOwnEvaluation(data.record);
      }
      if (data.record?.status === 'completed') {
        showToast('Cadastro corrigido, nova dieta gerada e atualizada com sucesso!');
      } else {
        showToast('Cadastro atualizado. O caso permanece na fila clínica para revisão.');
      }
    } catch {
      showToast('Erro de rede ao atualizar dados do cadastro.', 'error');
    }
  };

  const handleCancelDiet = async (assessmentId: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(
        `/api/admin/assessments/${encodeURIComponent(assessmentId)}/cancel-diet`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({})
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro ao cancelar dieta atual.', 'error');
        return;
      }
      if (data.state) applyAdminState(data.state);
      if (ownEvaluation?.id === assessmentId && data.record) {
        setOwnEvaluation(data.record);
      }
      showToast(
        'Dieta anterior cancelada e bloqueada! Corrija os dados abaixo e clique em Gerar Nova Dieta.'
      );
    } catch {
      showToast('Erro de rede ao cancelar a dieta atual.', 'error');
    }
  };

  const handleDeleteAssessment = async (assessmentId: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/assessments/${encodeURIComponent(assessmentId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${adminToken}`
        }
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Erro ao excluir avaliação.', 'error');
        return;
      }
      if (data.state) {
        applyAdminState(data.state);
        const nextFirst = data.state.assessments?.[0]?.id || '';
        setSelectedReviewId(nextFirst);
      }
      if (ownEvaluation?.id === assessmentId) {
        setOwnEvaluation(null);
      }
      showToast(`Avaliação ${assessmentId} excluída com sucesso.`);
    } catch {
      showToast('Erro de rede ao excluir avaliação.', 'error');
    }
  };

  const handleCreateManualClient = async (
    payload: ManualClientGrantPayload & { formDataOverride?: AssessmentInput }
  ) => {
    if (!adminToken) return;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/admin/manual-client', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          memberName: payload.memberName,
          email: payload.email,
          whatsapp: payload.whatsapp,
          includeChaFit21D: payload.includeChaFit21D,
          isCourtesy: payload.isCourtesy,
          paidAmountBrl: payload.paidAmountBrl,
          enableAffiliate: payload.enableAffiliate,
          commissionPercent: payload.commissionPercent,
          manualGrantNote: payload.manualGrantNote,
          formData: payload.formDataOverride
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Não foi possível liberar o cliente manualmente.', 'error');
        return;
      }
      if (data.state) applyAdminState(data.state);

      if (payload.startQuestionnaireNow && data.draft) {
        if (data.draft.formData) {
          setFormData({ ...data.draft.formData, emailConfirmed: true });
        }
        setOrderId(data.orderId);
        setIncludeChaFit21D(Boolean(data.draft.includeChaFit21D));
        setPaidTotalBrl(typeof data.draft.totalAmountBrl === 'number' ? data.draft.totalAmountBrl : 0);
        setIsEmailVerified(true);
        setOwnEvaluation(null);
        setPaidBlock(1);
        setActiveTab('lead_journey');
        setJourneyStep('paid_6_blocks');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        showToast(
          `Acesso liberado (${data.orderId})! Preencha as perguntas para ${payload.memberName}.`
        );
      } else {
        showToast(
          `Cliente ${payload.memberName} liberado (${data.orderId})! Já pode acessar em /cliente.`
        );
      }
    } catch {
      showToast('Erro de conexão ao cadastrar cliente manual.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdminManualGrantFromOffer = async (options: {
    includeChaFit21D: boolean;
    isCourtesy: boolean;
    enableAffiliate: boolean;
  }) => {
    await handleCreateManualClient({
      memberName: formData.memberName || 'Cliente EmagreSLIM',
      email: formData.email,
      whatsapp: formData.whatsapp || '',
      includeChaFit21D: options.includeChaFit21D,
      isCourtesy: options.isCourtesy,
      enableAffiliate: options.enableAffiliate,
      startQuestionnaireNow: true,
      formDataOverride: formData
    });
  };

  const handleGrantLeadAccess = async (lead: LeadRecord, isCourtesy: boolean) => {
    await handleCreateManualClient({
      memberName: lead.memberName,
      email: lead.email,
      whatsapp: lead.whatsapp,
      includeChaFit21D: false,
      isCourtesy,
      enableAffiliate: true,
      startQuestionnaireNow: true
    });
  };

  const handleResumeManualOrderFromCrm = async (lead: LeadRecord) => {
    if (!lead.orderId) return;
    let urlToken = '';
    if (lead.resumePaidUrl) {
      try {
        urlToken = new URL(lead.resumePaidUrl).searchParams.get('resume_token') || '';
      } catch {
        urlToken = '';
      }
    }
    setActiveTab('lead_journey');
    await verifyOrderAndRoute(lead.orderId, {
      urlResumeToken: urlToken,
      silentIfPending: false
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelManualGrant = async (lead: LeadRecord) => {
    if (!adminToken || !lead.orderId) return;
    try {
      const res = await fetch('/api/admin/manual-grant/cancel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ orderId: lead.orderId })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Não foi possível cancelar esta liberação manual.', 'error');
        return;
      }
      if (data.state) applyAdminState(data.state);
      showToast(`Liberação manual (${lead.orderId}) cancelada! ${lead.memberName} voltou para Lead Grátis.`);
    } catch {
      showToast('Erro de conexão ao cancelar liberação manual.', 'error');
    }
  };

  const handleResetDemo = async () => {
    if (!adminToken) return;
    try {
      const res = await fetch('/api/reset-demo', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      if (res.ok) {
        const data = (await res.json()) as AdminServerState;
        applyAdminState(data);
        setJourneyStep('home_landing');
        setFreeMappingStep(1);
        setPaidBlock(1);
        setShowPaidReviewSummary(false);
        setOwnEvaluation(null);
        setSelectedReviewId('ASM-2026-0142');
        setIsEmailVerified(false);
        setActiveTab('lead_journey');
        showToast('Sessão reiniciada com os dados iniciais.');
      }
    } catch {
      showToast('Falha ao reiniciar sessão.', 'error');
    }
  };

  const isAdminAuthenticated = Boolean(adminToken);

  return (
    <div className="min-h-screen flex flex-col bg-[#F9F8F4] text-stone-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        leadsCount={leads.length}
        pendingPaidQuestionnairesCount={pendingPaidLeads.length}
        pendingReviewsCount={pendingReviewsCount}
        pendingPayoutsAndRefundsCount={pendingPayoutsAndRefundsCount}
        emailCount={emailOutbox.length}
        isClientRoute={isClientRoute}
        isBlogRoute={isBlogRoute}
        onOpenBlog={() => {
          setActiveTab('lead_journey');
          navigateTo('/blog');
        }}
        onOpenClientPortal={() => {
          setActiveTab('lead_journey');
          navigateTo('/cliente');
        }}
        isAdminAuthenticated={isAdminAuthenticated}
        onExitAdmin={() => {
          sessionStorage.removeItem(ADMIN_TOKEN_KEY);
          setAdminToken(null);
          setActiveTab('lead_journey');
          navigateTo('/');
        }}
        onLogoClick={() => {
          setActiveTab('lead_journey');
          setJourneyStep('home_landing');
          navigateTo('/');
        }}
        onStartFreeQuiz={() => {
          setActiveTab('lead_journey');
          setFreeMappingStep(1);
          setPaidBlock(1);
          setOwnEvaluation(null);
          setFormData({ ...BLANK_ASSESSMENT_INPUT });
          setFreeQuizSessionKey(k => k + 1);
          setJourneyStep('free_mapping');
          pushDataLayerEvent('free_mapping_started');
          navigateTo('/');
        }}
      />

      {toast && (
        <div
          role="status"
          className={`fixed right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border max-w-md text-xs font-medium ${
            !isAdminRoute && !isAdminAuthenticated ? 'bottom-20' : 'bottom-5'
          } ${
            toast.type === 'error'
              ? 'bg-rose-900 text-white border-rose-800'
              : 'bg-[#03422A] text-white border-emerald-800'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-200" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-200" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      <main className="flex-1">
        {isAdminRoute && !isAdminAuthenticated ? (
          <AdminLoginView
            onLoginSuccess={token => {
              sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
              setAdminToken(token);
              setActiveTab('dashboard');
              fetchAdminState(token);
            }}
            onBackHome={() => navigateTo('/')}
          />
        ) : isClientRoute && !isAdminRoute ? (
          <ClientPortalView
            onStartReassessment={({ email, memberName, whatsapp, lastAssessment, latestLead }) => {
              const baseInput: AssessmentInput = lastAssessment?.input
                ? { ...lastAssessment.input }
                : {
                    ...BLANK_ASSESSMENT_INPUT,
                    memberName,
                    email,
                    whatsapp: whatsapp || latestLead?.whatsapp || '',
                    sex: latestLead?.sex || 'feminino',
                    age: latestLead?.age || 34,
                    weightKg: latestLead?.weightKg || 78,
                    heightCm: latestLead?.heightCm || 165,
                    targetWeightKg: latestLead?.targetWeightKg || 68,
                    freePrimaryBarrier: latestLead?.primaryBarrier || ''
                  };

              const prevWeight =
                lastAssessment?.checkins?.[0]?.weightKg ??
                lastAssessment?.input?.weightKg ??
                latestLead?.weightKg;

              setFormData({
                ...baseInput,
                journeyType: 'reassessment',
                memberName: memberName || baseInput.memberName,
                email: email || baseInput.email,
                whatsapp: whatsapp || baseInput.whatsapp,
                emailConfirmed: true,
                reassessmentFeedback: {
                  previousWeightKg: prevWeight,
                  adherenceScore: 3,
                  satisfactionScore: 3,
                  difficultyScore: 3,
                  easiestMeal: '',
                  easiestMealReasons: [],
                  hardestMeal: '',
                  hardestMealReasons: [],
                  trainingChange: 'sem_mudanca',
                  routineNotes: ''
                }
              });
              setOwnEvaluation(null);
              setOrderId('');
              setIsEmailVerified(true);
              setIncludeChaFit21D(false);
              setPaidBlock(1);
              setJourneyStep('reassessment_offer');
              navigateTo('/');
            }}
            onResumePendingOrder={draft => {
              handleResumePaidOrder(
                {
                  orderId: draft.orderId,
                  email: draft.formData?.email || '',
                  memberName: draft.formData?.memberName || '',
                  includeChaFit21D: draft.includeChaFit21D,
                  totalAmountBrl: draft.totalAmountBrl,
                  resumeToken: draft.resumeToken,
                  currentPaidStep: draft.currentPaidStep || 1,
                  paidStepLabel: draft.paidStepLabel,
                  formData: draft.formData
                },
                draft.currentPaidStep && draft.currentPaidStep > 1
                  ? `Retomando pedido ${draft.orderId} na etapa ${draft.currentPaidStep}.`
                  : `Retomando avaliação do pedido ${draft.orderId}.`
              );
            }}
            onDownloadChaFitEbook={handleDownloadChaFitEbook}
            onPurchaseChaFitUpsell={handlePurchaseChaFitUpsell}
            onBackHome={() => {
              setJourneyStep('home_landing');
              navigateTo('/');
            }}
          />
        ) : isBlogRoute && !isAdminRoute ? (
          <BlogPublicView
            activeSlug={blogSlug}
            onSelectSlug={slug => navigateTo(slug ? `/blog/${encodeURIComponent(slug)}` : '/blog')}
            onStartFreeAssessment={() => {
              setActiveTab('lead_journey');
              setFreeMappingStep(1);
              setPaidBlock(1);
              setOwnEvaluation(null);
              setFormData({ ...BLANK_ASSESSMENT_INPUT });
              setFreeQuizSessionKey(k => k + 1);
              setJourneyStep('free_mapping');
              pushDataLayerEvent('free_mapping_started');
              navigateTo('/');
            }}
            onBackHome={() => {
              setJourneyStep('home_landing');
              navigateTo('/');
            }}
          />
        ) : isLoadingState ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-4">
            <div className="h-8 w-64 bg-stone-200 rounded animate-pulse" />
            <div className="h-48 w-full bg-white border border-stone-200 rounded-xl animate-pulse" />
          </div>
        ) : (
          <>
            {isAdminAuthenticated && pendingPaidLeads.length > 0 && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
                <div className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3.5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-xs sm:text-sm font-bold text-amber-950">
                        Alerta de Pagamento: {pendingPaidLeads.length}{' '}
                        {pendingPaidLeads.length === 1
                          ? 'cliente já pagou e ainda não finalizou o questionário completo!'
                          : 'clientes já pagaram e ainda não finalizaram o questionário completo!'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {pendingPaidLeads.slice(0, 3).map(lead => {
                          const paidMs = lead.paidAt ? Date.parse(lead.paidAt) : NaN;
                          const elapsedMin = Number.isFinite(paidMs)
                            ? Math.max(0, Math.floor((nowTick - paidMs) / 60_000))
                            : 30;
                          const remainingMin = Math.max(0, 30 - elapsedMin);
                          const digits = (lead.whatsapp || '').replace(/\D/g, '');
                          const fullWa =
                            digits.length >= 10
                              ? digits.startsWith('55')
                                ? digits
                                : `55${digits}`
                              : null;
                          const firstName = lead.memberName.trim().split(/\s+/)[0] || '';
                          const greeting = firstName ? `Olá ${firstName},` : 'Olá,';
                          const waText = `${greeting} seu pagamento foi confirmado mas ainda não recebemos suas respostas para enviar seu plano individualizado. Clique no link abaixo, preencha as perguntas e receba seu Plano alimentar:\n\n${lead.resumePaidUrl || `${window.location.origin}/cliente`}\n\nEmagreSLIM, você Slim.`;
                          return (
                            <span
                              key={lead.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[11px] text-amber-950 font-medium"
                            >
                              <strong className="font-semibold">{lead.memberName}</strong>
                              <span className="text-amber-700">
                                · Etapa {lead.lastPaidStep || 1}/{lead.paidTotalSteps || 18}
                              </span>
                              {remainingMin > 0 ? (
                                <span className="ml-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                                  Trava 30m: falta {remainingMin} min
                                </span>
                              ) : lead.paidReminderSentAt ? (
                                <span className="ml-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold">
                                  Lembrete enviado
                                </span>
                              ) : fullWa ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (adminToken && lead.orderId) {
                                      try {
                                        const res = await fetch(
                                          '/api/admin/leads/mark-whatsapp-sent',
                                          {
                                            method: 'POST',
                                            headers: {
                                              'Content-Type': 'application/json',
                                              Authorization: `Bearer ${adminToken}`
                                            },
                                            body: JSON.stringify({
                                              action: 'paid_reminder',
                                              orderId: lead.orderId
                                            })
                                          }
                                        );
                                        const data = (await res.json().catch(() => ({}))) as {
                                          error?: string;
                                        };
                                        if (!res.ok) {
                                          showToast(
                                            data.error || 'Trava de segurança ativada.',
                                            'error'
                                          );
                                          void fetchAdminState(adminToken);
                                          return;
                                        }
                                        void fetchAdminState(adminToken);
                                      } catch {
                                        showToast(
                                          'Erro ao validar trava no servidor.',
                                          'error'
                                        );
                                        return;
                                      }
                                    }
                                    const a = document.createElement('a');
                                    a.href = `https://wa.me/${fullWa}?text=${encodeURIComponent(waText)}`;
                                    a.target = '_blank';
                                    a.rel = 'noopener noreferrer';
                                    document.body.appendChild(a);
                                    a.click();
                                    document.body.removeChild(a);
                                  }}
                                  className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>WhatsApp (+30m)</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </button>
                              ) : null}
                            </span>
                          );
                        })}
                        {pendingPaidLeads.length > 3 && (
                          <span className="text-[11px] font-semibold text-amber-800 self-center">
                            +{pendingPaidLeads.length - 3} outro(s)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCrmInitialFilter('pending_paid_questionnaire');
                      setActiveTab('leads_crm');
                    }}
                    className="shrink-0 px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    Ver todos no CRM ({pendingPaidLeads.length})
                  </button>
                </div>
              </div>
            )}

            {(!isAdminAuthenticated || activeTab === 'lead_journey') && (
              <MemberJourneyView
                journeyStep={journeyStep}
                setJourneyStep={setJourneyStep}
                freeMappingStep={freeMappingStep}
                setFreeMappingStep={setFreeMappingStep}
                paidBlock={paidBlock}
                setPaidBlock={setPaidBlock}
                showPaidReviewSummary={showPaidReviewSummary}
                setShowPaidReviewSummary={setShowPaidReviewSummary}
                formData={formData}
                setFormData={setFormData}
                isEmailVerified={isEmailVerified}
                setIsEmailVerified={setIsEmailVerified}
                orderId={orderId}
                pendingPaymentOrderId={pendingPaymentOrderId}
                isCheckingPendingPayment={isCheckingPendingPayment}
                onManualVerifyPendingOrder={handleManualVerifyPendingOrder}
                onResumePaidOrder={order => handleResumePaidOrder(order)}
                onSavePaidProgress={handleSavePaidProgress}
                includeChaFit21D={includeChaFit21D}
                paidTotalBrl={paidTotalBrl}
                currentEvaluation={currentEvaluation}
                onLoadPreset={handleLoadPreset}
                onCompleteFreeMapping={handleCompleteFreeMapping}
                onConfirmReturningProfile={handleConfirmReturningProfile}
                onApproveCheckout={handleApproveCheckout}
                onAdminManualGrant={handleAdminManualGrantFromOffer}
                onPurchaseChaFitUpsell={handlePurchaseChaFitUpsell}
                onDownloadChaFitEbook={handleDownloadChaFitEbook}
                onVerifyEmail={handleVerifyEmail}
                onSubmitFullAssessment={handleSubmitFullAssessment}
                onConfirmPan={handleConfirmPan}
                onLogCheckin={handleLogCheckin}
                onJumpToClinicalQueue={id => {
                  setSelectedReviewId(id);
                  setActiveTab('nutritionist_panel');
                }}
                onTrackGtm={handleTrackGtm}
                onResetDemo={handleResetDemo}
                isSubmitting={isSubmitting}
                freeQuizSessionKey={freeQuizSessionKey}
                isAdminAuthenticated={isAdminAuthenticated}
                onBackToClientPortal={() => navigateTo('/cliente')}
                onNewFreeQuizSession={() => {
                  setPaidBlock(1);
                  setOwnEvaluation(null);
                  setOrderId('');
                  setResumeToken('');
                  setPendingPaymentOrderId('');
                  setIsEmailVerified(false);
                  setIncludeChaFit21D(false);
                  setPaidTotalBrl(67.9);
                  setFormData({ ...BLANK_ASSESSMENT_INPUT });
                  setFreeQuizSessionKey(k => k + 1);
                }}
              />
            )}

            {isAdminAuthenticated && activeTab === 'dashboard' && (
              <AdminDashboardView
                leads={leads}
                assessments={assessments}
                affiliates={affiliates}
                commissions={commissions}
                coupons={coupons}
                payoutRequests={payoutRequests}
                refundRequests={refundRequests}
                onOpenCrmFilter={filter => {
                  setCrmInitialFilter(filter);
                  setActiveTab('leads_crm');
                }}
                onOpenClinicalQueue={() => setActiveTab('nutritionist_panel')}
                onOpenAffiliates={() => setActiveTab('coupons_affiliates')}
              />
            )}

            {isAdminAuthenticated && activeTab === 'leads_crm' && (
              <LeadsCrmView
                leads={leads}
                assessments={assessments}
                adminToken={adminToken || undefined}
                initialFilter={crmInitialFilter}
                onOpenAssessment={(assessmentId, initialTab) => {
                  setSelectedReviewId(assessmentId);
                  setClinicalInitialTab(initialTab || 'decision');
                  setClinicalInitialTabKey(k => k + 1);
                  setActiveTab('nutritionist_panel');
                }}
                onCreateManualClient={handleCreateManualClient}
                onGrantLeadAccess={handleGrantLeadAccess}
                onResumeManualOrder={handleResumeManualOrderFromCrm}
                onCancelManualGrant={handleCancelManualGrant}
                onRefreshAdminState={() => {
                  if (adminToken) void fetchAdminState(adminToken);
                }}
              />
            )}

            {isAdminAuthenticated && activeTab === 'nutritionist_panel' && (
              <ClinicalQueueView
                assessments={assessments}
                selectedReviewId={selectedReviewId}
                setSelectedReviewId={setSelectedReviewId}
                nowTick={nowTick}
                initialDetailTab={clinicalInitialTab}
                initialDetailTabKey={clinicalInitialTabKey}
                onSendClarification={handleSendClarification}
                onApproveAndRelease={handleApproveAndRelease}
                onUpdatePatientInput={handleUpdatePatientInput}
                onCancelDiet={handleCancelDiet}
                onDeleteAssessment={handleDeleteAssessment}
              />
            )}

            {isAdminAuthenticated && activeTab === 'blog_cms' && adminToken && (
              <AdminBlogView
                posts={blogPosts}
                adminToken={adminToken}
                activeSubscribersCount={activeNewsletterSubscribersCount}
                onPostsUpdated={updatedPosts => setBlogPosts(updatedPosts)}
                onCampaignsUpdated={updatedCampaigns => setMarketingCampaigns(updatedCampaigns)}
                onOpenPublicBlog={slug => {
                  setActiveTab('lead_journey');
                  navigateTo(slug ? `/blog/${encodeURIComponent(slug)}` : '/blog');
                }}
              />
            )}

            {isAdminAuthenticated && activeTab === 'coupons_affiliates' && adminToken && (
              <AdminCouponsAffiliatesView
                adminToken={adminToken}
                coupons={coupons}
                affiliates={affiliates}
                commissions={commissions}
                payoutRequests={payoutRequests}
                refundRequests={refundRequests}
                onRefreshAdminState={() => fetchAdminState(adminToken)}
              />
            )}

            {isAdminAuthenticated && activeTab === 'email_gtm_audit' && (
              <EmailGtmAuditView
                emailOutbox={emailOutbox}
                gtmEvents={gtmEvents}
                adminToken={adminToken || undefined}
                leads={leads}
                marketingCampaigns={marketingCampaigns}
                unsubscribedEmails={unsubscribedEmails}
                onCampaignsUpdated={(updatedCampaigns, updatedUnsub) => {
                  setMarketingCampaigns(updatedCampaigns);
                  if (Array.isArray(updatedUnsub)) setUnsubscribedEmails(updatedUnsub);
                }}
              />
            )}

            {isAdminAuthenticated && activeTab === 'tech_architecture' && <ArchitectureSpecsView />}
          </>
        )}
      </main>

      <footer className="border-t border-stone-200 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-500">
          <div className="flex items-center gap-3">
            <img src={emagreslimLogo} alt="EmagreSLIM" className="h-6 w-auto object-contain" />
            <span>Nutrição Baseada em Evidências e Vida Real</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <span>Referências: Mifflin-St Jeor (1990) · DRI (2023) · NICE NG246 · TACO 4ª ed. · IBGE POF</span>
            <button
              type="button"
              onClick={() => navigateTo('/blog')}
              className="text-stone-500 hover:text-[#03422A] underline underline-offset-2 font-medium"
            >
              Blog
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/cliente')}
              className="text-stone-500 hover:text-[#03422A] underline underline-offset-2 font-medium"
            >
              Área do Cliente
            </button>
            <button
              type="button"
              onClick={() => navigateTo('/admin')}
              className="text-stone-400 hover:text-stone-700 underline underline-offset-2"
            >
              Área Clínica
            </button>
          </div>
        </div>
      </footer>
      {/* Botão flutuante de atendimento WhatsApp EmagreSLIM (público) */}
      {!isAdminRoute && !isAdminAuthenticated && (
        <a
          href={`https://wa.me/5517997039362?text=${encodeURIComponent(
            'Olá! Estou no site do EmagreSLIM e gostaria de tirar uma dúvida.'
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Falar com o EmagreSLIM no WhatsApp (17) 99703-9362"
          title="Fale com o EmagreSLIM no WhatsApp: (17) 99703-9362"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] text-white font-semibold text-xs sm:text-sm px-4 py-3 shadow-lg hover:shadow-xl transition-all"
        >
          <svg
            viewBox="0 0 32 32"
            fill="currentColor"
            className="w-5 h-5 shrink-0"
            aria-hidden="true"
          >
            <path d="M16.003 3.2C8.943 3.2 3.2 8.943 3.2 16.003c0 2.256.59 4.458 1.71 6.397L3.1 29l6.774-1.777a12.74 12.74 0 0 0 6.13 1.563h.005c7.058 0 12.801-5.743 12.801-12.798 0-3.418-1.331-6.632-3.749-9.051A12.725 12.725 0 0 0 16.003 3.2Zm7.523 18.17c-.317.893-1.843 1.711-2.558 1.815-.655.098-1.482.139-2.393-.151-.551-.176-1.26-.41-2.167-.802-3.813-1.646-6.302-5.485-6.492-5.738-.19-.253-1.55-2.063-1.55-3.935 0-1.872.98-2.792 1.328-3.173.349-.38.76-.476 1.014-.476.253 0 .506.003.728.013.234.011.548-.089.857.655.317.762 1.077 2.633 1.172 2.823.095.19.158.412.032.665-.127.253-.19.412-.38.634-.19.222-.4.496-.57.665-.19.19-.388.396-.167.776.222.38.986 1.627 2.118 2.636 1.456 1.298 2.683 1.701 3.063 1.891.38.19.602.158.824-.095.222-.253.95-1.109 1.204-1.489.253-.38.506-.317.855-.19.349.127 2.218 1.046 2.598 1.236.38.19.634.285.728.444.095.158.095.92-.222 1.813Z" />
          </svg>
          <span className="hidden sm:inline">Fale no WhatsApp</span>
        </a>
      )}
    </div>
  );
}
