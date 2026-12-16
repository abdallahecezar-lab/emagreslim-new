import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Download,
  Droplets,
  FileText,
  Flame,
  Lock,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Tag,
  TrendingDown,
  UserCheck,
  Utensils,
  X
} from 'lucide-react';
import { BARRIER_EXPLANATIONS } from '../shared/catalog';
import {
  computeFreeMappingAnalysis,
  evaluateDataSanityLock,
  UNUSUAL_DATA_LOCK_MESSAGE
} from '../shared/clinicalEngine';
import type { AssessmentInput } from '../shared/types';
import { pushDataLayerEvent } from '../utils/analytics';
import { exportFreeMappingPdf } from '../utils/pdfExport';
import { WaterCupIllustration } from './PortionIllustration';

export interface PendingPaidOrderPayload {
  orderId: string;
  email?: string;
  memberName?: string;
  resumeToken?: string;
  includeChaFit21D: boolean;
  totalAmountBrl: number;
  currentPaidStep?: number;
  paidStepLabel?: string;
  formData?: AssessmentInput | null;
}

interface ExistingFreeLeadPayload {
  leadId: string;
  dateIso: string;
  stage: string;
  profile: {
    memberName: string;
    email: string;
    whatsapp: string;
    sex: 'feminino' | 'masculino';
    age: number;
    heightCm: number;
    weightKg: number;
    targetWeightKg: number;
    primaryBarrier: string;
    waterIntakeLiters: number;
    exerciseMinutesPerWeek: number;
  };
}

