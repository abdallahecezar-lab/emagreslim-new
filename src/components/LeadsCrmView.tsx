import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Lock,
  Mail,
  MessageCircle,
  PlayCircle,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  XCircle
} from 'lucide-react';
import { BARRIER_EXPLANATIONS, PRESET_SCENARIOS } from '../shared/catalog';
import { computeFreeMappingAnalysis } from '../shared/clinicalEngine';
import type { AssessmentInput, AssessmentRecord, LeadRecord, LeadStage } from '../shared/types';
import {
  exportAssessmentAnswersPdf,
  exportAssessmentPlanPdf,
  exportFreeMappingPdf,
  exportOnePageFridgePdf
} from '../utils/pdfExport';

export interface ManualClientGrantPayload {
  memberName: string;
  email: string;
  whatsapp: string;
  includeChaFit21D: boolean;
  isCourtesy: boolean;
  paidAmountBrl?: number;
  enableAffiliate: boolean;
  commissionPercent?: number;
  manualGrantNote?: string;
  startQuestionnaireNow: boolean;
}

interface LeadsCrmViewProps {
  leads: LeadRecord[];
  assessments?: AssessmentRecord[];
  adminToken?: string;
  initialFilter?: 'all' | 'pending_paid_questionnaire' | LeadStage;
  onOpenAssessment?: (assessmentId: string, initialTab?: 'decision' | 'answers' | 'edit') => void;
  onCreateManualClient?: (payload: ManualClientGrantPayload) => Promise<void>;
  onGrantLeadAccess?: (lead: LeadRecord, isCourtesy: boolean) => Promise<void>;
  onResumeManualOrder?: (lead: LeadRecord) => Promise<void>;
  onCancelManualGrant?: (lead: LeadRecord) => Promise<void>;
  onRefreshAdminState?: () => void;
}

const STAGE_LABELS: Record<LeadStage, { label: string; colorClass: string }> = {
  quiz_em_andamento: {
    label: 'Quiz em Andamento (Abandonou)',
    colorClass: 'text-orange-700'
  },
  lead_gratuito: {
    label: 'Avaliação Grátis (Lead)',
    colorClass: 'text-stone-700'
  },
  checkout_iniciado: {
    label: 'Checkout Iniciado (Pendente)',
    colorClass: 'text-amber-800'
  },
  cliente_pago: {
    label: 'Cliente Pago (R$ 67,90)',
    colorClass: 'text-[#03422A]'
  },
  cliente_com_chafit: {
    label: 'Cliente + CháFit 21D (R$ 95,80)',
    colorClass: 'text-[#03422A]'
  }
};

function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function normalizeWhatsappDigits(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  return digits.startsWith('55') ? digits : `55${digits}`;
}

function buildLeadFollowupMessage(lead: LeadRecord, paymentUrl: string): string {
  const firstName = lead.memberName.trim().split(/\s+/)[0] || 'tudo bem';
  const input = buildLeadFreeInput(lead);
  const analysis = computeFreeMappingAnalysis(input);
  const summaryParts: string[] = [];
  if (lead.weightKg > 0 && lead.targetWeightKg > 0) {
    summaryParts.push(`Peso atual: ${lead.weightKg} kg -> Meta: ${lead.targetWeightKg} kg`);
  }
  summaryParts.push(`Dieta estimada: ~${analysis.estimatedDietKcal} kcal/dia`);
  summaryParts.push(`Água ideal: ${(analysis.idealWaterMl / 1000).toFixed(1)} L/dia`);

  return [
    `Olá ${firstName}, vi que fez a nossa avaliação grátis do EmagreSLIM e já sabe a estrutura da dieta para alcançar seu objetivo.`,
    `Resumo da sua avaliação gratuita: ${summaryParts.join(' | ')}.`,
    `Que tal dar o próximo passo rumo a uma vida mais saudável com o EmagreSLIM? Acesse agora a nossa plataforma e adquira um plano alimentar específico para você: ${paymentUrl}`
  ].join('\n\n');
}

const PAID_REMINDER_DELAY_MINUTES = 30;

function getPaidReminderWaitState(
  paidAtIso: string | undefined,
  nowMs: number
): { elapsedMin: number; remainingMin: number; unlocked: boolean } {
  if (!paidAtIso) {
    return { elapsedMin: PAID_REMINDER_DELAY_MINUTES, remainingMin: 0, unlocked: true };
  }
  const ms = Date.parse(paidAtIso);
  if (!Number.isFinite(ms)) {
    return { elapsedMin: PAID_REMINDER_DELAY_MINUTES, remainingMin: 0, unlocked: true };
  }
  const elapsedMin = Math.max(0, Math.floor((nowMs - ms) / 60_000));
  const remainingMin = Math.max(0, PAID_REMINDER_DELAY_MINUTES - elapsedMin);
  return { elapsedMin, remainingMin, unlocked: remainingMin === 0 };
}

function buildDietDeliveryWhatsappMessage(lead: LeadRecord, asm: AssessmentRecord): string {
  const firstName = (asm.memberName || lead.memberName || '').trim().split(/\s+/)[0] || '';
  const welcomeWord = (asm.input?.sex || lead.sex) === 'masculino' ? 'bem-vindo' : 'bem-vinda';
  const greeting = firstName
    ? `Olá ${firstName}, seja muito ${welcomeWord} ao EmagreSLIM!`
    : `Olá, seja muito ${welcomeWord} ao EmagreSLIM!`;
  return [
    `${greeting} Você acaba de tomar uma ótima decisão para a sua saúde e para a sua vida.`,
    'Segue em anexo o seu plano alimentar individualizado (Dieta Completa + Dieta Resumida de 1 página).',
    'EmagreSLIM, você Slim.'
  ].join('\n\n');
}

function buildPaidResumeWhatsappMessage(lead: LeadRecord): string {
  const firstName = lead.memberName.trim().split(/\s+/)[0] || '';
  const greeting = firstName ? `Olá ${firstName},` : 'Olá,';
  const resumeUrl = lead.resumePaidUrl || `${window.location.origin}/cliente`;
  if (lead.isCourtesy) {
    return [
      `${greeting} liberamos o seu acesso especial ao Plano Alimentar EmagreSLIM! Clique no link abaixo, preencha as perguntas e receba seu Plano alimentar individualizado:`,
      resumeUrl,
      'EmagreSLIM, você Slim.'
    ].join('\n\n');
  }
  return [
    `${greeting} seu pagamento foi confirmado mas ainda não recebemos suas respostas para enviar seu plano individualizado. Clique no link abaixo, preencha as perguntas e receba seu Plano alimentar:`,
    resumeUrl,
    'EmagreSLIM, você Slim.'
  ].join('\n\n');
}

function buildFreeDropoffWhatsappMessage(lead: LeadRecord): string {
  const firstName = lead.memberName.trim().split(/\s+/)[0] || 'tudo bem';
  const stepInfo = lead.lastFreeStep
    ? ` (etapa ${lead.lastFreeStep}/14${lead.lastFreeStepLabel ? ` - ${lead.lastFreeStepLabel}` : ''})`
    : '';
  return [
    `Olá ${firstName}! Tudo bem? Aqui é da equipe EmagreSLIM.`,
    `Vi que você começou sua avaliação nutricional gratuita${stepInfo} e não conseguiu finalizar.`,
    `Ficou com alguma dúvida ou prefere que eu te ajude a concluir por aqui para já receber seu diagnóstico e sua projeção de emagrecimento?`,
    `Se quiser continuar direto no site: ${window.location.origin}/`
  ].join('\n\n');
}

function buildWhatsappUrlFromMessage(phone: string, message: string): string | null {
  const full = normalizeWhatsappDigits(phone);
  if (!full) return null;
  return `https://wa.me/${full}?text=${encodeURIComponent(message)}`;
}