function formatShortBrDate(iso?: string): string {
  if (!iso) return 'uma data anterior';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'uma data anterior';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

interface FreeAssessmentInteractiveProps {
  freeMappingStep: number;
  setFreeMappingStep: (step: number) => void;
  formData: AssessmentInput;
  setFormData: React.Dispatch<React.SetStateAction<AssessmentInput>>;
  onCompleteFreeMapping: () => Promise<void>;
  onConfirmReturningProfile?: (profile: AssessmentInput) => Promise<void>;
  onResumePaidOrder?: (order: PendingPaidOrderPayload) => void;
  onOpenClientPortal?: () => void;
  onBackToLanding: () => void;
  isSubmitting: boolean;
}

const PROGRESS_BY_STEP: Record<number, number> = {
  1: 7,
  2: 14,
  3: 21,
  4: 29,
  5: 36,
  6: 43,
  7: 50,
  8: 57,
  9: 64,
  10: 71,
  11: 78,
  12: 86,
  13: 93,
  14: 100
};

const FREE_STEP_LABELS: Record<number, string> = {
  1: 'Início do Perfil',
  2: 'Nome',
  3: 'WhatsApp e E-mail',
  4: 'Data de nascimento',
  5: 'Sexo biológico',
  6: 'Altura',
  7: 'Peso atual',
  8: 'Meta de peso',
  9: 'Rotina diária',
  10: 'Frequência de exercício',
  11: 'Tentativas anteriores',
  12: 'Maior dificuldade',
  13: 'Consumo de água',
  14: 'Segurança clínica'
};

const DIFFICULTY_OPTIONS = [
  {
    label: 'Sinto muita fome',
    barrier: 'fome_noturna_tarde'
  },
  {
    label: 'Como demais ou sinto muita fome à noite',
    barrier: 'fome_noturna_tarde'
  },
  {
    label: 'As dietas ficam restritivas demais',
    barrier: 'restricao_abandono'
  },
  {
    label: 'Minha rotina atrapalha',
    barrier: 'custo_estrutura_preparo'
  },
  {
    label: 'Não consigo me organizar',
    barrier: 'custo_estrutura_preparo'
  },
  {
    label: 'Tenho muita vontade de doces',
    barrier: 'fome_noturna_tarde'
  },
  {
    label: 'Como mais quando estou ansioso(a) ou emotivo(a)',
    barrier: 'restricao_abandono'
  },
  {
    label: 'Desanimo quando não vejo resultado rápido',
    barrier: 'restricao_abandono'
  }
];

const WATER_OPTIONS = [
  { label: 'Menos de 500 mL', liters: 0.4 },
  { label: '500 mL–1 L', liters: 0.75 },
  { label: '1–1,5 L', liters: 1.25 },
  { label: '1,5–2 L', liters: 1.75 },
  { label: '2–3 L', liters: 2.5 },
  { label: 'Mais de 3 L', liters: 3.2 },
  { label: 'Não sei', liters: 1.2 }
];

const SAFETY_OPTIONS = [
  { key: 'nenhuma', label: 'Nenhuma dessas condições' },
  { key: 'doenca_renal', label: 'Doença renal' },
  { key: 'doenca_hepatica', label: 'Doença hepática importante' },
  { key: 'transtorno_alimentar', label: 'Transtorno alimentar atual ou histórico relevante' },
  { key: 'bariatrica', label: 'Cirurgia bariátrica' },
  { key: 'diabetes_tipo_2', label: 'Diabetes com tratamento complexo' },
  { key: 'doenca_cardiaca', label: 'Doença cardíaca importante' },
  { key: 'gravida', label: 'Estou grávida' }
];

function computeAgeFromBirthDate(birthDateStr: string): number | null {
  if (!birthDateStr) return null;
  const parsed = new Date(birthDateStr + 'T00:00:00');
  if (Number.isNaN(parsed.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const m = today.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < parsed.getDate())) {
    age--;
  }
  return age >= 0 && age <= 130 ? age : null;
}

function parseDecimalInput(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function formatWhatsappMask(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export const FreeAssessmentInteractive: React.FC<FreeAssessmentInteractiveProps> = ({
  freeMappingStep,
  setFreeMappingStep,
  formData,
  setFormData,
  onCompleteFreeMapping,
  onConfirmReturningProfile,
  onResumePaidOrder,
  onOpenClientPortal,
  onBackToLanding,
  isSubmitting
}) => {
  const step = Math.min(14, Math.max(1, freeMappingStep));
  const progressPercent = PROGRESS_BY_STEP[step] ?? 100;

  // Tudo começa em branco / sem pré-seleção para que o participante responda do zero
  const [journeyChoice, setJourneyChoice] = useState<'new_profile' | 'reassessment' | null>(null);
  const [returningPhase, setReturningPhase] = useState<'lookup' | 'confirm' | null>(null);
  const [lookupMode, setLookupMode] = useState<'email' | 'phone'>('email');
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupNotFound, setLookupNotFound] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [editingReturningData, setEditingReturningData] = useState(false);
  const [contactCheckBusy, setContactCheckBusy] = useState(false);
  const [existingFreeLead, setExistingFreeLead] = useState<ExistingFreeLeadPayload | null>(null);
  const [foundPendingPaidOrder, setFoundPendingPaidOrder] = useState<PendingPaidOrderPayload | null>(
    null
  );
  const [foundProfile, setFoundProfile] = useState<{
    memberName: string;
    email: string;
    whatsapp: string;
    sex: 'feminino' | 'masculino';
    age: number;
    heightCm: number;
    weightKg: number;
    targetWeightKg: number;
    primaryBarrier: string;
    waterIntakeLiters: number;
    exerciseMinutesPerWeek: number;
    hasPaidPlan: boolean;
  } | null>(null);

  const [nameStr, setNameStr] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [calculatedAge, setCalculatedAge] = useState<number | null>(null);
  const [sexChoice, setSexChoice] = useState<'feminino' | 'masculino' | null>(null);
  const [heightStr, setHeightStr] = useState('');
  const [weightStr, setWeightStr] = useState('');
  const [targetWeightStr, setTargetWeightStr] = useState('');
  const [routineChoice, setRoutineChoice] = useState<string | null>(null);
  const [exerciseChoice, setExerciseChoice] = useState<string | null>(null);
  const [attemptsChoice, setAttemptsChoice] = useState<string | null>(null);
  const [difficultyChoice, setDifficultyChoice] = useState<string | null>(null);
  const [waterChoice, setWaterChoice] = useState<string | null>(null);
  const [safetyChoices, setSafetyChoices] = useState<string[]>([]);
  const [whatsappStr, setWhatsappStr] = useState('');
  const [emailStr, setEmailStr] = useState('');

  const [stepError, setStepError] = useState<string | null>(null);
  const [showPregnancyIneligible, setShowPregnancyIneligible] = useState(false);
  const [unusualDataState, setUnusualDataState] = useState<{
    returnStep: number;
    reasons: string[];
  } | null>(null);
  const [contactConfirmWhatsapp, setContactConfirmWhatsapp] = useState('');
  const [contactConfirmSending, setContactConfirmSending] = useState(false);
  const [contactConfirmDone, setContactConfirmDone] = useState(false);
  const [contactConfirmError, setContactConfirmError] = useState<string | null>(null);

  const handleLookupReturningProfile = async () => {
    const clean = lookupQuery.trim();
    if (lookupMode === 'email' && (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean))) {
      setLookupError('Digite um endereço de e-mail válido.');
      return;
    }
    if (lookupMode === 'phone' && clean.replace(/\D/g, '').length < 10) {
      setLookupError('Digite seu celular/WhatsApp com DDD (ex.: (11) 99999-9999).');
      return;
    }
    setLookupBusy(true);
    setLookupError(null);
    setLookupNotFound(false);
    try {
      const res = await fetch('/api/free-mapping/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: lookupMode, query: clean })
      });
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data.error || 'Não foi possível consultar seu cadastro agora.');
        return;
      }
      if (!data.found || !data.profile) {
        setLookupNotFound(true);
        return;
      }
      setFoundPendingPaidOrder(data.pendingPaidOrder || null);
      setFoundProfile(data.profile);
      setEditingReturningData(false);
      setReturningPhase('confirm');
    } catch {
      setLookupError('Erro de conexão ao consultar seu cadastro. Tente novamente.');
    } finally {
      setLookupBusy(false);
    }
  };

  const handleProceedConfirmedReturningProfile = async () => {
    if (!foundProfile) return;
    const merged: AssessmentInput = {
      ...formData,
      journeyType: 'reassessment',
      memberName: foundProfile.memberName.trim() || formData.memberName,
      email: foundProfile.email.trim(),
      whatsapp: foundProfile.whatsapp.trim(),
      sex: foundProfile.sex,
      age: Number(foundProfile.age) || 34,
      heightCm: Number(foundProfile.heightCm) || 165,
      weightKg: Number(foundProfile.weightKg) || 75,
      targetWeightKg: Number(foundProfile.targetWeightKg) || 68,
      freePrimaryBarrier: foundProfile.primaryBarrier || 'fome_noturna_tarde',
      waterIntakeLiters: Number(foundProfile.waterIntakeLiters) || 1.5,
      exerciseMinutesPerWeek: Number(foundProfile.exerciseMinutesPerWeek) || 90
    };
    setFormData(merged);
    if (onConfirmReturningProfile) {
      await onConfirmReturningProfile(merged);
    } else {
      await onCompleteFreeMapping();
    }
  };

  const trackedStepsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (trackedStepsRef.current.has(step)) return;
    trackedStepsRef.current.add(step);
    pushDataLayerEvent('free_mapping_step', {
      step_number: step,
      step_key: `step_${String(step).padStart(2, '0')}`,
      total_steps: 14,
      progress_percent: progressPercent,
      funnel_stage: step <= 4 ? 'inicio_quiz' : step <= 10 ? 'meio_quiz' : 'final_quiz'
    });
  }, [step, progressPercent]);

  const syncFreeProgressToServer = async (
    nextStep: number,
    overrides?: {
      memberName?: string;
      email?: string;
      whatsapp?: string;
      partialData?: Partial<AssessmentInput>;
      forceNewFreeAssessment?: boolean;
    }
  ): Promise<{
    pendingPaidOrder: PendingPaidOrderPayload | null;
    existingFreeLead: ExistingFreeLeadPayload | null;
  }> => {
    const emailToSend = (overrides?.email ?? emailStr ?? formData.email).trim();
    const whatsappToSend = (overrides?.whatsapp ?? whatsappStr ?? formData.whatsapp).trim();
    const nameToSend = (overrides?.memberName ?? nameStr ?? formData.memberName).trim();
    const hasContact =
      emailToSend.includes('@') || whatsappToSend.replace(/\D/g, '').length >= 10;
    if (!hasContact) return { pendingPaidOrder: null, existingFreeLead: null };

    try {
      const res = await fetch('/api/free-mapping/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberName: nameToSend,
          email: emailToSend,
          whatsapp: whatsappToSend,
          stepNumber: nextStep,
          stepLabel: FREE_STEP_LABELS[nextStep] || `Etapa ${nextStep}/14`,
          forceNewFreeAssessment: Boolean(overrides?.forceNewFreeAssessment),
          partialData: {
            sex: overrides?.partialData?.sex ?? formData.sex,
            age: overrides?.partialData?.age ?? formData.age,
            heightCm: overrides?.partialData?.heightCm ?? formData.heightCm,
            weightKg: overrides?.partialData?.weightKg ?? formData.weightKg,
            targetWeightKg: overrides?.partialData?.targetWeightKg ?? formData.targetWeightKg,
            freePrimaryBarrier:
              overrides?.partialData?.freePrimaryBarrier ?? formData.freePrimaryBarrier
          }
        })
      });
      if (!res.ok) return { pendingPaidOrder: null, existingFreeLead: null };
      const data = (await res.json()) as {
        pendingPaidOrder?: PendingPaidOrderPayload | null;
        existingFreeLead?: ExistingFreeLeadPayload | null;
      };
      return {
        pendingPaidOrder: data.pendingPaidOrder || null,
        existingFreeLead: data.existingFreeLead || null
      };
    } catch {
      return { pendingPaidOrder: null, existingFreeLead: null };
    }
  };

  const goToStep = (nextStep: number, partialOverride?: Partial<AssessmentInput>) => {
    setStepError(null);
    if (nextStep >= 4) {
      void syncFreeProgressToServer(nextStep, {
        partialData: partialOverride,
        forceNewFreeAssessment: true
      });
    }
    setFreeMappingStep(nextStep);
  };

  const handleStep3ContactContinue = async () => {
    const whatsappDigits = whatsappStr.replace(/\D/g, '');
    if (whatsappDigits.length < 10) {
      setStepError('Informe seu WhatsApp com DDD (ex.: (11) 99999-9999).');
      return;
    }
    const cleanEmail = emailStr.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setStepError('Informe um endereço de e-mail válido para continuar.');
      return;
    }

    setStepError(null);
    setFormData(prev => ({
      ...prev,
      memberName: nameStr.trim() || prev.memberName,
      whatsapp: whatsappStr,
      email: cleanEmail
    }));

    setContactCheckBusy(true);
    try {
      const result = await syncFreeProgressToServer(3, {
        memberName: nameStr.trim() || formData.memberName,
        email: cleanEmail,
        whatsapp: whatsappStr
      });
      if (result.pendingPaidOrder && onResumePaidOrder) {
        onResumePaidOrder(result.pendingPaidOrder);
        return;
      }
      if (result.existingFreeLead) {
        setExistingFreeLead(result.existingFreeLead);
        return;
      }
    } finally {
      setContactCheckBusy(false);
    }

    setFreeMappingStep(4);
  };

  const handleOpenPreviousFreeAssessment = async () => {
    if (!existingFreeLead) return;
    const p = existingFreeLead.profile;
    const merged: AssessmentInput = {
      ...formData,
      journeyType: 'new_profile',
      memberName: p.memberName || nameStr.trim() || formData.memberName,
      email: p.email || emailStr.trim() || formData.email,
      whatsapp: p.whatsapp || whatsappStr || formData.whatsapp,
      sex: p.sex,
      age: Number(p.age) || 34,
      heightCm: Number(p.heightCm) || 165,
      weightKg: Number(p.weightKg) || 75,
      targetWeightKg: Number(p.targetWeightKg) || 68,
      freePrimaryBarrier: p.primaryBarrier || 'fome_noturna_tarde',
      waterIntakeLiters: Number(p.waterIntakeLiters) || 1.5,
      exerciseMinutesPerWeek: Number(p.exerciseMinutesPerWeek) || 90
    };
    setFormData(merged);
    setExistingFreeLead(null);
    if (onConfirmReturningProfile) {
      await onConfirmReturningProfile(merged);
    } else {
      await onCompleteFreeMapping();
    }
  };

  const handleStartFreshFreeAssessment = async () => {
    setExistingFreeLead(null);
    setContactCheckBusy(true);
    try {
      await syncFreeProgressToServer(4, {
        memberName: nameStr.trim() || formData.memberName,
        email: emailStr.trim(),
        whatsapp: whatsappStr,
        forceNewFreeAssessment: true
      });
    } finally {
      setContactCheckBusy(false);
    }
    setFreeMappingStep(4);
  };

  const toggleSafetyChoice = (key: string) => {
    setStepError(null);
    setSafetyChoices(prev => {
      if (key === 'nenhuma') return ['nenhuma'];
      const withoutNone = prev.filter(k => k !== 'nenhuma');
      const exists = withoutNone.includes(key);
      return exists ? withoutNone.filter(k => k !== key) : [...withoutNone, key];
    });
  };

  const applySafetyAndSubmit = async () => {
    if (safetyChoices.length === 0) {
      setStepError('Selecione ao menos uma opção (ou "Nenhuma dessas condições") para continuar.');
      return;
    }

    const isPregnant = safetyChoices.includes('gravida');
    const isBariatric = safetyChoices.includes('bariatrica');
    const hasEatingHistory = safetyChoices.includes('transtorno_alimentar');
    const mappedConditions = safetyChoices.filter(
      k => !['nenhuma', 'gravida', 'bariatrica', 'transtorno_alimentar'].includes(k)
    );

    setFormData(prev => ({
      ...prev,
      pregnantOrBreastfeeding: isPregnant,
      bariatricHistory: isBariatric,
      lossOfControlFrequency: hasEatingHistory ? 'semanal_com_sofrimento' : 'nunca_raramente',
      healthConditions: mappedConditions.length > 0 ? mappedConditions : ['nenhuma']
    }));

    if (isPregnant) {
      setStepError(null);
      setShowPregnancyIneligible(true);
      return;
    }

    setShowPregnancyIneligible(false);

    const sanity = evaluateDataSanityLock({
      memberName: nameStr.trim() || formData.memberName,
      whatsapp: whatsappStr || formData.whatsapp,
      age: formData.age,
      heightCm: formData.heightCm,
      weightKg: formData.weightKg,
      targetWeightKg: formData.targetWeightKg
    });
    if (sanity.blocked) {
      setContactConfirmDone(false);
      setContactConfirmError(null);
      setContactConfirmWhatsapp(whatsappStr || formData.whatsapp || '');
      setUnusualDataState({ returnStep: 8, reasons: sanity.reasons });
      return;
    }

    setStepError(null);
    await onCompleteFreeMapping();
  };

  const handleRequestTeamVerification = async () => {
    const phoneToUse = (contactConfirmWhatsapp || whatsappStr).trim();
    const fallbackName = nameStr.trim() || formData.memberName || 'Visitante';
    if (phoneToUse.replace(/\D/g, '').length < 10) {
      setContactConfirmError('Informe um WhatsApp com DDD válido para nossa equipe confirmar com você.');
      return;
    }
    setContactConfirmError(null);
    setContactConfirmSending(true);
    try {
      const res = await fetch('/api/unusual-data-contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberName: fallbackName,
          whatsapp: phoneToUse,
          reasons: unusualDataState?.reasons || []
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setContactConfirmError(data.error || 'Não foi possível registrar seu contato.');
        return;
      }
      setContactConfirmDone(true);
    } catch {
      setContactConfirmError('Erro de conexão ao registrar pedido de confirmação.');
    } finally {
      setContactConfirmSending(false);
    }
  };

  if (unusualDataState) {
    return (
      <section className="max-w-2xl mx-auto bg-white border border-stone-200 rounded-2xl p-8 sm:p-10 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-amber-800 text-xs font-semibold">
            <ShieldAlert className="w-4 h-4" />
            <span>Trava de Segurança · Verificação de Dados</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
            Seus dados apresentam algumas características incomuns
          </h2>
          <p className="text-sm text-stone-700 leading-relaxed">
            {UNUSUAL_DATA_LOCK_MESSAGE}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs text-amber-950">
          <p className="font-semibold">O que identificamos para conferência:</p>
          <ul className="list-disc pl-5 space-y-1 leading-relaxed">
            {unusualDataState.reasons.map((reason, idx) => (
              <li key={idx}>{reason}</li>
            ))}
          </ul>
        </div>

        <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 text-xs text-stone-700 leading-relaxed">
          Por segurança clínica, <strong>nenhuma estimativa gratuita, cálculo calórico ou PDF foi gerado</strong> com esses valores. Caso tenha ocorrido algum erro de digitação, você pode voltar e corrigir agora mesmo.
        </div>

        <div className="p-4 rounded-xl border border-stone-200 space-y-3">
          <p className="text-xs font-semibold text-stone-900">
            Se esses dados estiverem realmente corretos, deixe seu WhatsApp para nossa equipe confirmar:
          </p>
          {contactConfirmDone ? (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Contato registrado! Nossa equipe técnica entrará em contato pelo WhatsApp informado para confirmar suas medidas com segurança.
              </span>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="tel"
                inputMode="tel"
                value={contactConfirmWhatsapp}
                onChange={e => {
                  setContactConfirmError(null);
                  setContactConfirmWhatsapp(formatWhatsappMask(e.target.value));
                }}
                placeholder="(11) 99999-9999"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs tabular-nums text-stone-900 focus:outline-none focus:border-[#03422A]"
              />
              <button
                type="button"
                disabled={contactConfirmSending}
                onClick={handleRequestTeamVerification}
                className="px-4 py-2.5 rounded-xl border border-[#03422A] text-[#03422A] hover:bg-[#03422A]/5 text-xs font-semibold disabled:opacity-60"
              >
                {contactConfirmSending ? 'Enviando...' : 'Solicitar confirmação da equipe'}
              </button>
            </div>
          )}
          {contactConfirmError && (
            <p className="text-xs text-rose-700 font-medium">{contactConfirmError}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-200">
          <button
            type="button"
            onClick={() => {
              const target = unusualDataState.returnStep;
              setUnusualDataState(null);
              goToStep(target);
            }}
            className="px-5 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
          >
            Revisar e corrigir dados
          </button>
          <button
            type="button"
            onClick={() => {
              setUnusualDataState(null);
              onBackToLanding();
            }}
            className="px-4 py-2.5 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            Voltar à página inicial
          </button>
        </div>
      </section>
    );
  }

  if (showPregnancyIneligible) {
    return (
      <section className="max-w-2xl mx-auto bg-white border border-stone-200 rounded-xl p-8 sm:p-10 space-y-6">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-rose-800 text-xs font-semibold">
            <ShieldAlert className="w-4 h-4" />
            <span>Critério de Segurança Gestacional</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
            O EmagreSLIM não é indicado para você neste momento
          </h2>
          <p className="text-sm text-stone-700 leading-relaxed">
            Como você informou estar <strong>grávida</strong>, precisamos ser transparentes: o método EmagreSLIM é estruturado para estratégias de emagrecimento e déficit calórico, o que <strong>não é adequado durante a gestação</strong>.
          </p>
          <p className="text-sm text-stone-600 leading-relaxed">
            Nessa fase, as necessidades nutricionais são específicas para o desenvolvimento saudável do bebê e da gestante e devem ser conduzidas exclusivamente em consulta presencial junto ao seu pré-natal e obstetra.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
          Não avançaremos com oferta paga nem geração de plano de emagrecimento para gestantes. Se marcou esta opção por engano, você pode voltar e corrigir sua resposta abaixo.
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-stone-200">
          <button
            type="button"
            onClick={() => {
              setShowPregnancyIneligible(false);
              goToStep(14);
            }}
            className="px-4 py-2.5 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            Corrigir resposta anterior
          </button>
          <button
            type="button"
            onClick={onBackToLanding}
            className="px-5 py-2.5 rounded-lg bg-[#03422A] text-white text-xs font-semibold hover:bg-[#02311F]"
          >
            Voltar à página inicial
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-2xl mx-auto space-y-5">
      {/* Barra superior limpa */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-stone-600 tabular-nums">
          <span>Construindo seu Perfil Nutricional</span>
          <span className="font-semibold text-stone-800">{progressPercent}%</span>
        </div>
        <div className="w-full h-1.5 bg-stone-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-linear-to-r from-[#03422A] to-[#73AF04] transition-all duration-200"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Card central focado — 1 pergunta por etapa, zero pré-seleção */}
      <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 shadow-xs space-y-6">
        {/* ETAPA 1 — 7% */}
        {step === 1 && returningPhase === null && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Antes de começar</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                É sua primeira vez no EmagreSLIM?
              </h2>
              <p className="text-sm text-stone-600">
                Queremos criar um novo Perfil Nutricional ou recuperar o que você já respondeu.
              </p>
            </div>

            <div className="space-y-3">
              {[
                { key: 'new_profile' as const, label: 'Sim, é minha primeira vez' },
                { key: 'reassessment' as const, label: 'Não, já tenho um Perfil Nutricional' }
              ].map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setJourneyChoice(opt.key);
                    setFormData(prev => ({ ...prev, journeyType: opt.key }));
                  }}
                  className={`w-full p-4 rounded-xl border text-left text-sm font-medium transition-colors ${
                    journeyChoice === opt.key
                      ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                      : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={onBackToLanding}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!journeyChoice) {
                    setStepError('Escolha uma das opções acima para continuar.');
                    return;
                  }
                  if (journeyChoice === 'reassessment') {
                    setLookupError(null);
                    setLookupNotFound(false);
                    setReturningPhase('lookup');
                    return;
                  }
                  goToStep(2);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* RECUPERAÇÃO DE PERFIL EXISTENTE — BUSCA POR E-MAIL OU CELULAR */}
        {step === 1 && returningPhase === 'lookup' && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Recuperar cadastro</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Informe seu e-mail para localizar sua avaliação
              </h2>
              <p className="text-sm text-stone-600">
                Assim você não precisa responder tudo de novo. Não lembra o e-mail que usou? Busque pelo número de celular.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 bg-stone-100 rounded-xl border border-stone-200 text-xs">
              <button
                type="button"
                onClick={() => {
                  setLookupMode('email');
                  setLookupQuery('');
                  setLookupError(null);
                  setLookupNotFound(false);
                }}
                className={`py-2 px-3 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  lookupMode === 'email'
                    ? 'bg-white text-[#03422A] shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Buscar por e-mail</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLookupMode('phone');
                  setLookupQuery('');
                  setLookupError(null);
                  setLookupNotFound(false);
                }}
                className={`py-2 px-3 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  lookupMode === 'phone'
                    ? 'bg-white text-[#03422A] shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Buscar por celular</span>
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-stone-700">
                {lookupMode === 'email'
                  ? 'E-mail usado na sua avaliação anterior'
                  : 'Número de celular (WhatsApp com DDD)'}
              </label>
              <input
                type={lookupMode === 'email' ? 'email' : 'tel'}
                value={lookupQuery}
                onChange={e => {
                  const val =
                    lookupMode === 'phone' ? formatWhatsappMask(e.target.value) : e.target.value;
                  setLookupQuery(val);
                  setLookupError(null);
                  setLookupNotFound(false);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleLookupReturningProfile();
                  }
                }}
                placeholder={
                  lookupMode === 'email' ? 'exemplo@email.com' : '(11) 99999-9999'
                }
                className="w-full px-4 py-3 rounded-xl border border-stone-300 text-sm text-stone-900 focus:outline-none focus:border-[#03422A]"
              />
            </div>

            {lookupError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{lookupError}</span>
              </p>
            )}

            {lookupNotFound && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs text-amber-950">
                <p className="font-semibold">
                  Não encontramos nenhuma avaliação com esse{' '}
                  {lookupMode === 'email' ? 'e-mail' : 'número de celular'}.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLookupMode(lookupMode === 'email' ? 'phone' : 'email');
                      setLookupQuery('');
                      setLookupNotFound(false);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100/60"
                  >
                    {lookupMode === 'email'
                      ? 'Tentar pelo número de celular'
                      : 'Tentar pelo e-mail'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setJourneyChoice('new_profile');
                      setFormData(prev => ({ ...prev, journeyType: 'new_profile' }));
                      setReturningPhase(null);
                      goToStep(2);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#03422A] text-white font-semibold hover:bg-[#02311F]"
                  >
                    Fazer nova avaliação do zero
                  </button>
                </div>
              </div>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setReturningPhase(null);
                  setLookupError(null);
                  setLookupNotFound(false);
                }}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={lookupBusy}
                onClick={() => void handleLookupReturningProfile()}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <span>{lookupBusy ? 'Buscando cadastro...' : 'Localizar minha avaliação'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* CONFIRMAÇÃO DAS RESPOSTAS SALVAS -> DIRETO PARA O PDF GRÁTIS */}
        {step === 1 && returningPhase === 'confirm' && foundProfile && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Cadastro localizado!</span>
              </span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Confirme suas respostas abaixo
              </h2>
              <p className="text-sm text-stone-600">
                Se estiver tudo certo, clique em confirmar para ir direto ao seu resultado e PDF gratuito — sem duplicar seu cadastro.
              </p>
            </div>

            {!editingReturningData ? (
              <div className="p-5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-3 text-xs text-stone-700">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
                  <div>
                    <span className="text-[11px] text-stone-500 block">Nome</span>
                    <strong className="text-sm text-stone-900">{foundProfile.memberName}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-stone-500 block">E-mail</span>
                    <strong className="text-stone-900">{foundProfile.email}</strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-stone-500 block">WhatsApp</span>
                    <strong className="text-stone-900">
                      {foundProfile.whatsapp || 'Não informado'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-stone-500 block">Sexo e idade</span>
                    <strong className="text-stone-900">
                      {foundProfile.sex === 'masculino' ? 'Masculino' : 'Feminino'} ·{' '}
                      {foundProfile.age} anos
                    </strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-stone-500 block">Altura</span>
                    <strong className="text-stone-900">{foundProfile.heightCm} cm</strong>
                  </div>
                  <div>
                    <span className="text-[11px] text-stone-500 block">Peso atual → Meta</span>
                    <strong className="text-[#03422A]">
                      {foundProfile.weightKg} kg → {foundProfile.targetWeightKg} kg
                    </strong>
                  </div>
                </div>
                <div className="pt-2.5 border-t border-stone-200">
                  <span className="text-[11px] text-stone-500 block">Principal dificuldade</span>
                  <strong className="text-stone-900">
                    {BARRIER_EXPLANATIONS[foundProfile.primaryBarrier]?.title ||
                      foundProfile.primaryBarrier ||
                      'Organização e constância alimentar'}
                  </strong>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingReturningData(true)}
                    className="text-xs font-semibold text-[#03422A] hover:underline"
                  >
                    Preciso atualizar algum dado (peso, meta ou altura)
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Nome</label>
                    <input
                      type="text"
                      value={foundProfile.memberName}
                      onChange={e =>
                        setFoundProfile(prev =>
                          prev ? { ...prev, memberName: e.target.value } : prev
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">WhatsApp</label>
                    <input
                      type="tel"
                      value={foundProfile.whatsapp}
                      onChange={e =>
                        setFoundProfile(prev =>
                          prev ? { ...prev, whatsapp: formatWhatsappMask(e.target.value) } : prev
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Idade</label>
                    <input
                      type="number"
                      min={18}
                      max={100}
                      value={foundProfile.age}
                      onChange={e =>
                        setFoundProfile(prev =>
                          prev ? { ...prev, age: Number(e.target.value) || prev.age } : prev
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Altura (cm)</label>
                    <input
                      type="number"
                      min={120}
                      max={230}
                      value={foundProfile.heightCm}
                      onChange={e =>
                        setFoundProfile(prev =>
                          prev
                            ? { ...prev, heightCm: Number(e.target.value) || prev.heightCm }
                            : prev
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Peso atual (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={foundProfile.weightKg}
                      onChange={e =>
                        setFoundProfile(prev =>
                          prev
                            ? { ...prev, weightKg: Number(e.target.value) || prev.weightKg }
                            : prev
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Meta de peso (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={foundProfile.targetWeightKg}
                      onChange={e =>
                        setFoundProfile(prev =>
                          prev
                            ? {
                                ...prev,
                                targetWeightKg: Number(e.target.value) || prev.targetWeightKg
                              }
                            : prev
                        )
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white tabular-nums"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingReturningData(false)}
                  className="text-xs font-semibold text-[#03422A] hover:underline"
                >
                  Concluir edição e revisar resumo
                </button>
              </div>
            )}

            {foundPendingPaidOrder && onResumePaidOrder ? (
              <div className="p-4 rounded-xl bg-emerald-50 border-2 border-[#03422A] space-y-3 text-xs text-[#03422A]">
                <div className="space-y-1">
                  <p className="font-bold text-sm flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#73AF04] shrink-0" />
                    <span>
                      Pagamento já confirmado! Pedido #{foundPendingPaidOrder.orderId}
                    </span>
                  </p>
                  <p className="text-stone-700 leading-relaxed">
                    Encontramos sua compra paga aguardando a finalização do questionário completo
                    {foundPendingPaidOrder.currentPaidStep && foundPendingPaidOrder.currentPaidStep > 1
                      ? ` (parou na etapa ${foundPendingPaidOrder.currentPaidStep})`
                      : ''}
                    . Clique abaixo para continuar direto na parte paga — sem voltar para a avaliação grátis.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onResumePaidOrder(foundPendingPaidOrder)}
                  className="w-full sm:w-auto px-5 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <span>Continuar meu Questionário Pago agora</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            ) : foundProfile.hasPaidPlan && onOpenClientPortal ? (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-[#03422A]">
                <span>
                  Você já possui um plano pago no EmagreSLIM! Para baixar seus PDFs pagos ou fazer uma Reavaliação, acesse a Área do Cliente.
                </span>
                <button
                  type="button"
                  onClick={onOpenClientPortal}
                  className="px-3 py-1.5 rounded-lg bg-[#03422A] text-white font-semibold hover:bg-[#02311F] whitespace-nowrap"
                >
                  Ir para Área do Cliente
                </button>
              </div>
            ) : null}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setFoundPendingPaidOrder(null);
                  setReturningPhase('lookup');
                }}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Buscar outro cadastro
              </button>
              {foundPendingPaidOrder && onResumePaidOrder ? (
                <button
                  type="button"
                  onClick={() => onResumePaidOrder(foundPendingPaidOrder)}
                  className="px-6 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Ir direto para minha Avaliação Paga</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleProceedConfirmedReturningProfile()}
                  className="px-6 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isSubmitting
                      ? 'Abrindo seu resultado...'
                      : 'Tudo certo! Ir para meu PDF grátis'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* ETAPA 2 — 14% */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Conhecendo você</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Como podemos chamar você?
              </h2>
              <p className="text-sm text-stone-600">
                Usaremos seu nome para personalizar seu Mapeamento.
              </p>
            </div>

            <input
              type="text"
              value={nameStr}
              onChange={e => {
                const val = e.target.value;
                setStepError(null);
                setNameStr(val);
                setFormData(prev => ({ ...prev, memberName: val.trim() }));
              }}
              placeholder="Digite seu primeiro nome"
              className="w-full px-4 py-3.5 rounded-xl border border-stone-200 text-sm text-stone-900 focus:outline-none focus:border-[#03422A]"
            />

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(1)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (nameStr.trim().length < 2) {
                    setStepError('Digite seu nome (mínimo 2 letras) para personalizar sua análise.');
                    return;
                  }
                  setFormData(prev => ({ ...prev, memberName: nameStr.trim() }));
                  goToStep(3);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 3 — 21% (WHATSAPP + E-MAIL LOGO APÓS O NOME — SINCRONIZA, DETECTA PAGAMENTO OU AVALIAÇÃO ANTERIOR) */}
        {step === 3 && (
          <div className="space-y-5">
            {existingFreeLead ? (
              <div className="space-y-5">
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#03422A] inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Avaliação anterior localizada</span>
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                    Você já realizou uma avaliação grátis em{' '}
                    {formatShortBrDate(existingFreeLead.dateIso)}
                  </h2>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    Encontramos seus dados salvos! Você prefere abrir e baixar sua avaliação anterior agora ou preencher uma nova avaliação gratuita atualizada (que ficará salva no seu cadastro)?
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 text-xs text-stone-700 space-y-1.5 tabular-nums">
                  <p className="font-semibold text-stone-900">
                    {existingFreeLead.profile.memberName} ({existingFreeLead.profile.email})
                  </p>
                  <p>
                    <strong>Peso registrado:</strong> {existingFreeLead.profile.weightKg} kg →{' '}
                    <strong>Meta:</strong> {existingFreeLead.profile.targetWeightKg} kg ·{' '}
                    <strong>Altura:</strong> {existingFreeLead.profile.heightCm} cm
                  </p>
                  <p className="text-stone-600">
                    <strong>Principal dificuldade:</strong>{' '}
                    {BARRIER_EXPLANATIONS[existingFreeLead.profile.primaryBarrier]?.title ||
                      existingFreeLead.profile.primaryBarrier ||
                      'Organização e constância alimentar'}
                  </p>
                </div>

                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleOpenPreviousFreeAssessment()}
                    className="w-full px-5 py-4 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-between gap-3 transition-colors"
                  >
                    <span className="flex items-center gap-2 text-left">
                      <Download className="w-4 h-4 shrink-0" />
                      <span>
                        {isSubmitting
                          ? 'Abrindo sua avaliação...'
                          : `Ver e baixar minha avaliação de ${formatShortBrDate(existingFreeLead.dateIso)}`}
                      </span>
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>

                  <button
                    type="button"
                    disabled={contactCheckBusy}
                    onClick={() => void handleStartFreshFreeAssessment()}
                    className="w-full px-5 py-3.5 rounded-xl border border-[#03422A] bg-white hover:bg-[#03422A]/5 text-[#03422A] text-sm font-semibold flex items-center justify-between gap-3 transition-colors"
                  >
                    <span className="flex items-center gap-2 text-left">
                      <RefreshCw className="w-4 h-4 shrink-0" />
                      <span>Quero realizar uma nova avaliação grátis atualizada</span>
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setExistingFreeLead(null)}
                    className="text-xs font-medium text-stone-500 hover:text-stone-800 underline underline-offset-2"
                  >
                    Usar outro e-mail ou WhatsApp
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-[#03422A]">
                    100% Gratuito · Leva menos de 2 minutos
                  </span>
                  <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                    Para onde enviamos seu Diagnóstico + PDF grátis
                    {nameStr.trim() ? `, ${nameStr.trim().split(/\s+/)[0]}` : ''}?
                  </h2>
                  <p className="text-sm text-stone-600">
                    Salvamos seu progresso automaticamente e, ao finalizar, você libera na hora sua análise completa em PDF.
                  </p>
                </div>

                {/* Incentivo claro do que a pessoa desbloqueia ao preencher */}
                <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2 text-xs text-stone-800">
                  <p className="font-semibold text-[#03422A]">
                    O que você vai receber gratuitamente ao concluir:
                  </p>
                  <ul className="space-y-1.5">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#03422A] shrink-0 mt-0.5" />
                      <span>
                        <strong>Sua meta calórica e litros de água</strong> calculados para o seu corpo e rotina
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#03422A] shrink-0 mt-0.5" />
                      <span>
                        <strong>Gráfico com sua projeção real de emagrecimento</strong> até atingir seu peso-meta
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#03422A] shrink-0 mt-0.5" />
                      <span>
                        <strong>PDF gratuito para baixar na hora</strong> + progresso salvo caso já tenha cadastro
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="space-y-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-stone-800 flex items-center gap-1.5">
                      <MessageCircle className="w-3.5 h-3.5 text-[#03422A]" />
                      <span>WhatsApp com DDD</span>
                    </span>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={whatsappStr}
                      onChange={e => {
                        const formatted = formatWhatsappMask(e.target.value);
                        setStepError(null);
                        setWhatsappStr(formatted);
                        setFormData(prev => ({ ...prev, whatsapp: formatted }));
                      }}
                      placeholder="(11) 99999-9999"
                      className="w-full px-4 py-3.5 rounded-xl border border-stone-200 text-sm tabular-nums text-stone-900 focus:outline-none focus:border-[#03422A]"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-stone-800 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-[#03422A]" />
                      <span>Seu melhor e-mail</span>
                    </span>
                    <input
                      type="email"
                      value={emailStr}
                      onChange={e => {
                        const val = e.target.value;
                        setStepError(null);
                        setEmailStr(val);
                        setFormData(prev => ({ ...prev, email: val.trim() }));
                      }}
                      placeholder="voce@exemplo.com"
                      className="w-full px-4 py-3.5 rounded-xl border border-stone-200 text-sm text-stone-900 focus:outline-none focus:border-[#03422A]"
                    />
                  </label>
                </div>

                {stepError && (
                  <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{stepError}</span>
                  </p>
                )}

                <div className="pt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => goToStep(2)}
                    className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    disabled={contactCheckBusy}
                    onClick={() => void handleStep3ContactContinue()}
                    className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <span>
                      {contactCheckBusy ? 'Sincronizando...' : 'Liberar próxima etapa'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-[11px] text-stone-500 leading-relaxed flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                  <span>
                    Sem spam. Usamos seus dados apenas para salvar seu progresso, entregar seu PDF gratuito e localizar seu cadastro.
                  </span>
                </p>
              </>
            )}
          </div>
        )}

        {/* ETAPA 4 — 29% (DATA DE NASCIMENTO) */}
        {step === 4 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Conhecendo você</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual é sua data de nascimento?
              </h2>
              <p className="text-sm text-stone-600">
                A idade é uma das informações utilizadas para estimarmos suas necessidades energéticas.
              </p>
            </div>

            <div className="space-y-2">
              <input
                type="date"
                value={birthDate}
                onChange={e => {
                  const val = e.target.value;
                  setStepError(null);
                  setBirthDate(val);
                  const computed = computeAgeFromBirthDate(val);
                  setCalculatedAge(computed);
                  if (computed !== null) {
                    setFormData(prev => ({ ...prev, age: computed }));
                  }
                }}
                className="w-full px-4 py-3.5 rounded-xl border border-stone-200 text-sm text-stone-900 tabular-nums focus:outline-none focus:border-[#03422A]"
              />
              {calculatedAge !== null && (
                <p className="text-xs text-stone-500 tabular-nums">
                  Idade calculada: <strong>{calculatedAge} anos</strong>
                </p>
              )}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(3)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  const computed = computeAgeFromBirthDate(birthDate);
                  if (computed === null) {
                    setStepError('Informe uma data de nascimento válida.');
                    return;
                  }
                  setFormData(prev => ({ ...prev, age: computed }));
                  const sanity = evaluateDataSanityLock({ age: computed });
                  if (sanity.blocked) {
                    setContactConfirmDone(false);
                    setContactConfirmError(null);
                    setContactConfirmWhatsapp(whatsappStr);
                    setUnusualDataState({ returnStep: 4, reasons: sanity.reasons });
                    return;
                  }
                  goToStep(5, { age: computed });
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 5 — 36% (SEXO BIOLÓGICO) */}
        {step === 5 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Conhecendo você</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual é seu sexo biológico?
              </h2>
              <p className="text-sm text-stone-600">
                Essa informação participa das equações utilizadas para estimar suas necessidades energéticas.
              </p>
            </div>

            <div className="space-y-3">
              {[
                { key: 'feminino' as const, label: 'Feminino' },
                { key: 'masculino' as const, label: 'Masculino' }
              ].map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setSexChoice(opt.key);
                    setFormData(prev => ({ ...prev, sex: opt.key }));
                  }}
                  className={`w-full p-4 rounded-xl border text-left text-sm font-medium transition-colors ${
                    sexChoice === opt.key
                      ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                      : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(4)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!sexChoice) {
                    setStepError('Selecione uma opção para calcular corretamente seu gasto calórico.');
                    return;
                  }
                  goToStep(6, { sex: sexChoice });
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 6 — 43% (ALTURA) */}
        {step === 6 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Seu ponto de partida</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual é sua altura?
              </h2>
              <p className="text-sm text-stone-600">Informe sua altura em centímetros.</p>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                inputMode="numeric"
                value={heightStr}
                onChange={e => {
                  const cleaned = e.target.value.replace(/[^\d]/g, '').slice(0, 4);
                  setStepError(null);
                  setHeightStr(cleaned);
                  const parsed = parseDecimalInput(cleaned);
                  if (parsed !== null && parsed > 0) {
                    setFormData(prev => ({ ...prev, heightCm: parsed }));
                  }
                }}
                placeholder="Ex.: 170"
                className="w-full px-4 py-3.5 rounded-xl border border-stone-200 text-sm tabular-nums text-stone-900 focus:outline-none focus:border-[#03422A]"
              />
              <p className="text-xs text-stone-500">
                Se você mede 1,70 m, digite <strong>170</strong>.
              </p>
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(5)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = parseDecimalInput(heightStr);
                  if (parsed === null || parsed <= 0) {
                    setStepError('Digite sua altura em centímetros (ex.: 168).');
                    return;
                  }
                  setFormData(prev => ({ ...prev, heightCm: parsed }));
                  const sanity = evaluateDataSanityLock({
                    age: formData.age,
                    heightCm: parsed
                  });
                  if (sanity.blocked) {
                    setContactConfirmDone(false);
                    setContactConfirmError(null);
                    setContactConfirmWhatsapp(whatsappStr);
                    setUnusualDataState({ returnStep: 6, reasons: sanity.reasons });
                    return;
                  }
                  goToStep(7, { heightCm: parsed });
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 7 — 50% (PESO ATUAL) */}
        {step === 7 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Seu ponto de partida</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual foi seu último peso medido?
              </h2>
              <p className="text-sm text-stone-600">Use um peso recente sempre que possível (em kg).</p>
            </div>

            <input
              type="text"
              inputMode="decimal"
              value={weightStr}
              onChange={e => {
                const cleaned = e.target.value.replace(/[^\d.,]/g, '').slice(0, 7);
                setStepError(null);
                setWeightStr(cleaned);
                const parsed = parseDecimalInput(cleaned);
                if (parsed !== null && parsed > 0) {
                  setFormData(prev => ({ ...prev, weightKg: parsed }));
                }
              }}
              placeholder="Ex.: 90,5"
              className="w-full px-4 py-3.5 rounded-xl border border-stone-200 text-sm tabular-nums text-stone-900 focus:outline-none focus:border-[#03422A]"
            />

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(6)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = parseDecimalInput(weightStr);
                  if (parsed === null || parsed <= 0) {
                    setStepError('Digite seu peso atual em kg (ex.: 90,5).');
                    return;
                  }
                  setFormData(prev => ({ ...prev, weightKg: parsed }));
                  const sanity = evaluateDataSanityLock({
                    age: formData.age,
                    heightCm: formData.heightCm,
                    weightKg: parsed
                  });
                  if (sanity.blocked) {
                    setContactConfirmDone(false);
                    setContactConfirmError(null);
                    setContactConfirmWhatsapp(whatsappStr);
                    setUnusualDataState({ returnStep: 7, reasons: sanity.reasons });
                    return;
                  }
                  goToStep(8, { weightKg: parsed });
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 8 — 57% (META DE PESO) */}
        {step === 8 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Seu objetivo</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual peso você gostaria de alcançar?
              </h2>
              <p className="text-sm text-stone-600">
                Vamos considerar esse valor como sua meta final para estimar um prazo realista — nunca como promessa imediata.
              </p>
            </div>

            <input
              type="text"
              inputMode="decimal"
              value={targetWeightStr}
              onChange={e => {
                const cleaned = e.target.value.replace(/[^\d.,]/g, '').slice(0, 7);
                setStepError(null);
                setTargetWeightStr(cleaned);
                const parsed = parseDecimalInput(cleaned);
                if (parsed !== null && parsed > 0) {
                  setFormData(prev => ({ ...prev, targetWeightKg: parsed }));
                }
              }}
              placeholder="Ex.: 78"
              className="w-full px-4 py-3.5 rounded-xl border border-stone-200 text-sm tabular-nums text-stone-900 focus:outline-none focus:border-[#03422A]"
            />

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="p-4 rounded-xl bg-[#03422A]/5 border border-[#03422A]/20 text-xs space-y-1">
              <p className="font-semibold text-[#03422A]">Mais um passo concluído.</p>
              <p className="text-stone-600 leading-relaxed">
                Já entendemos seu objetivo e seu ponto de partida. Agora vamos conhecer sua rotina para tornar sua estratégia mais realista.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(7)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = parseDecimalInput(targetWeightStr);
                  if (parsed === null || parsed <= 0) {
                    setStepError('Digite sua meta de peso em kg (ex.: 78).');
                    return;
                  }
                  setFormData(prev => ({ ...prev, targetWeightKg: parsed }));
                  const sanity = evaluateDataSanityLock({
                    age: formData.age,
                    heightCm: formData.heightCm,
                    weightKg: formData.weightKg,
                    targetWeightKg: parsed
                  });
                  if (sanity.blocked) {
                    setContactConfirmDone(false);
                    setContactConfirmError(null);
                    setContactConfirmWhatsapp(whatsappStr);
                    setUnusualDataState({ returnStep: 8, reasons: sanity.reasons });
                    return;
                  }
                  goToStep(9, { targetWeightKg: parsed });
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 9 — 64% (ROTINA DIÁRIA) */}
        {step === 9 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Sua rotina</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Como é a maior parte do seu dia?
              </h2>
              <p className="text-sm text-stone-600">
                Não precisamos saber sua profissão. Queremos entender quanto você realmente se movimenta.
              </p>
            </div>

            <div className="space-y-2.5">
              {[
                {
                  key: 'sentado',
                  label: 'Passo a maior parte do tempo sentado(a)',
                  work: 'sentado_escritorio' as const
                },
                {
                  key: 'em_pe_leve',
                  label: 'Fico em pé e caminho algumas vezes durante o dia',
                  work: 'moderado_em_pe' as const
                },
                {
                  key: 'caminho_bastante',
                  label: 'Caminho bastante durante o dia',
                  work: 'moderado_em_pe' as const
                },
                {
                  key: 'intenso',
                  label: 'Meu trabalho exige esforço físico frequente',
                  work: 'intenso_fisico' as const
                }
              ].map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setRoutineChoice(opt.key);
                    setFormData(prev => ({ ...prev, workActivityLevel: opt.work }));
                  }}
                  className={`w-full p-4 rounded-xl border text-left text-sm font-medium transition-colors ${
                    routineChoice === opt.key
                      ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                      : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(8)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!routineChoice) {
                    setStepError('Selecione como é a maior parte do seu dia.');
                    return;
                  }
                  goToStep(10);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 10 — 71% (EXERCÍCIO) */}
        {step === 10 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Movimento</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Quantos dias por semana você pratica exercício por pelo menos 30 minutos?
              </h2>
            </div>

            <div className="space-y-2.5">
              {[
                { key: '0', label: 'Não pratico', mins: 0 },
                { key: '1-2', label: '1–2 dias', mins: 45 },
                { key: '3-4', label: '3–4 dias', mins: 105 },
                { key: '5+', label: '5 ou mais dias', mins: 180 }
              ].map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setExerciseChoice(opt.key);
                    setFormData(prev => ({ ...prev, exerciseMinutesPerWeek: opt.mins }));
                  }}
                  className={`w-full p-4 rounded-xl border text-left text-sm font-medium transition-colors ${
                    exerciseChoice === opt.key
                      ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                      : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(9)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!exerciseChoice) {
                    setStepError('Selecione sua frequência atual de exercício.');
                    return;
                  }
                  goToStep(11);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 11 — 78% (TENTATIVAS ANTERIORES) */}
        {step === 11 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Sua história</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Quantas vezes você já tentou emagrecer anteriormente?
              </h2>
              <p className="text-sm text-stone-600">
                Suas tentativas anteriores nos ajudam a evitar repetir estratégias que não funcionaram para você.
              </p>
            </div>

            <div className="space-y-2.5">
              {['Nunca tentei de verdade', '1–2 vezes', '3–5 vezes', 'Já perdi as contas'].map(opt => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setAttemptsChoice(opt);
                  }}
                  className={`w-full p-4 rounded-xl border text-left text-sm font-medium transition-colors ${
                    attemptsChoice === opt
                      ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                      : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(10)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!attemptsChoice) {
                    setStepError('Selecione uma das opções acima para continuar.');
                    return;
                  }
                  goToStep(12);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 12 — 86% (MAIOR DIFICULDADE) */}
        {step === 12 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">O que mais pesa na prática</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual é hoje sua maior dificuldade para emagrecer?
              </h2>
              <p className="text-sm text-stone-600">
                Essa resposta nos ajuda a pensar em uma estratégia que você tenha mais chance de conseguir seguir.
              </p>
            </div>

            <div className="space-y-2.5">
              {DIFFICULTY_OPTIONS.map(opt => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setDifficultyChoice(opt.label);
                    setFormData(prev => ({
                      ...prev,
                      freePrimaryBarrier: opt.barrier
                    }));
                  }}
                  className={`w-full p-3.5 rounded-xl border text-left text-sm font-medium transition-colors ${
                    difficultyChoice === opt.label
                      ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                      : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(11)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!difficultyChoice) {
                    setStepError('Escolha o ponto que mais dificulta seu emagrecimento hoje.');
                    return;
                  }
                  const chosen = DIFFICULTY_OPTIONS.find(o => o.label === difficultyChoice);
                  goToStep(13, { freePrimaryBarrier: chosen?.barrier || formData.freePrimaryBarrier });
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 13 — 93% (ÁGUA) */}
        {step === 13 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Hidratação</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Aproximadamente quanta água você bebe por dia?
              </h2>
            </div>

            <div className="space-y-2.5">
              {WATER_OPTIONS.map(opt => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setStepError(null);
                    setWaterChoice(opt.label);
                    setFormData(prev => ({ ...prev, waterIntakeLiters: opt.liters }));
                  }}
                  className={`w-full p-3.5 rounded-xl border text-left text-sm font-medium transition-colors ${
                    waterChoice === opt.label
                      ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                      : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goToStep(12)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!waterChoice) {
                    setStepError('Selecione quanto de água você costuma beber por dia.');
                    return;
                  }
                  goToStep(14);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 14 — 100% (SEGURANÇA + GERAR ANÁLISE GRATUITA) */}
        {step === 14 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Última etapa · Segurança</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Existe alguma condição que precisamos considerar?
              </h2>
              <p className="text-sm text-stone-600">
                Se houver, seu Mapeamento continua, mas algumas recomendações podem precisar de uma análise mais cuidadosa.
              </p>
            </div>

            <div className="space-y-2.5">
              {SAFETY_OPTIONS.map(opt => {
                const selected = safetyChoices.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => toggleSafetyChoice(opt.key)}
                    className={`w-full p-3.5 rounded-xl border text-left text-sm font-medium transition-colors ${
                      selected
                        ? opt.key === 'gravida'
                          ? 'border-rose-400 bg-rose-50 text-rose-900 font-semibold'
                          : 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                        : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="p-4 rounded-xl bg-[#03422A]/5 border border-[#03422A]/20 text-xs space-y-1">
              <p className="font-semibold text-[#03422A]">Tudo pronto para calcular sua estimativa.</p>
              <p className="text-stone-600 leading-relaxed">
                Vamos cruzar idade, altura, peso, meta, nível de atividade e hidratação para gerar sua análise gratuita com PDF para baixar — e enviar uma cópia para <strong>{emailStr || formData.email}</strong>.
              </p>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goToStep(13)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void applySafetyAndSubmit()}
                className="px-6 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold uppercase tracking-wide flex items-center gap-2 disabled:opacity-60"
              >
                <FileText className="w-4 h-4" />
                <span>{isSubmitting ? 'Gerando análise...' : 'VER MINHA ANÁLISE GRATUITA'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

interface FreeResultOfferSectionProps {
  formData: AssessmentInput;
  onApproveCheckout: (includeChaFit21D: boolean, couponCode?: string) => Promise<void>;
  onAdminManualGrant?: (options: {
    includeChaFit21D: boolean;
    isCourtesy: boolean;
    enableAffiliate: boolean;
  }) => Promise<void>;
  isAdminAuthenticated?: boolean;
  onTrackGtm?: (eventName: string, meta?: Record<string, unknown>) => void;
  isSubmitting: boolean;
}

const PLAN_PRICE_BRL = 67.9;
const CHAFIT_PRICE_BRL = 27.9;

function formatBrl(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface AppliedCouponState {
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  description?: string;
  discountAmountBrl: number;
  finalTotalBrl: number;
}

interface ProjectionMilestone {
  label: string;
  sublabel: string;
  weightKg: number;
}

const WeightLossProjectionChart: React.FC<{
  currentWeightKg: number;
  targetWeightKg: number;
  kgToLose: number;
  dailyDeficitKcal: number;
  deficitPercent: number;
  estimatedDietKcal: number;
  initialFluidLossKg: number;
  monthlyFatLossKg: number;
  subsequentMonthlyLossKg: number;
  firstMonthLossKg: number;
  estimatedMonthsToGoal: number;
  evaluationsMin: number;
  evaluationsMax: number;
  idealWaterMl: number;
}> = ({
  currentWeightKg,
  targetWeightKg,
  kgToLose,
  dailyDeficitKcal,
  deficitPercent,
  estimatedDietKcal,
  initialFluidLossKg,
  monthlyFatLossKg,
  subsequentMonthlyLossKg,
  firstMonthLossKg,
  estimatedMonthsToGoal,
  evaluationsMin,
  evaluationsMax,
  idealWaterMl
}) => {
  const isLossGoal = kgToLose > 0.4;
  const totalMonths = isLossGoal ? Math.max(1, estimatedMonthsToGoal) : 2;
  const round1 = (n: number) => Math.round(n * 10) / 10;

  const weightAfterMonth1 = round1(Math.max(targetWeightKg, currentWeightKg - firstMonthLossKg));

  let milestones: ProjectionMilestone[];
  if (!isLossGoal) {
    milestones = [
      { label: 'Hoje', sublabel: 'Início', weightKg: round1(currentWeightKg) },
      { label: '30 dias', sublabel: 'Proteína ajustada', weightKg: round1(currentWeightKg) },
      { label: '60 dias', sublabel: 'Mais massa magra', weightKg: round1(targetWeightKg) },
      { label: '90 dias', sublabel: 'Composição estável', weightKg: round1(targetWeightKg) }
    ];
  } else if (totalMonths <= 1) {
    milestones = [
      { label: 'Hoje', sublabel: 'Ponto de partida', weightKg: round1(currentWeightKg) },
      {
        label: '10 dias',
        sublabel: 'Desinchaço inicial',
        weightKg: round1(Math.max(targetWeightKg, currentWeightKg - Math.max(initialFluidLossKg * 0.75, kgToLose * 0.35)))
      },
      {
        label: '20 dias',
        sublabel: 'Queima de gordura',
        weightKg: round1(Math.max(targetWeightKg, currentWeightKg - kgToLose * 0.72))
      },
      { label: '30 dias', sublabel: 'Peso-meta', weightKg: round1(targetWeightKg) }
    ];
  } else if (totalMonths === 2) {
    milestones = [
      { label: 'Hoje', sublabel: 'Ponto de partida', weightKg: round1(currentWeightKg) },
      {
        label: '15 dias',
        sublabel: 'Desinchaço inicial',
        weightKg: round1(Math.max(targetWeightKg, currentWeightKg - firstMonthLossKg * 0.55))
      },
      { label: '30 dias', sublabel: '1º ciclo (-' + firstMonthLossKg + ' kg)', weightKg: weightAfterMonth1 },
      { label: '~2 meses', sublabel: 'Peso-meta', weightKg: round1(targetWeightKg) }
    ];
  } else {
    const midMonth = Math.max(2, Math.min(totalMonths - 1, Math.round(totalMonths * 0.58)));
    const midWeight = round1(
      Math.max(
        targetWeightKg + 0.4,
        weightAfterMonth1 - (midMonth - 1) * subsequentMonthlyLossKg
      )
    );
    milestones = [
      { label: 'Hoje', sublabel: 'Ponto de partida', weightKg: round1(currentWeightKg) },
      { label: '30 dias', sublabel: 'Gordura + desinchaço', weightKg: weightAfterMonth1 },
      { label: `${midMonth} meses`, sublabel: 'Consolidação', weightKg: midWeight },
      { label: `~${totalMonths} meses`, sublabel: 'Peso-meta', weightKg: round1(targetWeightKg) }
    ];
  }

  // Coordenadas SVG (640 x 218)
  const xs = [68, 240, 412, 576];
  const minW = Math.min(currentWeightKg, targetWeightKg) - (isLossGoal ? Math.max(1.2, kgToLose * 0.14) : 2.5);
  const maxW = Math.max(currentWeightKg, targetWeightKg) + (isLossGoal ? Math.max(1.8, kgToLose * 0.22) : 2.5);
  const spanW = Math.max(1, maxW - minW);
  const topY = 36;
  const bottomY = 166;
  const toY = (w: number) => topY + ((maxW - w) / spanW) * (bottomY - topY);

  const planPoints = milestones.map((m, idx) => ({
    x: xs[idx],
    y: toY(m.weightKg),
    milestone: m
  }));

  // Curva de "tentando no improviso (efeito sanfona)" para contraste visual educativo
  const yoYoWeights = isLossGoal
    ? [
        currentWeightKg,
        round1(currentWeightKg - Math.min(kgToLose * 0.22, 1.8)),
        round1(currentWeightKg + Math.min(1.1, kgToLose * 0.08)),
        round1(currentWeightKg + Math.min(0.6, kgToLose * 0.05))
      ]
    : [currentWeightKg, round1(currentWeightKg - 1.2), round1(currentWeightKg + 1.1), round1(currentWeightKg + 0.5)];

  const yoYoPoints = yoYoWeights.map((w, idx) => ({
    x: xs[idx],
    y: toY(w)
  }));

  const buildSmoothPath = (pts: { x: number; y: number }[]) => {
    if (pts.length < 2) return '';
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  };

  const planPath = buildSmoothPath(planPoints);
  const areaPath = `${planPath} L ${planPoints[planPoints.length - 1].x} ${bottomY} L ${planPoints[0].x} ${bottomY} Z`;
  const yoYoPath = buildSmoothPath(yoYoPoints);

  return (
    <div className="rounded-2xl bg-[#F9F8F4] border border-stone-200 p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#03422A] flex items-center gap-1.5">
            <TrendingDown className="w-3.5 h-3.5 text-[#73AF04]" />
            <span>Projeção Personalizada de Evolução · Restrição Calibrada (-{deficitPercent}%)</span>
          </span>
          <h3 className="text-lg sm:text-xl font-serif font-semibold text-stone-900">
            {isLossGoal
              ? `Sua rota estimada de ${round1(currentWeightKg)} kg até ${round1(targetWeightKg)} kg (-${round1(kgToLose)} kg)`
              : `Estabilidade e recomposição corporal em torno de ${round1(targetWeightKg)} kg`}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-stone-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#03422A] inline-block" />
            <span>Com Plano EmagreSLIM (~{estimatedDietKcal} kcal/dia)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 border-t-2 border-dashed border-rose-400 inline-block" />
            <span>Sem método (efeito sanfona)</span>
          </span>
        </div>
      </div>

      {/* Gráfico SVG Responsivo */}
      <div className="w-full overflow-x-auto">
        <svg
          viewBox="0 0 640 218"
          className="w-full min-w-[480px] h-auto"
          role="img"
          aria-label="Projeção estimada de emagrecimento com o método EmagreSLIM"
        >
          <defs>
            <linearGradient id="emagreslimAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#73AF04" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#03422A" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="emagreslimStrokeGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#03422A" />
              <stop offset="100%" stopColor="#73AF04" />
            </linearGradient>
          </defs>

          {/* Linhas horizontais de grade */}
          {[42, 84, 126, 166].map(y => (
            <line
              key={y}
              x1="36"
              y1={y}
              x2="608"
              y2={y}
              stroke="#E7E5E4"
              strokeWidth="1"
            />
          ))}

          {/* Área preenchida sob a curva EmagreSLIM */}
          <path d={areaPath} fill="url(#emagreslimAreaGrad)" />

          {/* Curva pontilhada: efeito sanfona */}
          <path
            d={yoYoPath}
            fill="none"
            stroke="#FB7185"
            strokeWidth="2"
            strokeDasharray="6 5"
            strokeLinecap="round"
          />
          <text
            x={yoYoPoints[3].x - 4}
            y={Math.max(18, yoYoPoints[3].y - 10)}
            textAnchor="end"
            fill="#BE123C"
            fontSize="10.5"
            fontWeight="600"
          >
            Improviso / efeito sanfona
          </text>

          {/* Curva principal: Plano EmagreSLIM */}
          <path
            d={planPath}
            fill="none"
            stroke="url(#emagreslimStrokeGrad)"
            strokeWidth="3.2"
            strokeLinecap="round"
          />

          {/* Marcos e rótulos */}
          {planPoints.map((pt, idx) => {
            const isLast = idx === planPoints.length - 1;
            const labelY = isLast ? pt.y - 14 : idx === 0 ? pt.y - 14 : pt.y + 20;
            return (
              <g key={pt.milestone.label}>
                <line
                  x1={pt.x}
                  y1={pt.y}
                  x2={pt.x}
                  y2={bottomY}
                  stroke="#D6D3D1"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isLast ? 7 : 5}
                  fill={isLast ? '#73AF04' : '#03422A'}
                  stroke="#FFFFFF"
                  strokeWidth="2.5"
                />
                <text
                  x={pt.x}
                  y={Math.max(16, Math.min(156, labelY))}
                  textAnchor="middle"
                  fill={isLast ? '#03422A' : '#1C1917'}
                  fontSize={isLast ? '13' : '11.5'}
                  fontWeight="700"
                >
                  {pt.milestone.weightKg} kg
                </text>
                <text
                  x={pt.x}
                  y={186}
                  textAnchor="middle"
                  fill="#1C1917"
                  fontSize="11.5"
                  fontWeight="700"
                >
                  {pt.milestone.label}
                </text>
                <text
                  x={pt.x}
                  y={202}
                  textAnchor="middle"
                  fill="#78716C"
                  fontSize="10"
                >
                  {pt.milestone.sublabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 3 Marcos 100% sincronizados com o gráfico */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
        <div className="p-3.5 rounded-xl bg-white border border-stone-200">
          <p className="text-[11px] font-medium text-stone-500">Primeiros 30 dias (estimativa)</p>
          <p className="text-sm font-semibold text-[#03422A] mt-0.5 tabular-nums">
            {isLossGoal
              ? `~${firstMonthLossKg} kg a menos (${round1(currentWeightKg)} → ${weightAfterMonth1} kg)`
              : 'Estabilização da fome e energia diária'}
          </p>
          {isLossGoal && (
            <p className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
              ~{monthlyFatLossKg} kg de gordura + ~{initialFluidLossKg} kg de desinchaço/líquidos
            </p>
          )}
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-stone-200">
          <p className="text-[11px] font-medium text-stone-500">Ritmo e ciclos até a meta</p>
          <p className="text-sm font-semibold text-stone-900 mt-0.5 tabular-nums">
            {isLossGoal
              ? `~${totalMonths} ${totalMonths === 1 ? 'mês' : 'meses'} · ${evaluationsMin} a ${evaluationsMax} ciclos`
              : '1 ciclo de ajuste + manutenção'}
          </p>
          {isLossGoal && (
            <p className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
              Média de ~{subsequentMonthlyLossKg} kg/mês nos meses seguintes
            </p>
          )}
        </div>
        <div className="p-3.5 rounded-xl bg-white border border-stone-200">
          <p className="text-[11px] font-medium text-stone-500">Por que você não passa fome?</p>
          <p className="text-sm font-semibold text-stone-900 mt-0.5 tabular-nums">
            Déficit de -{deficitPercent}% (~{dailyDeficitKcal} kcal/dia) com alto volume
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
            Alta proteína + micronutrientes + {(idealWaterMl / 1000).toFixed(1)} L/dia de água
          </p>
        </div>
      </div>

      {/* Base científica sobre resposta inicial rápida e adesão */}
      <div className="p-4 rounded-xl bg-white border border-[#03422A]/20 space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#03422A]">
          Por que buscamos resultado visível já nos primeiros 30 dias? (Base Científica)
        </p>
        <p className="text-xs text-stone-700 leading-relaxed">
          Um dos maiores motivos de abandono de dietas é passar semanas se esforçando sem ver a balança mexer. Estudos clínicos robustos — incluindo <strong>Purcell et al. (<em>The Lancet Diabetes &amp; Endocrinology</em>, 2014)</strong>, no qual <strong>81% atingiram a meta</strong> com resposta inicial mais rápida contra <strong>50%</strong> no protocolo lento (sem maior reganho em 3 anos), e <strong>Nackers et al. (<em>Int. J. Behav. Med.</em>, 2010)</strong> — demonstram que ver resultado já no 1º mês reduz desistência e melhora os resultados em longo prazo.
        </p>
        <p className="text-[11px] text-stone-500 leading-relaxed">
          No EmagreSLIM, atingimos esse ritmo com segurança clínica combinando déficit calibrado (-{deficitPercent}%), alto volume de folhas/legumes/frutas, alta densidade de micronutrientes, proteína elevada (1,6 a 2,2 g/kg) e piso calórico protegido (NICE NG246). Resultados individuais variam conforme adesão, sono e rotina.
        </p>
      </div>
    </div>
  );
};

const OFFER_FAQ_ITEMS = [
  {
    q: 'Vou precisar comprar alimentos caros ou difíceis de achar?',
    a: 'Não. O cardápio respeita a alimentação brasileira do dia a dia (arroz, feijão, pão, ovo, frango, carnes magras, frutas e legumes comuns) e traz lista completa de substituições para adaptar ao que você tem em casa.'
  },
  {
    q: 'Tem mensalidade ou cobrança automática no cartão?',
    a: 'Não. O valor de R$ 67,90 é pagamento único, sem assinatura escondida. Você só investe novamente se, no futuro, quiser fazer uma nova reavaliação de ciclo para recalibrar suas porções conforme o novo peso.'
  },
  {
    q: 'Em quanto tempo recebo minha dieta depois do pagamento?',
    a: 'Assim que o Mercado Pago confirma o Pix ou cartão, você já cai direto na etapa rápida de preferências alimentares (~2 minutos, sem repetir perguntas) e baixa na hora o Plano Completo e a Dieta Resumida de 1 Folha. Se houver condição clínica ou bariátrica, um nutricionista revisa em até 24h.'
  },
  {
    q: 'E se eu não me adaptar ou perder o arquivo depois?',
    a: 'Você conta com garantia legal incondicional de 7 dias (CDC). Além disso, seus PDFs ficam salvos na sua Área do Cliente (/cliente) para consultar ou baixar novamente quantas vezes precisar.'
  }
];

export const FreeResultOfferSection: React.FC<FreeResultOfferSectionProps> = ({
  formData,
  onApproveCheckout,
  onAdminManualGrant,
  isAdminAuthenticated = false,
  onTrackGtm,
  isSubmitting
}) => {
  const [includeChaFit21D, setIncludeChaFit21D] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCouponState | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [adminEnableAffiliate, setAdminEnableAffiliate] = useState(true);
  const [showDetailedFreeGuide, setShowDetailedFreeGuide] = useState(false);
  const [activePreviewTab, setActivePreviewTab] = useState<'cardapio' | 'geladeira' | 'portal'>('cardapio');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const offerTrackedRef = React.useRef(false);

  useEffect(() => {
    if (offerTrackedRef.current) return;
    offerTrackedRef.current = true;
    onTrackGtm?.('view_offer', { base_amount_brl: PLAN_PRICE_BRL });
  }, [onTrackGtm]);

  const firstName = (formData.memberName || 'Você').trim().split(/\s+/)[0] || 'Você';
  const barrier = BARRIER_EXPLANATIONS[formData.freePrimaryBarrier] || BARRIER_EXPLANATIONS.fome_noturna_tarde;
  const analysis = computeFreeMappingAnalysis(formData);
  const baseTotalBrl = includeChaFit21D
    ? Number((PLAN_PRICE_BRL + CHAFIT_PRICE_BRL).toFixed(2))
    : PLAN_PRICE_BRL;
  const totalAmountBrl = appliedCoupon ? appliedCoupon.finalTotalBrl : baseTotalBrl;

  const validateCouponAgainstApi = async (codeToCheck: string, withChaFit: boolean) => {
    const clean = codeToCheck.trim().toUpperCase();
    if (!clean) {
      setCouponError('Digite o código do cupom para aplicar.');
      return;
    }
    setCouponLoading(true);
    setCouponError(null);
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: clean, includeChaFit21D: withChaFit })
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setAppliedCoupon(null);
        setCouponError(data.error || 'Cupom inválido ou expirado.');
        return;
      }
      setAppliedCoupon({
        code: data.code,
        discountType: data.discountType,
        discountValue: data.discountValue,
        description: data.description,
        discountAmountBrl: data.discountAmountBrl,
        finalTotalBrl: data.finalTotalBrl
      });
      setCouponInput(data.code);
      onTrackGtm?.('coupon_applied', {
        discount_brl: data.discountAmountBrl,
        final_amount_brl: data.finalTotalBrl
      });
    } catch {
      setCouponError('Não foi possível validar o cupom agora. Tente novamente.');
    } finally {
      setCouponLoading(false);
    }
  };

  const w1 = Math.round(analysis.idealWaterMl * 0.15);
  const w2 = Math.round(analysis.idealWaterMl * 0.3);
  const w3 = Math.round(analysis.idealWaterMl * 0.35);
  const w4 = Math.max(250, analysis.idealWaterMl - w1 - w2 - w3);

  const waterPeriods = [
    { label: 'Ao acordar', ml: w1, cups: Math.max(1, Math.round(w1 / 250)) },
    { label: 'Manhã', ml: w2, cups: Math.max(1, Math.round(w2 / 250)) },
    { label: 'Tarde', ml: w3, cups: Math.max(1, Math.round(w3 / 250)) },
    { label: 'Início da noite', ml: w4, cups: Math.max(1, Math.round(w4 / 250)) }
  ];

  const practicalTips: string[] = [
    formData.freePrimaryBarrier === 'fome_noturna_tarde'
      ? 'Antecipe um lanche estruturado cerca de 2h30 antes do seu horário de maior fome (ex.: fruta + aveia ou proteína prática).'
      : 'Preserve alimentos que fazem parte da sua cultura (arroz, feijão, pão, ovo) em porções equilibradas em vez de cortes extremos.',
    formData.exerciseMinutesPerWeek === 0
      ? 'Inclua 20 a 30 minutos de caminhada leve em 3 dias desta semana para acelerar a resposta metabólica sem desgaste.'
      : 'Mantenha seus dias de treino e combine proteína em todas as refeições principais para perder gordura preservando massa magra.',
    analysis.waterGapMl > 0
      ? `Aumente gradualmente +${analysis.waterGapMl} ml/dia dividindo a água nos 4 períodos acima — isso reduz falsos sinais de fome.`
      : 'Continue fracionando seus copos de água nos 4 períodos do dia para manter saciedade e intestino regular.'
  ];

  // Estimativa proporcional meramente ilustrativa para a prévia visual do plano
  const kcalScale = Math.max(0.78, Math.min(1.35, analysis.estimatedDietKcal / 1700));
  const previewFruitGrams = Math.round((155 * kcalScale) / 5) * 5;
  const previewBreadGrams = Math.round((50 * kcalScale) / 5) * 5;
  const previewRiceGrams = Math.round((130 * kcalScale) / 5) * 5;
  const previewBeansGrams = Math.round((85 * kcalScale) / 5) * 5;
  const previewMeatGrams = Math.round((140 * kcalScale) / 5) * 5;

  const handleDownloadFreePdf = () => {
    exportFreeMappingPdf(formData, analysis, barrier.title, barrier.text);
  };

  const handleScrollToOffer = () => {
    onTrackGtm?.('scroll_to_offer', { base_amount_brl: PLAN_PRICE_BRL });
    document.getElementById('oferta-plano-completo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleToggleOrderBump = () => {
    const next = !includeChaFit21D;
    setIncludeChaFit21D(next);
    if (appliedCoupon) {
      void validateCouponAgainstApi(appliedCoupon.code, next);
    }
    onTrackGtm?.('select_order_bump', {
      product: 'chafit_21d',
      selected: next,
      addon_amount_brl: CHAFIT_PRICE_BRL
    });
  };

  return (
    <section className="space-y-8">
      {/* BLOCO 1 — DIAGNÓSTICO PERSONALIZADO + PROJEÇÃO VISUAL DE EMAGRECIMENTO */}
      <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 space-y-7">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5 border-b border-stone-200 pb-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#03422A]">
              Diagnóstico Concluído · {formData.weightKg} kg → {formData.targetWeightKg} kg
            </p>
            <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900 leading-tight text-balance">
              {analysis.kgToLose > 0
                ? `${firstName}, seu corpo precisa de ~${analysis.estimatedDietKcal} kcal/dia para eliminar ${analysis.kgToLose} kg sem efeito sanfona`
                : `${firstName}, sua faixa de ~${analysis.estimatedDietKcal} kcal/dia está pronta para definição e manutenção`}
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
              Seu ponto de partida já foi calculado e vinculado a <strong className="text-stone-800">{formData.email}</strong>
              {formData.whatsapp ? (
                <>
                  {' '}
                  · WhatsApp <strong className="text-stone-800">{formData.whatsapp}</strong>
                </>
              ) : null}
              . Veja abaixo sua projeção real e o passo seguinte para transformar esses números em cardápio pronto.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleScrollToOffer}
              className="px-5 py-3.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <span>Montar meu Plano Completo</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              onClick={handleDownloadFreePdf}
              className="px-5 py-2.5 rounded-xl border border-stone-300 text-stone-700 hover:border-[#03422A] hover:text-[#03422A] text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Baixar Diagnóstico Grátis (PDF)</span>
            </button>
          </div>
        </div>

        {/* 4 MÉTRICAS-CHAVE DO DIAGNÓSTICO */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1">
            <span className="text-[11px] font-medium text-stone-500">Objetivo de Peso</span>
            <p className="text-lg sm:text-xl font-serif font-semibold text-stone-900 tabular-nums">
              {formData.weightKg} → {formData.targetWeightKg} kg
            </p>
            <p className="text-xs text-stone-600 tabular-nums">
              IMC {analysis.bmi} → {analysis.targetBmi}
              {analysis.kgToLose > 0 ? ` (-${analysis.kgToLose} kg)` : ''}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#03422A]/[0.04] border border-[#03422A]/25 space-y-1">
            <span className="text-[11px] font-semibold text-[#03422A] flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              <span>Meta Diária Segura</span>
            </span>
            <p className="text-lg sm:text-xl font-serif font-semibold text-[#03422A] tabular-nums">
              ~{analysis.estimatedDietKcal} kcal
            </p>
            <p className="text-xs text-stone-700 tabular-nums">
              Gasto ~{analysis.tdeeKcal} · Basal ~{analysis.bmrKcal}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1">
            <span className="text-[11px] font-medium text-stone-500 flex items-center gap-1">
              <Droplets className="w-3.5 h-3.5 text-sky-700" />
              <span>Hidratação Ideal</span>
            </span>
            <p className="text-lg sm:text-xl font-serif font-semibold text-stone-900 tabular-nums">
              {(analysis.idealWaterMl / 1000).toFixed(1)} L/dia
            </p>
            <p className="text-xs text-stone-600 tabular-nums">
              {analysis.idealWaterCups} copos de 250 ml
              {analysis.waterGapMl > 0 ? ` (+${analysis.waterGapMl} ml)` : ''}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#03422A]/[0.04] border border-[#03422A]/25 space-y-1">
            <span className="text-[11px] font-semibold text-[#03422A] flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5" />
              <span>Ciclos Até a Meta</span>
            </span>
            <p className="text-lg sm:text-xl font-serif font-semibold text-[#03422A] tabular-nums">
              {analysis.kgToLose > 0
                ? `${analysis.estimatedEvaluationsMin} a ${analysis.estimatedEvaluationsMax} ciclos`
                : '1 ciclo'}
            </p>
            <p className="text-xs text-stone-700">
              {analysis.kgToLose > 0 ? 'Ajustes conforme o peso baixa' : 'Manutenção e massa magra'}
            </p>
          </div>
        </div>

        {/* GRÁFICO PERSONALIZADO DE PROJEÇÃO DE EMAGRECIMENTO */}
        <WeightLossProjectionChart
          currentWeightKg={formData.weightKg}
          targetWeightKg={formData.targetWeightKg}
          kgToLose={analysis.kgToLose}
          dailyDeficitKcal={analysis.dailyDeficitKcal}
          deficitPercent={analysis.deficitPercent}
          estimatedDietKcal={analysis.estimatedDietKcal}
          initialFluidLossKg={analysis.initialFluidLossKg}
          monthlyFatLossKg={analysis.monthlyFatLossKg}
          subsequentMonthlyLossKg={analysis.subsequentMonthlyLossKg}
          firstMonthLossKg={analysis.firstMonthLossKg}
          estimatedMonthsToGoal={analysis.estimatedMonthsToGoal}
          evaluationsMin={analysis.estimatedEvaluationsMin}
          evaluationsMax={analysis.estimatedEvaluationsMax}
          idealWaterMl={analysis.idealWaterMl}
        />

        {analysis.hasClinicalFlags && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed flex items-start gap-2.5">
            <UserCheck className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <p>
              <strong>Segurança clínica ativada para o seu perfil:</strong> como você informou condição de saúde ou histórico bariátrico, ao liberar o plano completo suas porções e estratégia passam por revisão obrigatória de um nutricionista em até 24h antes da entrega final.
            </p>
          </div>
        )}

        {/* RESUMO RÁPIDO DO DIAGNÓSTICO GRATUITO (BARREIRA + MOVIMENTO + DETALHES EXPANSÍVEIS) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#03422A]">
              Principal Barreira Identificada
            </span>
            <h4 className="text-base font-serif font-semibold text-stone-900">{barrier.title}</h4>
            <p className="text-xs text-stone-600 leading-relaxed">{barrier.text}</p>
          </div>

          <div className="p-5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-[#03422A] flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" />
              <span>Estratégia de Movimento e Proteína</span>
            </span>
            <h4 className="text-base font-serif font-semibold text-stone-900">
              {analysis.exerciseRecommendationTitle}
            </h4>
            <p className="text-xs text-stone-600 leading-relaxed">{analysis.exerciseRecommendationDetail}</p>
          </div>
        </div>

        {/* DETALHAMENTO EXPANSÍVEL DA ÁGUA + 3 DICAS PRÁTICAS */}
        <div className="border-t border-stone-200 pt-4">
          <button
            type="button"
            onClick={() => setShowDetailedFreeGuide(prev => !prev)}
            className="w-full flex items-center justify-between gap-3 text-left py-1 text-xs sm:text-sm font-semibold text-stone-800 hover:text-[#03422A] transition-colors"
          >
            <span className="flex items-center gap-2">
              <Droplets className="w-4 h-4 text-sky-700 shrink-0" />
              <span>
                Ver divisão dos {(analysis.idealWaterMl / 1000).toFixed(1)} L de água por período e 3 ajustes práticos para esta semana
              </span>
            </span>
            {showDetailedFreeGuide ? (
              <ChevronUp className="w-4 h-4 text-stone-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
            )}
          </button>

          {showDetailedFreeGuide && (
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {waterPeriods.map(p => (
                  <div key={p.label} className="p-3 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
                    <span className="text-xs font-semibold text-stone-800 block">{p.label}</span>
                    <WaterCupIllustration cupsCount={p.cups} mlAmount={p.ml} />
                  </div>
                ))}
              </div>
              <ul className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-stone-700">
                {practicalTips.map((tip, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#F9F8F4] border border-stone-200"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#03422A] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{tip}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                <strong>Nota clínica:</strong> esta análise gratuita organiza sua estimativa metabólica, ciclos de ajuste, hidratação e barreira de adesão. Ela não substitui consulta médica presencial.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* BLOCO 2 — VEJA POR DENTRO O QUE VOCÊ RECEBE AO LIBERAR O PLANO COMPLETO */}
      <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 space-y-7">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#03422A]">
              Por Dentro do Plano Pago · Veja Antes de Comprar
            </p>
            <h3 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900 leading-tight text-balance">
              Saber suas calorias é só o começo. Veja o que você desbloqueia hoje para aplicar sem errar:
            </h3>
            <p className="text-sm text-stone-600 leading-relaxed">
              Sem planilhas confusas e sem cortar comida de verdade. Ao liberar o plano completo, você recebe seus cardápios exatos, a folha resumida para a geladeira e todas as trocas equivalentes.
            </p>
          </div>
          <button
            type="button"
            onClick={handleScrollToOffer}
            className="text-xs font-semibold text-[#03422A] hover:underline inline-flex items-center gap-1.5 shrink-0"
          >
            <span>Ir direto para a oferta ({formatBrl(PLAN_PRICE_BRL)})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* SELETOR DE PRÉVIA INTERATIVA */}
        <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-4">
          {[
            { id: 'cardapio' as const, label: '1. Cardápio Completo + Trocas', icon: Utensils },
            { id: 'geladeira' as const, label: '2. Dieta Resumida (1 Folha p/ Geladeira)', icon: FileText },
            { id: 'portal' as const, label: '3. Relatório PAN + Área do Cliente', icon: ShieldCheck }
          ].map(tab => {
            const Icon = tab.icon;
            const active = activePreviewTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActivePreviewTab(tab.id)}
                className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
                  active
                    ? 'bg-[#03422A] text-white'
                    : 'bg-[#F9F8F4] text-stone-700 border border-stone-200 hover:border-[#03422A]/40'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* CONTEÚDO DA PRÉVIA INTERATIVA */}
        {activePreviewTab === 'cardapio' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Mockup fiel à Fórmula de Refeição do EmagreSLIM */}
            <div className="lg:col-span-7 rounded-2xl border border-stone-200 bg-[#F9F8F4] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#03422A]">
                    Prévia Real · Café da Manhã (~{analysis.estimatedDietKcal} kcal/dia)
                  </p>
                  <p className="text-sm font-serif font-semibold text-stone-900">
                    Fórmula da Refeição — Monte Somando os Grupos
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-stone-500 tabular-nums">Quantidade</span>
              </div>

              <div className="space-y-2.5">
                {[
                  {
                    step: '1',
                    title: 'Carboidrato Classe 1 (Frutas)',
                    measure: 'Ex.: ~1,5 xícara picada ou 2 frutas pequenas',
                    qty: `~${previewFruitGrams} g`
                  },
                  {
                    step: '2',
                    title: 'Carboidrato Classe 3 (Pães / Aveia / Tapioca)',
                    measure: 'Ex.: 1 pão francês ou 3 col. sopa aveia/tapioca',
                    qty: `~${previewBreadGrams} g`
                  },
                  {
                    step: '3',
                    title: 'Fonte de Proteína + Gordura Boa',
                    measure: 'Ovos (claras + gemas calibradas) ou substituto equivalente',
                    qty: 'Calculado p/ você'
                  }
                ].map(row => (
                  <div
                    key={row.step}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white border border-stone-200"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-[#03422A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {row.step}
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-stone-900">{row.title}</p>
                        <p className="text-[11px] text-stone-500">{row.measure}</p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#03422A]/5 border border-[#03422A]/20 text-xs font-bold text-[#03422A] tabular-nums shrink-0">
                      {row.qty}
                    </span>
                  </div>
                ))}
              </div>

              {/* Faixas de substituição idênticas à estética do plano */}
              <div className="space-y-2 pt-1">
                <div className="rounded-lg overflow-hidden border border-lime-200">
                  <div className="bg-[#65A30D] text-white text-[11px] font-semibold px-3 py-1">
                    Frutas que você pode alternar todos os dias
                  </div>
                  <div className="bg-lime-50/70 px-3 py-2 text-[11px] text-stone-700">
                    Morango, Mamão, Melão, Melancia, Laranja, Tangerina, Kiwi, Maçã, Pera, Abacaxi, Goiaba...
                  </div>
                </div>
                <div className="rounded-lg overflow-hidden border border-red-200">
                  <div className="bg-[#B91C1C] text-white text-[11px] font-semibold px-3 py-1">
                    Carboidratos do café sem terrorismo nutricional
                  </div>
                  <div className="bg-red-50/60 px-3 py-2 text-[11px] text-stone-700">
                    Pão francês, pão integral, aveia em flocos, tapioca, cuscuz de milho, banana...
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1 text-[11px] text-stone-500">
                <Lock className="w-3.5 h-3.5 text-[#03422A] shrink-0" />
                <span>
                  As quantidades exatas de todas as suas 3 a 6 refeições são liberadas assim que você escolher suas preferências.
                </span>
              </div>
            </div>

            {/* Pontos fortes do cardápio */}
            <div className="lg:col-span-5 space-y-4">
              <h4 className="text-lg font-serif font-semibold text-stone-900">
                Por que as pessoas conseguem seguir esse cardápio por meses?
              </h4>
              <ul className="space-y-3 text-xs sm:text-sm text-stone-700">
                {[
                  {
                    title: 'Você escolhe quantas refeições faz por dia',
                    desc: 'De 3 a 6 refeições distribuídas na sua rotina real de trabalho, treino e horários de maior fome.'
                  },
                  {
                    title: 'Arroz, feijão e pão continuam permitidos',
                    desc: 'Sem cortar grupos inteiros. O segredo está na porção calibrada para o seu gasto energético.'
                  },
                  {
                    title: 'Regra da Metade para comer fora sem balança',
                    desc: 'Guia visual prático para montar o prato em restaurante ou viagem mantendo seu déficit.'
                  },
                  {
                    title: 'Trocas ilimitadas com equivalência real (TACO/IBGE)',
                    desc: 'Enjoou do frango ou acabou o pão? Você olha a faixa da mesma cor e troca mantendo as calorias.'
                  }
                ].map(item => (
                  <li key={item.title} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#73AF04] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-stone-900">{item.title}</p>
                      <p className="text-xs text-stone-600 mt-0.5 leading-relaxed">{item.desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {activePreviewTab === 'geladeira' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Mockup da Dieta Resumida de 1 Folha */}
            <div className="lg:col-span-7 rounded-2xl border-2 border-[#03422A]/25 bg-white shadow-sm overflow-hidden">
              <div className="bg-[#03422A] text-white px-5 py-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-[#A3E635]">
                    EmagreSLIM · Dieta Resumida (1 Folha)
                  </p>
                  <p className="text-sm font-serif font-semibold">
                    Plano Diário de {firstName}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-emerald-200 uppercase">Meta de Água</p>
                  <p className="text-sm font-bold text-[#A3E635] tabular-nums">
                    {(analysis.idealWaterMl / 1000).toFixed(1)} L / dia
                  </p>
                </div>
              </div>

              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div className="p-3.5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
                  <p className="font-bold text-[#03422A] uppercase text-[11px] tracking-wide">Café da Manhã</p>
                  <ul className="space-y-1 text-stone-700 tabular-nums">
                    <li>• {previewFruitGrams}g de morango ou fruta escolhida</li>
                    <li>• {previewBreadGrams}g de pão francês (1 unid.)</li>
                    <li>• 4 claras de ovo + 2 gemas</li>
                  </ul>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
                  <p className="font-bold text-[#03422A] uppercase text-[11px] tracking-wide">Almoço</p>
                  <ul className="space-y-1 text-stone-700 tabular-nums">
                    <li>• Folhas verdes à vontade + legumes</li>
                    <li>• {previewRiceGrams}g arroz + {previewBeansGrams}g feijão</li>
                    <li>• {previewMeatGrams}g frango ou carne magra</li>
                  </ul>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
                  <p className="font-bold text-[#03422A] uppercase text-[11px] tracking-wide">Lanche da Tarde</p>
                  <ul className="space-y-1 text-stone-700">
                    <li>• Fruta escolhida + fonte prática de carboidrato</li>
                    <li>• Proteína ajustada para segurar a fome noturna</li>
                  </ul>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
                  <p className="font-bold text-[#03422A] uppercase text-[11px] tracking-wide">Jantar</p>
                  <ul className="space-y-1 text-stone-700">
                    <li>• Refeição completa ou lanche proteico</li>
                    <li>• Porções exatas na sua faixa de ~{analysis.estimatedDietKcal} kcal</li>
                  </ul>
                </div>
              </div>

              <div className="px-5 py-2.5 bg-stone-50 border-t border-stone-200 text-[11px] text-stone-500 text-center">
                Em caso de dúvida ou substituição de alimentos, conferir seu Plano Completo EmagreSLIM.
              </div>
            </div>

            <div className="lg:col-span-5 space-y-4">
              <h4 className="text-lg font-serif font-semibold text-stone-900">
                Praticidade máxima: 1 única folha limpa para colar na geladeira
              </h4>
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                Ninguém vai colar 10 páginas de teoria na cozinha. Por isso, além do seu Plano Completo com todas as tabelas de troca, você também baixa a <strong>Dieta Resumida de 1 Folha</strong>:
              </p>
              <ul className="space-y-2.5 text-xs sm:text-sm text-stone-700">
                {[
                  'Só o que você precisa ver na hora de cozinhar: alimentos escolhidos, gramagens exatas e meta de água.',
                  'Ovos calculados com precisão (claras + gemas separadas quando necessário para bater proteína sem excesso de gordura).',
                  'Visual limpo, organizado e pronto para imprimir ou salvar como foto no celular.'
                ].map(text => (
                  <li key={text} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#73AF04] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {activePreviewTab === 'portal' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-2">
              <RefreshCw className="w-5 h-5 text-[#03422A]" />
              <h4 className="text-base font-serif font-semibold text-stone-900">
                Área do Cliente Permanente (/cliente)
              </h4>
              <p className="text-xs text-stone-600 leading-relaxed">
                Perdeu o PDF no WhatsApp? Basta entrar com seu e-mail para abrir sua dieta na tela, baixar o Plano Completo e a Dieta Resumida de 1 Folha quantas vezes quiser.
              </p>
            </div>
            <div className="p-5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-2">
              <FileText className="w-5 h-5 text-[#03422A]" />
              <h4 className="text-base font-serif font-semibold text-stone-900">
                Relatório Técnico PAN (7 Eixos)
              </h4>
              <p className="text-xs text-stone-600 leading-relaxed">
                Memorial completo com cálculo de gasto energético, divisão de proteínas/carboidratos/gorduras, diagnóstico da sua rotina e metas de hidratação e movimento.
              </p>
            </div>
            <div className="p-5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-2">
              <UserCheck className="w-5 h-5 text-[#03422A]" />
              <h4 className="text-base font-serif font-semibold text-stone-900">
                Triagem Clínica e Revisão Humana
              </h4>
              <p className="text-xs text-stone-600 leading-relaxed">
                Perfis com diabetes, hipertensão, gestação, doenças renais/hepáticas ou histórico bariátrico passam automaticamente por revisão de nutricionista em até 24h.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* BLOCO 3 — CONTRASTE DIRETO: TENTAR SOZINHO VS. PLANO EMAGRESLIM */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-6 rounded-2xl bg-white border border-stone-200 space-y-3.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
            Continuar tentando no improviso
          </p>
          <h4 className="text-lg font-serif font-semibold text-stone-800">
            O que costuma travar os resultados sozinho
          </h4>
          <ul className="space-y-2.5 text-xs sm:text-sm text-stone-600">
            {[
              'Chutar porções no "olhômetro" e acabar comendo mais calorias do que imagina — ou cortando demais.',
              'Cortar arroz, feijão e pão de uma vez, sofrer com fome à noite e abandonar na 2ª semana.',
              'Perder massa muscular junto com o peso, derrubar o metabolismo e voltar ao peso inicial.',
              'Ficar perdido na cozinha quando falta algum alimento, sem saber o que substitui na mesma caloria.'
            ].map(item => (
              <li key={item} className="flex items-start gap-2.5">
                <X className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="p-6 rounded-2xl bg-[#03422A]/[0.04] border border-[#03422A]/30 space-y-3.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#03422A]">
            Com o Método EmagreSLIM
          </p>
          <h4 className="text-lg font-serif font-semibold text-stone-900">
            Clareza total do primeiro dia até os {formData.targetWeightKg} kg
          </h4>
          <ul className="space-y-2.5 text-xs sm:text-sm text-stone-800">
            {[
              `Porções exatas em gramas e medidas caseiras calibradas para os seus ~${analysis.estimatedDietKcal} kcal/dia.`,
              'Comida de verdade mantida no prato, com proteína ajustada para queimar gordura protegendo massa magra.',
              `Estratégia pensada para neutralizar sua barreira atual ("${barrier.title}").`,
              'Plano Completo + Dieta Resumida de 1 Folha (geladeira) + trocas ilimitadas + Área do Cliente.'
            ].map(item => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#03422A] shrink-0 mt-0.5" />
                <span className="leading-relaxed">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* BLOCO 4 — OFERTA PRINCIPAL + ORDER BUMP OPCIONAL CHÁFIT 21D + CHECKOUT */}
      <div
        id="oferta-plano-completo"
        className="bg-[#03422A] text-white rounded-2xl p-6 sm:p-10 space-y-6 scroll-mt-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6 border-b border-emerald-800 pb-6">
          <div className="space-y-2.5 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#A3E635]">
              Acesso Imediato · Suas Respostas Já Estão Salvas
            </p>
            <h3 className="text-2xl sm:text-3xl font-serif font-semibold leading-snug text-balance">
              {firstName}, libere agora seu Plano Alimentar Completo de ~{analysis.estimatedDietKcal} kcal/dia
            </h3>
            <p className="text-sm text-emerald-100/90 leading-relaxed">
              Você não precisa preencher tudo de novo. Após confirmar o pagamento no Mercado Pago, você escolhe apenas os alimentos que prefere (leva ~2 minutos) e baixa na hora seu Plano Completo + Dieta Resumida de 1 Folha.
            </p>
          </div>

          <div className="lg:text-right shrink-0 p-4 rounded-xl bg-white/10 border border-emerald-700/70 space-y-1">
            <p className="text-[11px] text-emerald-200">
              Consulta avulsa costuma custar R$ 250–400
            </p>
            <p className="text-3xl sm:text-4xl font-serif font-semibold text-white tabular-nums">
              {formatBrl(PLAN_PRICE_BRL)}
            </p>
            <p className="text-xs font-semibold text-[#A3E635]">
              Pagamento único · Sem mensalidade
            </p>
          </div>
        </div>

        {/* Checklist objetivo de tudo que está incluído nos R$ 67,90 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {[
            {
              title: 'Cardápio completo (3 a 6 refeições)',
              desc: `Calibrado para ~${analysis.estimatedDietKcal} kcal/dia e proteção de massa magra.`
            },
            {
              title: 'Dieta Resumida de 1 Folha (PDF)',
              desc: 'Folha limpa só com alimentos, gramagens e água para colar na geladeira.'
            },
            {
              title: 'Tabela de substituições TACO/IBGE',
              desc: 'Troque frutas, pães, carboidratos e proteínas sem sair da meta.'
            },
            {
              title: 'Regra da Metade + Medidas Caseiras',
              desc: 'Para acertar as porções mesmo fora de casa e sem depender de balança.'
            },
            {
              title: 'Relatório Técnico PAN em 7 Eixos',
              desc: analysis.hasClinicalFlags
                ? 'Inclui revisão obrigatória de nutricionista em até 24h pelo seu perfil clínico.'
                : 'Diagnóstico completo + triagem clínica de segurança.'
            },
            {
              title: 'Área do Cliente Vitalícia (/cliente)',
              desc: 'Seus PDFs salvos para abrir no celular ou baixar novamente quando quiser.'
            }
          ].map(item => (
            <div
              key={item.title}
              className="p-3.5 rounded-xl bg-white/[0.08] border border-emerald-700/60 flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 text-[#A3E635] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">{item.title}</p>
                <p className="text-[11px] text-emerald-100/85 mt-0.5 leading-relaxed">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        {/* ORDER BUMP OPCIONAL — CHÁFIT 21D (DESMARCADO POR PADRÃO) */}
        <div
          className={`rounded-xl border transition-colors p-5 space-y-3 ${
            includeChaFit21D
              ? 'bg-[#F9F8F4] text-stone-900 border-[#73AF04]'
              : 'bg-white text-stone-900 border-stone-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-200 pb-3">
            <div className="space-y-0.5">
              <span className="text-[11px] font-semibold text-[#03422A]">
                Complemento Opcional em PDF · Adicione ao Pedido
              </span>
              <h4 className="text-base sm:text-lg font-serif font-semibold text-stone-900">
                CháFit 21D — Guia de Chás e Hábitos para Sua Rotina
              </h4>
            </div>
            <span className="text-lg font-serif font-semibold text-[#03422A] tabular-nums shrink-0">
              + {formatBrl(CHAFIT_PRICE_BRL)}
            </span>
          </div>

          <p className="text-xs sm:text-sm text-stone-700 leading-relaxed">
            Material digital complementar (PDF) com organização de 21 dias, receitas práticas de infusões por horário do dia, orientações de preparo e apoio para aumentar sua hidratação diária junto com a dieta.
          </p>

          <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#03422A]/5 border border-[#03422A]/20 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeChaFit21D}
              onChange={handleToggleOrderBump}
              className="mt-0.5 w-4 h-4 rounded border-stone-400 accent-[#03422A] shrink-0"
            />
            <span className="text-xs sm:text-sm font-semibold text-stone-900 leading-snug">
              Sim, quero adicionar o e-book CháFit 21D por {formatBrl(CHAFIT_PRICE_BRL)} (pagamento único)
            </span>
          </label>

          <p className="text-[11px] text-stone-500 leading-relaxed">
            <strong>Aviso importante:</strong> material informativo e complementar de rotina. Gestantes, lactantes, pessoas com hipertensão, doenças renais/hepáticas ou em uso contínuo de medicamentos devem consultar médico ou nutricionista antes de consumir ervas e infusões.
          </p>
        </div>

        {/* CAMPO DE CUPOM DE DESCONTO */}
        <div className="p-4 rounded-xl bg-white/10 border border-emerald-700/60 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-100">
            <Tag className="w-3.5 h-3.5 text-[#A3E635]" />
            <span>Possui um cupom de desconto?</span>
          </div>
          {appliedCoupon ? (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-emerald-950/60 border border-[#A3E635]/40 text-xs">
              <div className="space-y-0.5">
                <p className="font-semibold text-[#A3E635]">
                  Cupom {appliedCoupon.code} aplicado (-{formatBrl(appliedCoupon.discountAmountBrl)})
                </p>
                {appliedCoupon.description && (
                  <p className="text-[11px] text-emerald-100/80">{appliedCoupon.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setAppliedCoupon(null);
                  setCouponInput('');
                  setCouponError(null);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1"
              >
                <X className="w-3 h-3" />
                <span>Remover</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={e => {
                  setCouponError(null);
                  setCouponInput(e.target.value.toUpperCase());
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void validateCouponAgainstApi(couponInput, includeChaFit21D);
                  }
                }}
                placeholder="Digite seu código (ex.: BEMVINDO10)"
                className="flex-1 px-3.5 py-2.5 rounded-lg bg-white text-stone-900 placeholder:text-stone-400 text-xs font-semibold uppercase tracking-wide focus:outline-none"
              />
              <button
                type="button"
                disabled={couponLoading || !couponInput.trim()}
                onClick={() => void validateCouponAgainstApi(couponInput, includeChaFit21D)}
                className="px-4 py-2.5 rounded-lg bg-[#73AF04] hover:bg-[#5E9103] disabled:opacity-60 text-white text-xs font-semibold shrink-0 transition-colors"
              >
                {couponLoading ? 'Validando...' : 'Aplicar cupom'}
              </button>
            </div>
          )}
          {couponError && <p className="text-xs text-amber-200 font-medium">{couponError}</p>}
        </div>

        {/* RESUMO TRANSPARENTE + CTA FINAL */}
        <div className="pt-3 border-t border-emerald-800 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1 text-xs sm:text-sm">
            <div className="flex items-center gap-3 text-emerald-100/90 tabular-nums">
              <span>Plano Alimentar Personalizado + Dieta 1 Folha:</span>
              <strong className="text-white">{formatBrl(PLAN_PRICE_BRL)}</strong>
            </div>
            {includeChaFit21D && (
              <div className="flex items-center gap-3 text-[#A3E635] tabular-nums">
                <span>+ E-book CháFit 21D (PDF):</span>
                <strong>{formatBrl(CHAFIT_PRICE_BRL)}</strong>
              </div>
            )}
            {appliedCoupon && (
              <div className="flex items-center gap-3 text-[#A3E635] tabular-nums">
                <span>Desconto ({appliedCoupon.code}):</span>
                <strong>- {formatBrl(appliedCoupon.discountAmountBrl)}</strong>
              </div>
            )}
            <div className="flex items-baseline gap-2.5 pt-1 text-white tabular-nums">
              <span className="text-xs text-emerald-200">Total (pagamento único):</span>
              {appliedCoupon && (
                <span className="text-sm text-emerald-200/70 line-through">
                  {formatBrl(baseTotalBrl)}
                </span>
              )}
              <span className="text-2xl sm:text-3xl font-serif font-semibold">
                {formatBrl(totalAmountBrl)}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:items-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onApproveCheckout(includeChaFit21D, appliedCoupon?.code)}
              className="w-full sm:w-auto px-7 py-4 rounded-xl bg-[#A3E635] hover:bg-[#BEF264] text-[#03422A] text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 shrink-0 shadow-sm"
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>
                {isSubmitting
                  ? 'Abrindo pagamento seguro...'
                  : `LIBERAR MEU PLANO AGORA (${formatBrl(totalAmountBrl)})`}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <p className="text-[11px] text-emerald-200/90 text-center sm:text-right">
              Pix ou Cartão via Mercado Pago · Garantia incondicional de 7 dias · Liberação imediata
            </p>
          </div>
        </div>

        {isAdminAuthenticated && onAdminManualGrant && (
          <div className="mt-2 pt-4 border-t border-emerald-700/80 bg-emerald-950/60 -mx-6 sm:-mx-10 -mb-6 sm:-mb-10 px-6 sm:px-10 py-5 rounded-b-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#A3E635]">
                  Modo Admin · Liberação Manual / Parceria (pular Mercado Pago)
                </p>
                <p className="text-[11px] text-emerald-100/85">
                  Visível apenas porque você está logado no /admin. Libera o questionário completo na hora para preencher junto com o cliente.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-emerald-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adminEnableAffiliate}
                  onChange={e => setAdminEnableAffiliate(e.target.checked)}
                  className="rounded border-emerald-500 text-[#73AF04]"
                />
                <span>Ativar link de afiliado para este cliente</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() =>
                  void onAdminManualGrant({
                    includeChaFit21D,
                    isCourtesy: true,
                    enableAffiliate: adminEnableAffiliate
                  })
                }
                className="px-4 py-2.5 rounded-lg bg-[#73AF04] hover:bg-[#5E9103] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
              >
                Liberar Dieta Cortesia (R$ 0,00) e Continuar Perguntas
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() =>
                  void onAdminManualGrant({
                    includeChaFit21D,
                    isCourtesy: false,
                    enableAffiliate: adminEnableAffiliate
                  })
                }
                className="px-4 py-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
              >
                Dar Baixa Pago Manual (PIX/WhatsApp) e Continuar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* BLOCO 5 — DÚVIDAS RÁPIDAS ANTES DE DECIDIR */}
      <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-8 space-y-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#03422A]">
            Dúvidas Frequentes
          </p>
          <h4 className="text-xl font-serif font-semibold text-stone-900">
            Ainda com alguma dúvida antes de liberar seu plano?
          </h4>
        </div>

        <div className="divide-y divide-stone-200 border-t border-b border-stone-200">
          {OFFER_FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div key={item.q} className="py-3.5">
                <button
                  type="button"
                  onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-left text-xs sm:text-sm font-semibold text-stone-900 hover:text-[#03422A] transition-colors"
                >
                  <span>{item.q}</span>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-stone-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
                  )}
                </button>
                {isOpen && (
                  <p className="mt-2 text-xs sm:text-sm text-stone-600 leading-relaxed pr-6">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p className="text-xs text-stone-500">
            Quer guardar primeiro o seu diagnóstico gratuito? Você também pode baixar o PDF agora.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadFreePdf}
              className="px-4 py-2 rounded-xl border border-stone-300 text-stone-700 hover:border-[#03422A] hover:text-[#03422A] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar Diagnóstico Grátis</span>
            </button>
            <button
              type="button"
              onClick={handleScrollToOffer}
              className="px-4 py-2 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <span>Liberar Plano Completo</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