function buildLeadFreeInput(lead: LeadRecord): AssessmentInput {
  return {
    ...PRESET_SCENARIOS.preset_a_eligible.data,
    journeyType: 'new_profile',
    memberName: lead.memberName || 'Participante EmagreSLIM',
    email: lead.email || '',
    whatsapp: lead.whatsapp || '',
    sex: lead.sex === 'masculino' ? 'masculino' : 'feminino',
    age: lead.age > 0 ? lead.age : 34,
    weightKg: lead.weightKg > 0 ? lead.weightKg : 78,
    heightCm: lead.heightCm > 0 ? lead.heightCm : 165,
    targetWeightKg: lead.targetWeightKg > 0 ? lead.targetWeightKg : 68,
    freePrimaryBarrier: lead.primaryBarrier || '',
    healthConditions: ['nenhuma'],
    pregnantOrBreastfeeding: false,
    bariatricHistory: false,
    fluidRestriction: false,
    emergencySymptoms: false
  };
}

function formatDateTimePt(iso: string): string {
  if (!iso) return 'Data anterior';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export const LeadsCrmView: React.FC<LeadsCrmViewProps> = ({
  leads,
  assessments = [],
  adminToken,
  initialFilter,
  onOpenAssessment,
  onCreateManualClient,
  onGrantLeadAccess,
  onResumeManualOrder,
  onCancelManualGrant,
  onRefreshAdminState
}) => {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'date_desc' | 'date_asc' | 'name_asc' | 'name_desc'>(
    'date_desc'
  );
  const [stageFilter, setStageFilter] = useState<'all' | 'pending_paid_questionnaire' | LeadStage>(
    initialFilter || 'all'
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedLeadId, setExpandedLeadId] = useState<string | null>(null);
  const [waBusyLeadId, setWaBusyLeadId] = useState<string | null>(null);
  const [waErrorByLead, setWaErrorByLead] = useState<Record<string, string>>({});
  const [recoveryEmailBusyId, setRecoveryEmailBusyId] = useState<string | null>(null);
  const [recoveryEmailSentId, setRecoveryEmailSentId] = useState<string | null>(null);
  const [confirmResendKey, setConfirmResendKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [dietReadyByLead, setDietReadyByLead] = useState<
    Record<
      string,
      {
        assessmentId: string;
        message: string;
        waUrl: string | null;
      }
    >
  >({});

  useEffect(() => {
    if (initialFilter) {
      setStageFilter(initialFilter);
    }
  }, [initialFilter]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const [waReadyByLead, setWaReadyByLead] = useState<
    Record<
      string,
      {
        orderId: string;
        paymentUrl: string;
        message: string;
        waUrl: string | null;
      }
    >
  >({});
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualWhatsapp, setManualWhatsapp] = useState('');
  const [manualMode, setManualMode] = useState<'courtesy' | 'manual_paid'>('courtesy');
  const [manualPaidAmount, setManualPaidAmount] = useState('67.90');
  const [manualIncludeChaFit, setManualIncludeChaFit] = useState(false);
  const [manualEnableAffiliate, setManualEnableAffiliate] = useState(true);
  const [manualCommissionPct, setManualCommissionPct] = useState('50');
  const [manualNote, setManualNote] = useState('');

  const handleDownloadLeadFreePdf = (lead: LeadRecord) => {
    const input = buildLeadFreeInput(lead);
    const analysis = computeFreeMappingAnalysis(input);
    const barrierInfo = BARRIER_EXPLANATIONS[lead.primaryBarrier];
    exportFreeMappingPdf(
      input,
      analysis,
      barrierInfo?.title || lead.primaryBarrier || 'Barreira nutricional principal',
      barrierInfo?.text ||
        'Estratégia estruturada pelo método EmagreSLIM para combinar saciedade, rotina real e déficit sustentável sem dietas extremas.'
    );
  };

  const handleSendRecoveryEmail = async (
    lead: LeadRecord,
    mode: 'paid_resume' | 'free_dropoff',
    forceOverride = false
  ) => {
    if (!adminToken || !lead.email) return;
    if (mode === 'paid_resume') {
      const wait = getPaidReminderWaitState(lead.paidAt, nowMs);
      if (!lead.isManualGrant && !wait.unlocked && !forceOverride) {
        setWaErrorByLead(prev => ({
          ...prev,
          [lead.id]: `Trava de 30 minutos ativa: pagamento confirmado há ${wait.elapsedMin} min. Aguarde mais ${wait.remainingMin} min.`
        }));
        return;
      }
      if (lead.paidReminderSentAt && !forceOverride && confirmResendKey !== `email_${lead.id}`) {
        setConfirmResendKey(`email_${lead.id}`);
        return;
      }
    }

    setConfirmResendKey(null);
    setRecoveryEmailBusyId(lead.id);
    setWaErrorByLead(prev => {
      const next = { ...prev };
      delete next[lead.id];
      return next;
    });
    try {
      const res = await fetch('/api/admin/leads/send-recovery-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          mode,
          email: lead.email,
          memberName: lead.memberName,
          orderId: lead.orderId,
          stoppedStep: mode === 'paid_resume' ? lead.lastPaidStep : lead.lastFreeStep,
          stoppedLabel: mode === 'paid_resume' ? lead.lastPaidStepLabel : lead.lastFreeStepLabel,
          forceOverride
        })
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setWaErrorByLead(prev => ({
          ...prev,
          [lead.id]: data.error || 'Falha ao enviar e-mail de resgate.'
        }));
        return;
      }
      setRecoveryEmailSentId(lead.id);
      onRefreshAdminState?.();
      setTimeout(() => {
        setRecoveryEmailSentId(prev => (prev === lead.id ? null : prev));
      }, 3500);
    } catch {
      setWaErrorByLead(prev => ({
        ...prev,
        [lead.id]: 'Erro de conexão ao enviar e-mail de resgate.'
      }));
    } finally {
      setRecoveryEmailBusyId(null);
    }
  };

  const handleTriggerDietWhatsappAndDownload = async (lead: LeadRecord, asm: AssessmentRecord) => {
    setWaErrorByLead(prev => {
      const next = { ...prev };
      delete next[lead.id];
      return next;
    });

    // Trava clínica: nunca libera envio se prescrição estiver bloqueada ou aguardando aprovação
    if (
      asm.status !== 'completed' ||
      asm.engineResult.prescriptionBlocked ||
      !asm.engineResult.prescription
    ) {
      setWaErrorByLead(prev => ({
        ...prev,
        [lead.id]:
          'Trava clínica ativa: esta dieta ainda aguarda aprovação na Fila Clínica e não pode ser enviada.'
      }));
      return;
    }

    // Trava contra duplicidade: exige 2º clique explícito se já foi enviada
    if (asm.dietWhatsappSentAt && confirmResendKey !== `diet_${lead.id}`) {
      setConfirmResendKey(`diet_${lead.id}`);
      return;
    }
    setConfirmResendKey(null);

    // 1) Baixa os 2 arquivos (Dieta Completa + Dieta Resumida de 1 página) com intervalo curto para o navegador não bloquear o 2º download
    exportAssessmentPlanPdf(asm);
    window.setTimeout(() => {
      exportOnePageFridgePdf(asm);
    }, 380);

    // 2) Prepara mensagem e link do WhatsApp
    const message = buildDietDeliveryWhatsappMessage(lead, asm);
    const waUrl = buildWhatsappUrlFromMessage(lead.whatsapp || asm.input?.whatsapp || '', message);

    setDietReadyByLead(prev => ({
      ...prev,
      [lead.id]: {
        assessmentId: asm.id,
        message,
        waUrl
      }
    }));

    // 3) Registra envio no backend (trava de auditoria)
    if (adminToken) {
      try {
        await fetch('/api/admin/leads/mark-whatsapp-sent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({
            action: 'diet_delivery',
            assessmentId: asm.id
          })
        });
        onRefreshAdminState?.();
      } catch {
        // Não bloqueia abertura do WhatsApp caso registro falhe
      }
    }

    // 4) Abre WhatsApp em nova aba
    if (waUrl) {
      const anchor = document.createElement('a');
      anchor.href = waUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    }
  };

  const handleTriggerPaidReminderWhatsapp = async (lead: LeadRecord, forceOverride = false) => {
    setWaErrorByLead(prev => {
      const next = { ...prev };
      delete next[lead.id];
      return next;
    });

    const wait = getPaidReminderWaitState(lead.paidAt, nowMs);
    if (!lead.isManualGrant && !wait.unlocked && !forceOverride) {
      setWaErrorByLead(prev => ({
        ...prev,
        [lead.id]: `Trava de 30 minutos: pagamento confirmado há ${wait.elapsedMin} min. Aguarde mais ${wait.remainingMin} min antes de enviar.`
      }));
      return;
    }

    if (lead.paidReminderSentAt && !forceOverride && confirmResendKey !== `wa_rem_${lead.id}`) {
      setConfirmResendKey(`wa_rem_${lead.id}`);
      return;
    }
    setConfirmResendKey(null);

    const message = buildPaidResumeWhatsappMessage(lead);
    const waUrl = buildWhatsappUrlFromMessage(lead.whatsapp, message);
    if (!waUrl) return;

    // Valida trava no servidor antes de abrir (evita mandar se o cliente acabou de concluir o questionário!)
    if (adminToken && lead.orderId) {
      setWaBusyLeadId(lead.id);
      try {
        const res = await fetch('/api/admin/leads/mark-whatsapp-sent', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({
            action: 'paid_reminder',
            orderId: lead.orderId,
            forceOverride: Boolean(lead.paidReminderSentAt || forceOverride)
          })
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          setWaErrorByLead(prev => ({
            ...prev,
            [lead.id]: data.error || 'Trava ativada pelo servidor.'
          }));
          onRefreshAdminState?.();
          return;
        }
        onRefreshAdminState?.();
      } catch {
        setWaErrorByLead(prev => ({
          ...prev,
          [lead.id]: 'Erro de conexão ao validar trava de envio no servidor.'
        }));
        return;
      } finally {
        setWaBusyLeadId(null);
      }
    }

    const anchor = document.createElement('a');
    anchor.href = waUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleTriggerWhatsappWithPaymentLink = async (lead: LeadRecord) => {
    setWaBusyLeadId(lead.id);
    setWaErrorByLead(prev => {
      const next = { ...prev };
      delete next[lead.id];
      return next;
    });
    try {
      // Gera link de pagamento real vinculado ao cadastro do lead (sem baixar PDF automaticamente)
      let paymentUrl = `${window.location.origin}/`;
      let orderId = lead.orderId || '';

      if (adminToken) {
        const res = await fetch('/api/admin/lead-payment-link', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`
          },
          body: JSON.stringify({
            leadId: lead.id,
            email: lead.email,
            memberName: lead.memberName,
            whatsapp: lead.whatsapp,
            sex: lead.sex,
            age: lead.age,
            weightKg: lead.weightKg,
            heightCm: lead.heightCm,
            targetWeightKg: lead.targetWeightKg,
            primaryBarrier: lead.primaryBarrier
          })
        });
        const rawText = await res.text();
        let data: { paymentUrl?: string; orderId?: string; error?: string } = {};
        try {
          data = rawText ? (JSON.parse(rawText) as typeof data) : {};
        } catch {
          data = {
            error: `Resposta inesperada do servidor (HTTP ${res.status}). Verifique se o servidor foi atualizado na Vercel.`
          };
        }
        if (!res.ok || !data.paymentUrl) {
          setWaErrorByLead(prev => ({
            ...prev,
            [lead.id]:
              data.error ||
              `Não foi possível gerar o link de pagamento vinculado (HTTP ${res.status}).`
          }));
          return;
        }
        paymentUrl = String(data.paymentUrl);
        orderId = String(data.orderId || orderId);
      }

      const message = buildLeadFollowupMessage(lead, paymentUrl);
      const waUrl = buildWhatsappUrlFromMessage(lead.whatsapp, message);

      setWaReadyByLead(prev => ({
        ...prev,
        [lead.id]: { orderId, paymentUrl, message, waUrl }
      }));

      // Abre o WhatsApp em nova aba via âncora (e mantém o botão verde "Abrir no WhatsApp" abaixo caso o navegador bloqueie pop-ups assíncronos)
      if (waUrl) {
        const anchor = document.createElement('a');
        anchor.href = waUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      setWaErrorByLead(prev => ({
        ...prev,
        [lead.id]: detail
          ? `Erro de conexão ao gerar link vinculado: ${detail}`
          : 'Erro de conexão ao gerar link de pagamento vinculado.'
      }));
    } finally {
      setWaBusyLeadId(null);
    }
  };

  const handleSubmitManualClient = async (startQuestionnaireNow: boolean) => {
    if (!onCreateManualClient) return;
    if (!manualName.trim() || !manualEmail.trim()) return;
    setManualBusy(true);
    try {
      await onCreateManualClient({
        memberName: manualName.trim(),
        email: manualEmail.trim(),
        whatsapp: manualWhatsapp.trim(),
        includeChaFit21D: manualIncludeChaFit,
        isCourtesy: manualMode === 'courtesy',
        paidAmountBrl: manualMode === 'courtesy' ? 0 : Number(manualPaidAmount || 67.9),
        enableAffiliate: manualEnableAffiliate,
        commissionPercent: Number(manualCommissionPct || 50),
        manualGrantNote: manualNote.trim() || undefined,
        startQuestionnaireNow
      });
      setManualName('');
      setManualEmail('');
      setManualWhatsapp('');
      setManualNote('');
      setShowManualForm(false);
    } finally {
      setManualBusy(false);
    }
  };

  const assessmentByOrderId = useMemo(() => {
    const map = new Map<string, AssessmentRecord>();
    for (const asm of assessments) {
      if (asm.orderId && !map.has(asm.orderId)) {
        map.set(asm.orderId, asm);
      }
    }
    return map;
  }, [assessments]);

  const assessmentByEmail = useMemo(() => {
    const map = new Map<string, AssessmentRecord>();
    for (const asm of assessments) {
      const key = asm.email.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, asm);
      }
    }
    return map;
  }, [assessments]);

  const counts = useMemo(() => {
    const inProgress = leads.filter(l => l.stage === 'quiz_em_andamento').length;
    const free = leads.filter(l => l.stage === 'lead_gratuito').length;
    const checkout = leads.filter(l => l.stage === 'checkout_iniciado').length;
    const pendingPaidQuest = leads.filter(
      l => l.paidQuestionnaireStatus === 'pending_questionnaire'
    ).length;
    const paid = leads.filter(
      l => l.stage === 'cliente_pago' || l.stage === 'cliente_com_chafit'
    ).length;
    const chafit = leads.filter(l => l.stage === 'cliente_com_chafit').length;
    return { total: leads.length, inProgress, free, checkout, pendingPaidQuest, paid, chafit };
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = leads.filter(lead => {
      if (stageFilter === 'pending_paid_questionnaire') {
        if (lead.paidQuestionnaireStatus !== 'pending_questionnaire') return false;
      } else if (stageFilter !== 'all' && lead.stage !== stageFilter) {
        return false;
      }
      if (!q) return true;
      return (
        lead.memberName.toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        lead.whatsapp.toLowerCase().includes(q) ||
        (lead.orderId || '').toLowerCase().includes(q)
      );
    });

    const getTimeMs = (lead: LeadRecord): number => {
      const ms = Date.parse(lead.updatedAt || lead.createdAt || '');
      return Number.isFinite(ms) ? ms : 0;
    };

    return [...list].sort((a, b) => {
      if (sortBy === 'date_asc') {
        const ta = getTimeMs(a);
        const tb = getTimeMs(b);
        if (ta === 0 && tb !== 0) return 1;
        if (tb === 0 && ta !== 0) return -1;
        return ta - tb;
      }
      if (sortBy === 'name_asc') {
        return (a.memberName || '').localeCompare(b.memberName || '', 'pt-BR', {
          sensitivity: 'base'
        });
      }
      if (sortBy === 'name_desc') {
        return (b.memberName || '').localeCompare(a.memberName || '', 'pt-BR', {
          sensitivity: 'base'
        });
      }
      // Padrão: date_desc (mais recentes primeiro)
      return getTimeMs(b) - getTimeMs(a);
    });
  }, [leads, search, stageFilter, sortBy]);

  const handleCopyEmail = async (id: string, email: string) => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Fallback silencioso se clipboard estiver bloqueado
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Nome',
      'Email',
      'WhatsApp',
      'Estagio',
      'Status_Questionario_Pago',
      'Etapa_Onde_Parou',
      'Link_Retomada_Pago',
      'Pedido',
      'Valor_BRL',
      'Peso_Atual_kg',
      'Meta_Peso_kg',
      'Idade',
      'Principal_Dificuldade',
      'Atualizado_Em'
    ];
    const rows = filteredLeads.map(l => {
      const barrierTitle = BARRIER_EXPLANATIONS[l.primaryBarrier]?.title || l.primaryBarrier || '';
      const stoppedAt =
        l.paidQuestionnaireStatus === 'pending_questionnaire'
          ? `Pago Etapa ${l.lastPaidStep || 1}/${l.paidTotalSteps || 18} (${l.lastPaidStepLabel || ''})`
          : l.stage === 'quiz_em_andamento' && l.lastFreeStep
            ? `Gratis Etapa ${l.lastFreeStep}/14 (${l.lastFreeStepLabel || ''})`
            : '';
      return [
        sanitizeCsvCell(l.memberName),
        sanitizeCsvCell(l.email),
        sanitizeCsvCell(l.whatsapp),
        sanitizeCsvCell(STAGE_LABELS[l.stage]?.label || l.stage),
        sanitizeCsvCell(l.paidQuestionnaireStatus || ''),
        sanitizeCsvCell(stoppedAt),
        sanitizeCsvCell(l.resumePaidUrl || ''),
        sanitizeCsvCell(l.orderId || ''),
        sanitizeCsvCell(l.totalAmountBrl ?? ''),
        sanitizeCsvCell(l.weightKg || ''),
        sanitizeCsvCell(l.targetWeightKg || ''),
        sanitizeCsvCell(l.age || ''),
        sanitizeCsvCell(barrierTitle),
        sanitizeCsvCell(formatDateTimePt(l.updatedAt))
      ].join(';');
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `EmagreSLIM_Cadastros_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Cabeçalho e Resumo */}
      <section className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1">
            <h2 className="text-xl font-serif font-semibold text-stone-900 flex items-center gap-2">
              <Users className="w-5 h-5 text-[#03422A]" />
              <span>Cadastros, Leads e Clientes</span>
            </h2>
            <p className="text-xs text-stone-500">
              Todas as pessoas que preencheram a avaliação gratuita ou compraram o plano ficam salvas no banco de dados com WhatsApp e e-mail para seus pontos de contato.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onCreateManualClient && (
              <button
                type="button"
                onClick={() => setShowManualForm(prev => !prev)}
                className="px-4 py-2.5 rounded-lg bg-[#73AF04] hover:bg-[#5E9103] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span>{showManualForm ? 'Fechar Cadastro Manual' : 'Novo Cliente Manual / Cortesia'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredLeads.length === 0}
              className="px-4 py-2.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Exportar CSV (Excel)</span>
            </button>
          </div>
        </div>

        {/* Painel de Cadastro Manual / Cortesia (WhatsApp ou Parceria Personal) */}
        {showManualForm && onCreateManualClient && (
          <div className="p-5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-serif font-semibold text-[#03422A]">
                Acrescentar Cliente Manualmente (Atendimento WhatsApp / Cortesia / Parceria)
              </h3>
              <p className="text-xs text-stone-600 leading-relaxed">
                Libera o acesso completo sem passar pelo Mercado Pago. Você pode preencher o questionário agora junto com o cliente no WhatsApp, e depois ele acessa tudo em <strong>/cliente</strong> usando apenas o e-mail abaixo.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-medium text-stone-700 mb-1">Nome completo *</label>
                <input
                  type="text"
                  value={manualName}
                  onChange={e => setManualName(e.target.value)}
                  placeholder="Ex: Juliana Martins"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 mb-1">E-mail (acesso em /cliente) *</label>
                <input
                  type="email"
                  value={manualEmail}
                  onChange={e => setManualEmail(e.target.value)}
                  placeholder="cliente@email.com"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
                />
              </div>
              <div>
                <label className="block font-medium text-stone-700 mb-1">WhatsApp com DDD</label>
                <input
                  type="text"
                  value={manualWhatsapp}
                  onChange={e => setManualWhatsapp(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-medium text-stone-700 mb-1">Tipo de liberação</label>
                <select
                  value={manualMode}
                  onChange={e => setManualMode(e.target.value as 'courtesy' | 'manual_paid')}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
                >
                  <option value="courtesy">Cortesia / Parceria (R$ 0,00)</option>
                  <option value="manual_paid">Pago Manual (PIX / Consulta)</option>
                </select>
              </div>
              {manualMode === 'manual_paid' && (
                <div>
                  <label className="block font-medium text-stone-700 mb-1">Valor recebido (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={manualPaidAmount}
                    onChange={e => setManualPaidAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                  />
                </div>
              )}
              <div>
                <label className="block font-medium text-stone-700 mb-1">Comissão se virar afiliado (%)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={manualCommissionPct}
                  onChange={e => setManualCommissionPct(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                />
              </div>
              <div className={manualMode === 'courtesy' ? 'sm:col-span-2' : ''}>
                <label className="block font-medium text-stone-700 mb-1">Observação interna (opcional)</label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={e => setManualNote(e.target.value)}
                  placeholder="Ex: Aluno do Personal João · parceria inicial"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs text-stone-700">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualIncludeChaFit}
                  onChange={e => setManualIncludeChaFit(e.target.checked)}
                  className="rounded border-stone-300 text-[#03422A]"
                />
                <span>Incluir e-book CháFit 21D</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualEnableAffiliate}
                  onChange={e => setManualEnableAffiliate(e.target.checked)}
                  className="rounded border-stone-300 text-[#03422A]"
                />
                <span>Já ativar link de afiliado ({manualCommissionPct || 50}%) para este cliente</span>
              </label>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={manualBusy || !manualName.trim() || !manualEmail.trim()}
                onClick={() => void handleSubmitManualClient(false)}
                className="px-4 py-2.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-50 text-stone-800 text-xs font-semibold"
              >
                Apenas Liberar Acesso (preencher depois)
              </button>
              <button
                type="button"
                disabled={manualBusy || !manualName.trim() || !manualEmail.trim()}
                onClick={() => void handleSubmitManualClient(true)}
                className="px-5 py-2.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <PlayCircle className="w-4 h-4" />
                <span>{manualBusy ? 'Liberando...' : 'Criar e Preencher Perguntas Agora'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Contadores */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200">
            <span className="text-xs text-stone-500 block">Total de Cadastros</span>
            <p className="text-2xl font-serif font-semibold text-stone-900 tabular-nums mt-0.5">
              {counts.total}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-orange-50/70 border border-orange-200">
            <span className="text-xs text-orange-800 font-medium block">Pararam no Quiz</span>
            <p className="text-2xl font-serif font-semibold text-orange-900 tabular-nums mt-0.5">
              {counts.inProgress}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200">
            <span className="text-xs text-stone-500 block">Avaliação Grátis</span>
            <p className="text-2xl font-serif font-semibold text-stone-900 tabular-nums mt-0.5">
              {counts.free}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-300">
            <span className="text-xs text-amber-900 font-semibold block">
              Pagos · Falta Questionário
            </span>
            <p className="text-2xl font-serif font-semibold text-amber-950 tabular-nums mt-0.5">
              {counts.pendingPaidQuest}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#03422A]/5 border border-[#03422A]/20">
            <span className="text-xs text-[#03422A] font-medium block">Clientes Pagos</span>
            <p className="text-2xl font-serif font-semibold text-[#03422A] tabular-nums mt-0.5">
              {counts.paid}
            </p>
          </div>
        </div>

        {/* Busca, Ordenação e Filtros */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 max-w-2xl">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar por nome, e-mail, WhatsApp ou pedido..."
                className="w-full pl-9 pr-3.5 py-2 rounded-lg border border-stone-300 text-xs text-stone-900 focus:outline-none focus:border-[#03422A]"
              />
            </div>

            <div className="relative shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-stone-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="Ordenar cadastros"
                value={sortBy}
                onChange={e =>
                  setSortBy(e.target.value as 'date_desc' | 'date_asc' | 'name_asc' | 'name_desc')
                }
                className="w-full sm:w-auto pl-8 pr-7 py-2 rounded-lg border border-stone-300 bg-white text-xs font-medium text-stone-800 focus:outline-none focus:border-[#03422A]"
              >
                <option value="date_desc">Data: mais recente → mais antiga</option>
                <option value="date_asc">Data: mais antiga → mais recente</option>
                <option value="name_asc">Ordem alfabética (A → Z)</option>
                <option value="name_desc">Ordem alfabética (Z → A)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1 p-1 bg-stone-100 rounded-lg border border-stone-200">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'pending_paid_questionnaire', label: `Pagos · Falta Questionário (${counts.pendingPaidQuest})` },
                { id: 'quiz_em_andamento', label: `Pararam no Quiz (${counts.inProgress})` },
                { id: 'lead_gratuito', label: 'Leads Grátis' },
                { id: 'checkout_iniciado', label: 'Checkout Pendente' },
                { id: 'cliente_pago', label: 'Pagos (R$ 67,90)' },
                { id: 'cliente_com_chafit', label: 'Com CháFit 21D' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStageFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  stageFilter === tab.id
                    ? 'bg-white text-stone-900 shadow-sm font-semibold'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tabela */}
        {filteredLeads.length === 0 ? (
          <div className="p-8 text-center rounded-xl bg-[#F9F8F4] border border-stone-200 text-xs text-stone-500">
            Nenhum cadastro encontrado para este filtro. Assim que alguém finalizar a avaliação gratuita no site, o nome, WhatsApp e e-mail aparecerão aqui automaticamente.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-stone-200 text-stone-500">
                  <th className="py-2.5 px-3 font-medium">Nome e Data</th>
                  <th className="py-2.5 px-3 font-medium">E-mail e WhatsApp</th>
                  <th className="py-2.5 px-3 font-medium">Objetivo e Dificuldade</th>
                  <th className="py-2.5 px-3 font-medium">Estágio no Funil</th>
                  <th className="py-2.5 px-3 font-medium text-right">Ações de Contato</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200/80">
                {filteredLeads.map(lead => {
                  const stageMeta = STAGE_LABELS[lead.stage] || STAGE_LABELS.lead_gratuito;
                  const matchedAsm =
                    (lead.orderId ? assessmentByOrderId.get(lead.orderId) : undefined) ||
                    assessmentByEmail.get(lead.email.trim().toLowerCase());
                  const effectiveWhatsapp = lead.whatsapp || matchedAsm?.input?.whatsapp || '';
                  const hasValidWa = Boolean(normalizeWhatsappDigits(effectiveWhatsapp));
                  const waReady = waReadyByLead[lead.id];
                  const dietReady = dietReadyByLead[lead.id];
                  const waError = waErrorByLead[lead.id];
                  const barrierInfo = BARRIER_EXPLANATIONS[lead.primaryBarrier];
                  const barrierTitle = barrierInfo?.title || lead.primaryBarrier || '—';
                  const isExpanded = expandedLeadId === lead.id;

                  const isPaidStage =
                    lead.stage === 'cliente_pago' || lead.stage === 'cliente_com_chafit';
                  const isPendingPaidQuest = lead.paidQuestionnaireStatus === 'pending_questionnaire';
                  const hasReleasedDiet = Boolean(
                    matchedAsm &&
                      matchedAsm.status === 'completed' &&
                      !matchedAsm.engineResult.prescriptionBlocked &&
                      matchedAsm.engineResult.prescription
                  );
                  const isAwaitingClinicalReview = Boolean(
                    matchedAsm &&
                      (matchedAsm.status === 'awaiting_review' ||
                        matchedAsm.status === 'awaiting_member_clarification')
                  );
                  const wait30 = getPaidReminderWaitState(lead.paidAt, nowMs);
                  const dietSentAt = matchedAsm?.dietWhatsappSentAt || lead.dietWhatsappSentAt;

                  return (
                    <React.Fragment key={lead.id}>
                      <tr className="hover:bg-stone-50/70 align-top">
                        <td className="py-3 px-3">
                          <p className="font-semibold text-stone-900">{lead.memberName}</p>
                          <p className="text-[11px] text-stone-500 tabular-nums mt-0.5">
                            {formatDateTimePt(lead.updatedAt)}
                          </p>
                        </td>

                        <td className="py-3 px-3 space-y-1">
                          <p className="text-stone-800 flex items-center gap-1.5">
                            <Mail className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            <span>{lead.email}</span>
                          </p>
                          <p className="text-stone-700 tabular-nums flex items-center gap-1.5">
                            <MessageCircle className="w-3.5 h-3.5 text-[#03422A] shrink-0" />
                            <span>{effectiveWhatsapp || 'Não informado'}</span>
                          </p>
                        </td>

                        <td className="py-3 px-3 space-y-0.5">
                          {lead.weightKg > 0 ? (
                            <p className="font-medium text-stone-800 tabular-nums">
                              {lead.weightKg} kg → {lead.targetWeightKg} kg
                              {lead.age > 0 ? ` · ${lead.age} anos` : ''}
                            </p>
                          ) : (
                            <p className="text-stone-500">—</p>
                          )}
                          <p className="text-[11px] text-stone-500 max-w-xs truncate" title={barrierTitle}>
                            {barrierTitle}
                          </p>
                        </td>

                        <td className="py-3 px-3 space-y-1">
                          <p
                            className={`font-semibold ${
                              lead.isCourtesy
                                ? 'text-teal-800'
                                : lead.isManualGrant
                                  ? 'text-indigo-800'
                                  : stageMeta.colorClass
                            }`}
                          >
                            {lead.isCourtesy
                              ? 'Cortesia (R$ 0,00 · Manual)'
                              : lead.isManualGrant
                                ? `Liberação Manual${
                                    typeof lead.totalAmountBrl === 'number' && lead.totalAmountBrl > 0
                                      ? ` (${lead.totalAmountBrl.toLocaleString('pt-BR', {
                                          style: 'currency',
                                          currency: 'BRL'
                                        })})`
                                      : ''
                                  }`
                                : stageMeta.label}
                          </p>
                          {isPendingPaidQuest && (
                            <div className="space-y-1">
                              <p className="inline-block px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[11px] font-semibold text-amber-950">
                                Falta finalizar · Etapa {lead.lastPaidStep || 1}/{lead.paidTotalSteps || 18}
                                {lead.lastPaidStepLabel ? ` (${lead.lastPaidStepLabel})` : ''}
                              </p>
                              {lead.isManualGrant ? (
                                <p className="text-[11px] font-medium text-teal-800 flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3 shrink-0" />
                                  <span>
                                    Liberação manual · Sem e-mail automático (você decide preencher ou enviar o link)
                                  </span>
                                </p>
                              ) : !wait30.unlocked ? (
                                <p className="text-[11px] font-medium text-amber-800 flex items-center gap-1">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>
                                    Trava 30 min: pagou há {wait30.elapsedMin} min (libera em{' '}
                                    {wait30.remainingMin} min)
                                  </span>
                                </p>
                              ) : lead.paidReminderSentAt ? (
                                <p className="text-[11px] font-medium text-emerald-800 flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3 shrink-0" />
                                  <span>
                                    Lembrete enviado em {formatDateTimePt(lead.paidReminderSentAt)} (
                                    {lead.paidReminderChannel === 'whatsapp'
                                      ? 'WhatsApp'
                                      : lead.paidReminderChannel === 'auto_email'
                                        ? 'E-mail auto 30m'
                                        : 'E-mail'}
                                    )
                                  </span>
                                </p>
                              ) : (
                                <p className="text-[11px] font-semibold text-amber-900 flex items-center gap-1">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>Liberado (+30 min) · pronto para lembrete</span>
                                </p>
                              )}
                            </div>
                          )}
                          {!isPendingPaidQuest && isPaidStage && hasReleasedDiet && (
                            <div className="space-y-1">
                              <p className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-[11px] font-semibold text-[#03422A]">
                                <ShieldCheck className="w-3 h-3 shrink-0" />
                                <span>Dieta pronta (Completa + Resumida)</span>
                              </p>
                              {dietSentAt && (
                                <p className="text-[11px] font-medium text-emerald-800">
                                  Enviada no WhatsApp em {formatDateTimePt(dietSentAt)}
                                </p>
                              )}
                            </div>
                          )}
                          {!isPendingPaidQuest && isPaidStage && isAwaitingClinicalReview && (
                            <p className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[11px] font-semibold text-amber-950">
                              <Lock className="w-3 h-3 shrink-0" />
                              <span>Dieta bloqueada · Aguardando Fila Clínica</span>
                            </p>
                          )}
                          {lead.stage === 'quiz_em_andamento' && lead.lastFreeStep && (
                            <p className="inline-block px-2 py-0.5 rounded bg-orange-100 border border-orange-200 text-[11px] font-medium text-orange-900">
                              Parou na etapa {lead.lastFreeStep}/14
                              {lead.lastFreeStepLabel ? ` · ${lead.lastFreeStepLabel}` : ''}
                            </p>
                          )}
                          {lead.orderId && (
                            <p className="text-[11px] font-mono text-stone-500 tabular-nums">
                              {lead.orderId}
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {/* CASO 1: CLIENTE PAGO COM DIETA PRONTA E LIBERADA (ENVIO WHATSAPP + 2 PDFS) */}
                            {!isPendingPaidQuest && isPaidStage && hasReleasedDiet && matchedAsm && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleTriggerDietWhatsappAndDownload(lead, matchedAsm)
                                  }
                                  title="Baixa automaticamente a Dieta Completa + Dieta Resumida e abre o WhatsApp com a mensagem de boas-vindas pronta"
                                  className={`px-2.5 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1 whitespace-nowrap ${
                                    confirmResendKey === `diet_${lead.id}`
                                      ? 'bg-amber-600 hover:bg-amber-700 text-white'
                                      : dietSentAt
                                        ? 'border border-[#03422A] bg-emerald-50 hover:bg-emerald-100 text-[#03422A]'
                                        : 'bg-[#03422A] hover:bg-[#02311F] text-white'
                                  }`}
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>
                                    {confirmResendKey === `diet_${lead.id}`
                                      ? 'Já enviada — Confirmar reenvio?'
                                      : dietSentAt
                                        ? 'Reenviar Dieta (WhatsApp + 2 PDFs)'
                                        : 'WhatsApp + 2 PDFs (Enviar Dieta)'}
                                  </span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => exportAssessmentPlanPdf(matchedAsm)}
                                  title="Baixar somente o PDF da Dieta Completa"
                                  className="px-2.5 py-1.5 rounded-lg border border-[#03422A] bg-white hover:bg-[#03422A]/5 text-[#03422A] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Dieta Completa</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => exportOnePageFridgePdf(matchedAsm)}
                                  title="Baixar somente o PDF da Dieta Resumida (1 página)"
                                  className="px-2.5 py-1.5 rounded-lg border border-[#73AF04] bg-white hover:bg-[#73AF04]/10 text-[#03422A] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Dieta Resumida</span>
                                </button>

                                {onOpenAssessment && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenAssessment(matchedAsm.id, 'edit')}
                                    title="Cancelar esta dieta, corrigir alergias/intolerâncias ou dados errados e gerar uma nova dieta"
                                    className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    <span>Editar / Refazer Dieta</span>
                                  </button>
                                )}
                              </>
                            )}

                            {/* CASO 1B: CLIENTE PAGO AGUARDANDO APROVAÇÃO NA FILA CLÍNICA (ENVIO BLOQUEADO POR SEGURANÇA) */}
                            {!isPendingPaidQuest &&
                              isPaidStage &&
                              isAwaitingClinicalReview &&
                              matchedAsm &&
                              onOpenAssessment && (
                                <button
                                  type="button"
                                  onClick={() => onOpenAssessment(matchedAsm.id)}
                                  title="Trava clínica: revise e aprove o prontuário na Fila Clínica para liberar o envio da dieta"
                                  className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>Aprovar Dieta na Fila Clínica</span>
                                </button>
                              )}

                            {/* CASO 2: CLIENTE PAGO OU CORTESIA QUE AINDA NÃO PREENCHEU O QUESTIONÁRIO */}
                            {isPendingPaidQuest && lead.resumePaidUrl && (
                              <>
                                {lead.isManualGrant && onResumeManualOrder && (
                                  <button
                                    type="button"
                                    onClick={() => void onResumeManualOrder(lead)}
                                    title="Abrir o questionário agora aqui na sua tela para você preencher para este cliente"
                                    className="px-2.5 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <PlayCircle className="w-3.5 h-3.5" />
                                    <span>Preencher Agora</span>
                                  </button>
                                )}

                                {!lead.isManualGrant && !wait30.unlocked ? (
                                  <span
                                    title="Trava de segurança: aguarde 30 minutos após o pagamento para evitar enviar cobrança enquanto o cliente ainda está preenchendo"
                                    className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-not-allowed"
                                  >
                                    <Clock className="w-3.5 h-3.5" />
                                    <span>Aguardar {wait30.remainingMin} min (trava 30m)</span>
                                  </span>
                                ) : (
                                  <>
                                    {hasValidWa && (
                                      <button
                                        type="button"
                                        disabled={waBusyLeadId === lead.id}
                                        onClick={() => void handleTriggerPaidReminderWhatsapp(lead)}
                                        title={
                                          lead.isCourtesy
                                            ? 'Abre o WhatsApp com mensagem de acesso especial liberado e o link do questionário'
                                            : 'Valida a trava no servidor e abre o WhatsApp com a mensagem oficial e link para preencher o questionário'
                                        }
                                        className={`px-2.5 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50 ${
                                          confirmResendKey === `wa_rem_${lead.id}`
                                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                            : lead.paidReminderSentAt
                                              ? 'border border-amber-500 bg-amber-50 hover:bg-amber-100 text-amber-950'
                                              : lead.isManualGrant
                                                ? 'bg-teal-700 hover:bg-teal-800 text-white'
                                                : 'bg-amber-600 hover:bg-amber-700 text-white'
                                        }`}
                                      >
                                        <MessageCircle className="w-3.5 h-3.5" />
                                        <span>
                                          {waBusyLeadId === lead.id
                                            ? 'Validando...'
                                            : confirmResendKey === `wa_rem_${lead.id}`
                                              ? 'Já enviado — Confirmar reenvio?'
                                              : lead.isManualGrant
                                                ? 'WhatsApp (Enviar Link)'
                                                : lead.paidReminderSentAt
                                                  ? 'Reenviar WhatsApp (Link)'
                                                  : 'WhatsApp Lembrete (Link)'}
                                        </span>
                                        <ExternalLink className="w-3 h-3" />
                                      </button>
                                    )}
                                    {adminToken && lead.email && !lead.isManualGrant && (
                                      <button
                                        type="button"
                                        disabled={recoveryEmailBusyId === lead.id}
                                        onClick={() =>
                                          void handleSendRecoveryEmail(
                                            lead,
                                            'paid_resume',
                                            confirmResendKey === `email_${lead.id}`
                                          )
                                        }
                                        title="Envia por e-mail a mensagem oficial com o link para preencher o questionário pago"
                                        className="px-2.5 py-1.5 rounded-lg border border-amber-500 bg-white hover:bg-amber-50 disabled:opacity-50 text-amber-900 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                      >
                                        {recoveryEmailSentId === lead.id ? (
                                          <>
                                            <Check className="w-3.5 h-3.5 text-[#03422A]" />
                                            <span>E-mail enviado!</span>
                                          </>
                                        ) : (
                                          <>
                                            <Mail className="w-3.5 h-3.5" />
                                            <span>
                                              {recoveryEmailBusyId === lead.id
                                                ? 'Enviando...'
                                                : confirmResendKey === `email_${lead.id}`
                                                  ? 'Confirmar reenvio E-mail?'
                                                  : lead.paidReminderSentAt
                                                    ? 'Reenviar E-mail'
                                                    : 'E-mail Lembrete'}
                                            </span>
                                          </>
                                        )}
                                      </button>
                                    )}
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyEmail(`${lead.id}_resume`, lead.resumePaidUrl || '')
                                  }
                                  className="px-2.5 py-1.5 rounded-lg border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  {copiedId === `${lead.id}_resume` ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#03422A]" />
                                      <span>Link copiado</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copiar link</span>
                                    </>
                                  )}
                                </button>
                                {lead.isManualGrant && onCancelManualGrant && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (confirmResendKey !== `cancel_${lead.id}`) {
                                        setConfirmResendKey(`cancel_${lead.id}`);
                                        return;
                                      }
                                      setConfirmResendKey(null);
                                      void onCancelManualGrant(lead);
                                    }}
                                    title="Cancela esta liberação manual/cortesia e volta o cadastro para Lead Grátis"
                                    className={`px-2.5 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1 whitespace-nowrap ${
                                      confirmResendKey === `cancel_${lead.id}`
                                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                        : 'border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>
                                      {confirmResendKey === `cancel_${lead.id}`
                                        ? 'Confirmar cancelamento?'
                                        : 'Cancelar Liberação'}
                                    </span>
                                  </button>
                                )}
                              </>
                            )}

                            {/* CASO 3: LEAD NÃO PAGO (QUIZ EM ANDAMENTO / GRÁTIS / CHECKOUT PENDENTE) */}
                            {!isPaidStage && (
                              <>
                                {lead.stage === 'quiz_em_andamento' && (
                                  <>
                                    {hasValidWa && (
                                      <a
                                        href={
                                          buildWhatsappUrlFromMessage(
                                            effectiveWhatsapp,
                                            buildFreeDropoffWhatsappMessage(lead)
                                          ) || '#'
                                        }
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title="Chama no WhatsApp para ajudar esta pessoa que parou no meio do questionário gratuito"
                                        className="px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                      >
                                        <MessageCircle className="w-3.5 h-3.5" />
                                        <span>Resgatar no WhatsApp</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                    {adminToken && lead.email && (
                                      <button
                                        type="button"
                                        disabled={recoveryEmailBusyId === lead.id}
                                        onClick={() => void handleSendRecoveryEmail(lead, 'free_dropoff')}
                                        title="Envia um e-mail convidando a concluir a avaliação gratuita e baixar o PDF"
                                        className="px-2.5 py-1.5 rounded-lg border border-orange-400 bg-orange-50 hover:bg-orange-100 disabled:opacity-50 text-orange-950 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                      >
                                        {recoveryEmailSentId === lead.id ? (
                                          <>
                                            <Check className="w-3.5 h-3.5 text-[#03422A]" />
                                            <span>E-mail enviado!</span>
                                          </>
                                        ) : (
                                          <>
                                            <Mail className="w-3.5 h-3.5" />
                                            <span>
                                              {recoveryEmailBusyId === lead.id
                                                ? 'Enviando...'
                                                : 'E-mail Resgate'}
                                            </span>
                                          </>
                                        )}
                                      </button>
                                    )}
                                  </>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleDownloadLeadFreePdf(lead)}
                                  title="Baixar o PDF da avaliação gratuita desta pessoa"
                                  className="px-2.5 py-1.5 rounded-lg border border-[#03422A] bg-white hover:bg-[#03422A]/5 text-[#03422A] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Aval. Grátis (PDF)</span>
                                </button>

                                {hasValidWa && (
                                  <button
                                    type="button"
                                    disabled={waBusyLeadId === lead.id}
                                    onClick={() => void handleTriggerWhatsappWithPaymentLink(lead)}
                                    title="Gera o link de pagamento vinculado a este cliente e abre o WhatsApp com o resumo da avaliação e o link de compra"
                                    className="px-2.5 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    <span>
                                      {waBusyLeadId === lead.id ? 'Gerando link...' : 'WhatsApp + Link'}
                                    </span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                )}

                                {onGrantLeadAccess && (
                                  <button
                                    type="button"
                                    onClick={() => void onGrantLeadAccess(lead, true)}
                                    title="Dar baixa como cortesia e abrir o questionário completo para preencher para este cliente"
                                    className="px-2.5 py-1.5 rounded-lg bg-[#73AF04] hover:bg-[#5E9103] text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <PlayCircle className="w-3.5 h-3.5" />
                                    <span>Liberar Dieta</span>
                                  </button>
                                )}
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() =>
                                setExpandedLeadId(isExpanded ? null : lead.id)
                              }
                              className={`px-2.5 py-1.5 rounded-lg border font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                                isExpanded
                                  ? 'border-[#03422A] bg-[#03422A]/10 text-[#03422A]'
                                  : 'border-stone-200 hover:bg-stone-100 text-stone-700'
                              }`}
                            >
                              <ClipboardList className="w-3.5 h-3.5" />
                              <span>Ver Respostas</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleCopyEmail(lead.id, lead.email)}
                              className="px-2.5 py-1.5 rounded-lg border border-stone-200 hover:bg-stone-100 text-stone-700 font-medium inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              {copiedId === lead.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#03422A]" />
                                  <span>Copiado</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copiar e-mail</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {dietReady && matchedAsm && (
                        <tr className="bg-emerald-50/90">
                          <td colSpan={5} className="px-4 py-3">
                            <div className="space-y-2 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-semibold text-[#03422A]">
                                  Os 2 PDFs foram baixados (Dieta Completa + Dieta Resumida) · Basta anexar na conversa do WhatsApp!
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {dietReady.waUrl && (
                                    <a
                                      href={dietReady.waUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-3.5 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                      <span>
                                        Abrir WhatsApp de {lead.memberName.trim().split(/\s+/)[0]}
                                      </span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => exportAssessmentPlanPdf(matchedAsm)}
                                    className="px-2.5 py-1.5 rounded-lg border border-[#03422A] bg-white hover:bg-[#03422A]/5 text-[#03422A] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Baixar Dieta Completa</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => exportOnePageFridgePdf(matchedAsm)}
                                    className="px-2.5 py-1.5 rounded-lg border border-[#73AF04] bg-white hover:bg-[#73AF04]/10 text-[#03422A] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Baixar Dieta Resumida</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyEmail(`${lead.id}_diet_msg`, dietReady.message)
                                    }
                                    className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    {copiedId === `${lead.id}_diet_msg` ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-[#03422A]" />
                                        <span>Mensagem copiada</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>Copiar mensagem</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                              <p className="p-2.5 rounded-lg bg-white border border-emerald-200 text-stone-700 leading-relaxed whitespace-pre-line break-words">
                                {dietReady.message}
                              </p>
                            </div>
                          </td>
                        </tr>
                      )}

                      {(waReady || waError) && (
                        <tr className="bg-emerald-50/70">
                          <td colSpan={5} className="px-4 py-3">
                            {waError ? (
                              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>{waError}</span>
                              </p>
                            ) : waReady ? (
                              <div className="space-y-2 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="font-semibold text-[#03422A]">
                                    Link vinculado pronto ({waReady.orderId}) · Clique abaixo para abrir a conversa no WhatsApp
                                  </p>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {waReady.waUrl && (
                                      <a
                                        href={waReady.waUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-3.5 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                                      >
                                        <MessageCircle className="w-3.5 h-3.5" />
                                        <span>Abrir WhatsApp de {lead.memberName.trim().split(/\s+/)[0]}</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleDownloadLeadFreePdf(lead)}
                                      className="px-2.5 py-1.5 rounded-lg border border-[#03422A] bg-white hover:bg-[#03422A]/5 text-[#03422A] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span>Baixar PDF Grátis (anexar)</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyEmail(`${lead.id}_msg`, waReady.message)}
                                      className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      {copiedId === `${lead.id}_msg` ? (
                                        <>
                                          <Check className="w-3.5 h-3.5 text-[#03422A]" />
                                          <span>Mensagem copiada</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3.5 h-3.5" />
                                          <span>Copiar mensagem</span>
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCopyEmail(`${lead.id}_link`, waReady.paymentUrl)}
                                      className="px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                                    >
                                      {copiedId === `${lead.id}_link` ? (
                                        <>
                                          <Check className="w-3.5 h-3.5 text-[#03422A]" />
                                          <span>Link copiado</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3.5 h-3.5" />
                                          <span>Copiar link de pagamento</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>
                                <p className="p-2.5 rounded-lg bg-white border border-emerald-200 text-stone-700 leading-relaxed whitespace-pre-line break-words">
                                  {waReady.message}
                                </p>
                                <p className="text-[11px] text-stone-500">
                                  Dica: se quiser também enviar o PDF da avaliação gratuita em anexo no WhatsApp, clique em "Baixar PDF Grátis (anexar)" acima. Assim que o cliente concluir o pagamento pelo link, ele entra automaticamente na continuação da avaliação completa.
                                </p>
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      )}

                      {isExpanded && (
                        <tr className="bg-[#F9F8F4]">
                          <td colSpan={5} className="px-4 py-4">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                              <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h4 className="font-serif font-semibold text-sm text-stone-900">
                                    Respostas da Avaliação Gratuita
                                  </h4>
                                  <button
                                    type="button"
                                    onClick={() => handleDownloadLeadFreePdf(lead)}
                                    className="px-2.5 py-1 rounded-lg border border-[#03422A] bg-white hover:bg-[#03422A]/5 text-[#03422A] font-semibold inline-flex items-center gap-1 text-[11px]"
                                  >
                                    <Download className="w-3 h-3" />
                                    <span>Baixar PDF Grátis</span>
                                  </button>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-stone-700 tabular-nums">
                                  <p>
                                    <strong>Sexo:</strong>{' '}
                                    {lead.sex === 'masculino' ? 'Masculino' : 'Feminino'}
                                  </p>
                                  <p>
                                    <strong>Idade:</strong> {lead.age > 0 ? `${lead.age} anos` : '—'}
                                  </p>
                                  <p>
                                    <strong>Altura:</strong>{' '}
                                    {lead.heightCm > 0 ? `${lead.heightCm} cm` : '—'}
                                  </p>
                                  <p>
                                    <strong>Peso → Meta:</strong>{' '}
                                    {lead.weightKg > 0
                                      ? `${lead.weightKg} kg → ${lead.targetWeightKg} kg`
                                      : '—'}
                                  </p>
                                  <p>
                                    <strong>Cadastrado em:</strong> {formatDateTimePt(lead.createdAt)}
                                  </p>
                                  <p>
                                    <strong>Valor pago:</strong>{' '}
                                    {typeof lead.totalAmountBrl === 'number'
                                      ? lead.totalAmountBrl.toLocaleString('pt-BR', {
                                          style: 'currency',
                                          currency: 'BRL'
                                        })
                                      : 'Ainda gratuito'}
                                  </p>
                                </div>
                                <div className="pt-2 border-t border-stone-200 space-y-1 text-xs">
                                  <p className="text-stone-800">
                                    <strong>Principal dificuldade declarada:</strong> {barrierTitle}
                                  </p>
                                  {barrierInfo?.text && (
                                    <p className="text-stone-500 leading-relaxed">
                                      {barrierInfo.text}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h4 className="font-serif font-semibold text-sm text-stone-900">
                                    Avaliação Clínica Completa (Paga)
                                  </h4>
                                  {matchedAsm && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {hasReleasedDiet && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => exportAssessmentPlanPdf(matchedAsm)}
                                            className="px-2.5 py-1 rounded-lg border border-[#03422A] bg-white hover:bg-[#03422A]/5 text-[#03422A] font-semibold inline-flex items-center gap-1 text-[11px]"
                                          >
                                            <Download className="w-3 h-3" />
                                            <span>Dieta Completa</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => exportOnePageFridgePdf(matchedAsm)}
                                            className="px-2.5 py-1 rounded-lg border border-[#73AF04] bg-white hover:bg-[#73AF04]/10 text-[#03422A] font-semibold inline-flex items-center gap-1 text-[11px]"
                                          >
                                            <Download className="w-3 h-3" />
                                            <span>Dieta Resumida</span>
                                          </button>
                                        </>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => exportAssessmentAnswersPdf(matchedAsm)}
                                        className="px-2.5 py-1 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 font-semibold inline-flex items-center gap-1 text-[11px]"
                                      >
                                        <FileText className="w-3 h-3" />
                                        <span>PDF Respostas</span>
                                      </button>
                                      {onOpenAssessment && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => onOpenAssessment(matchedAsm.id, 'edit')}
                                            className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold inline-flex items-center gap-1 text-[11px]"
                                          >
                                            <Edit3 className="w-3 h-3" />
                                            <span>Cancelar / Editar Dieta</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => onOpenAssessment(matchedAsm.id, 'answers')}
                                            className="px-2.5 py-1 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white font-semibold inline-flex items-center gap-1 text-[11px]"
                                          >
                                            <span>Abrir Prontuário</span>
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  )}
                                </div>

                                {matchedAsm ? (
                                  <div className="space-y-1.5 text-xs text-stone-700">
                                    {matchedAsm.unusualDataFlags &&
                                      matchedAsm.unusualDataFlags.length > 0 && (
                                        <p className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-1.5 font-medium">
                                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                          <span>
                                            Retido para conferência: {matchedAsm.unusualDataFlags.join(' · ')}
                                          </span>
                                        </p>
                                      )}
                                    <p className="tabular-nums">
                                      <strong>Prontuário:</strong> {matchedAsm.id} ·{' '}
                                      {matchedAsm.input.journeyType === 'reassessment'
                                        ? 'Reavaliação'
                                        : '1ª Avaliação'}{' '}
                                      · <strong>Água:</strong> {matchedAsm.input.waterIntakeLiters} L/dia ·{' '}
                                      <strong>Treino:</strong> {matchedAsm.input.exerciseMinutesPerWeek} min/sem
                                    </p>
                                    <p>
                                      <strong>Medicamentos:</strong>{' '}
                                      {matchedAsm.input.medications || 'Nenhum'} ·{' '}
                                      <strong>Alergias:</strong> {matchedAsm.input.allergies || 'Nenhuma'}
                                    </p>
                                    <p>
                                      <strong>Padrão / Pico de fome:</strong>{' '}
                                      {matchedAsm.input.dietaryPreference} · {matchedAsm.input.hungerPeakTime}
                                    </p>
                                    <p>
                                      <strong>Mantém:</strong> {matchedAsm.input.keepFoods || '—'} ·{' '}
                                      <strong>Evita:</strong> {matchedAsm.input.avoidFoods || '—'}
                                    </p>
                                    {matchedAsm.input.reassessmentFeedback && (
                                      <p className="text-[#03422A] pt-1">
                                        <strong>Reavaliação:</strong> Adesão{' '}
                                        {matchedAsm.input.reassessmentFeedback.adherenceScore}/5 · Satisfação{' '}
                                        {matchedAsm.input.reassessmentFeedback.satisfactionScore}/5 · Dificuldade{' '}
                                        {matchedAsm.input.reassessmentFeedback.difficultyScore}/5
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-xs text-stone-500 leading-relaxed">
                                    Este cadastro ainda não concluiu o questionário clínico completo pós-pagamento. Assim que concluir, todas as respostas detalhadas e o PDF do prontuário aparecerão aqui.
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
