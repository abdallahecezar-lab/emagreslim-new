import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  Droplets,
  FileText,
  Flame,
  Mail,
  MessageCircle,
  ShieldAlert,
  ShieldCheck,
  Tag,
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

interface FreeAssessmentInteractiveProps {
  freeMappingStep: number;
  setFreeMappingStep: (step: number) => void;
  formData: AssessmentInput;
  setFormData: React.Dispatch<React.SetStateAction<AssessmentInput>>;
  onCompleteFreeMapping: () => Promise<void>;
  onConfirmReturningProfile?: (profile: AssessmentInput) => Promise<void>;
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

  const goToStep = (nextStep: number) => {
    setStepError(null);
    setFreeMappingStep(nextStep);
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

  const applySafetyAndContinue = () => {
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
    goToStep(14);
  };

  const handleStep14Submit = async () => {
    const whatsappDigits = whatsappStr.replace(/\D/g, '');
    if (whatsappDigits.length < 10) {
      setStepError('Informe seu WhatsApp com DDD (ex.: (11) 99999-9999).');
      return;
    }
    const cleanEmail = emailStr.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setStepError('Informe um endereço de e-mail válido para receber seu Mapeamento.');
      return;
    }

    const sanity = evaluateDataSanityLock({
      memberName: nameStr.trim() || formData.memberName,
      whatsapp: whatsappStr,
      age: formData.age,
      heightCm: formData.heightCm,
      weightKg: formData.weightKg,
      targetWeightKg: formData.targetWeightKg
    });
    if (sanity.blocked) {
      setContactConfirmDone(false);
      setContactConfirmError(null);
      setContactConfirmWhatsapp(whatsappStr);
      setUnusualDataState({ returnStep: 7, reasons: sanity.reasons });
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
              goToStep(13);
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

            {foundProfile.hasPaidPlan && onOpenClientPortal && (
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
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setReturningPhase('lookup')}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Buscar outro cadastro
              </button>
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

        {/* ETAPA 3 — 21% */}
        {step === 3 && (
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
                onClick={() => goToStep(2)}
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
                    setUnusualDataState({ returnStep: 3, reasons: sanity.reasons });
                    return;
                  }
                  goToStep(4);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 4 — 29% */}
        {step === 4 && (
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
                onClick={() => goToStep(3)}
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
                  goToStep(5);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 5 — 36% (Sem bug de zero à frente) */}
        {step === 5 && (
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
                onClick={() => goToStep(4)}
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
                    setUnusualDataState({ returnStep: 5, reasons: sanity.reasons });
                    return;
                  }
                  goToStep(6);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 6 — 43% (Texto decimal pt-BR sem zero automático) */}
        {step === 6 && (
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
                onClick={() => goToStep(5)}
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
                    setUnusualDataState({ returnStep: 6, reasons: sanity.reasons });
                    return;
                  }
                  goToStep(7);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 7 — 50% */}
        {step === 7 && (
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
                onClick={() => goToStep(6)}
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
                    setUnusualDataState({ returnStep: 7, reasons: sanity.reasons });
                    return;
                  }
                  goToStep(8);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 8 — 57% */}
        {step === 8 && (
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
                onClick={() => goToStep(7)}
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
                  goToStep(9);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 9 — 64% */}
        {step === 9 && (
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
                onClick={() => goToStep(8)}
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
                  goToStep(10);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 10 — 71% */}
        {step === 10 && (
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
                onClick={() => goToStep(9)}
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
                  goToStep(11);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 11 — 78% */}
        {step === 11 && (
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
                onClick={() => goToStep(10)}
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
                  goToStep(12);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 12 — 86% */}
        {step === 12 && (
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
                onClick={() => goToStep(11)}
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
                  goToStep(13);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 13 — 93% (SEGURANÇA + REGRA EXPLÍCITA DE GESTAÇÃO) */}
        {step === 13 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Segurança</span>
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
                onClick={applySafetyAndContinue}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 14 — 100% (WHATSAPP + E-MAIL) */}
        {step === 14 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Seu Mapeamento está quase pronto</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Para onde devemos enviar seu Mapeamento?
              </h2>
              <p className="text-sm text-stone-600">
                Informe seu WhatsApp com DDD e seu melhor e-mail para liberar sua análise completa gratuita e o download em PDF.
              </p>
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

            <div className="p-4 rounded-xl bg-[#03422A]/5 border border-[#03422A]/20 text-xs space-y-1">
              <p className="font-semibold text-[#03422A]">Tudo pronto para calcular sua estimativa.</p>
              <p className="text-stone-600 leading-relaxed">
                Vamos cruzar idade, altura, peso, meta, nível de atividade e hidratação para gerar sua análise gratuita com PDF para baixar.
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
                onClick={handleStep14Submit}
                className="px-6 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold uppercase tracking-wide flex items-center gap-2 disabled:opacity-60"
              >
                <FileText className="w-4 h-4" />
                <span>{isSubmitting ? 'Gerando análise...' : 'VER MINHA ANÁLISE GRATUITA'}</span>
              </button>
            </div>

            <p className="text-[11px] text-stone-500 leading-relaxed">
              Seus dados são usados exclusivamente para personalizar seu Mapeamento Nutricional e enviar uma cópia do seu resultado.
            </p>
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
  const offerTrackedRef = React.useRef(false);

  useEffect(() => {
    if (offerTrackedRef.current) return;
    offerTrackedRef.current = true;
    onTrackGtm?.('view_offer', { base_amount_brl: PLAN_PRICE_BRL });
  }, [onTrackGtm]);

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

  const handleDownloadFreePdf = () => {
    exportFreeMappingPdf(formData, analysis, barrier.title, barrier.text);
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
      {/* BLOCO 1 — VALOR REAL ANTES DE VENDER */}
      <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 space-y-8">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-stone-200 pb-6">
          <div className="space-y-2">
            <span className="text-xs font-semibold text-[#03422A]">
              Mapeamento Inicial Gratuito · Análise Completa das Suas Respostas
            </span>
            <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
              {formData.memberName}, aqui está o retrato do seu ponto de partida e caminho até os {formData.targetWeightKg} kg
            </h2>
            <p className="text-xs text-stone-500">
              Cópia vinculada a <strong className="text-stone-800">{formData.email}</strong>
              {formData.whatsapp ? (
                <>
                  {' '}
                  · WhatsApp <strong className="text-stone-800">{formData.whatsapp}</strong>
                </>
              ) : null}
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadFreePdf}
            className="px-5 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Baixar Análise Gratuita (PDF)</span>
          </button>
        </div>

        {/* 1. ESTIMATIVA DE DIETA + QUANTIDADE DE AVALIAÇÕES (CONSULTAS DE AJUSTE) */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-stone-900">
            <Flame className="w-4 h-4 text-[#03422A]" />
            <h3>1. Estimativa de Dieta Segura e Ciclo de Avaliações Até Sua Meta</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1">
              <span className="text-[11px] font-medium text-stone-500">Seu Ponto de Partida</span>
              <p className="text-xl font-serif font-semibold text-stone-900 tabular-nums">
                {formData.weightKg} kg → {formData.targetWeightKg} kg
              </p>
              <p className="text-xs text-stone-600 tabular-nums">
                IMC {analysis.bmi} → {analysis.targetBmi} kg/m²
                {analysis.kgToLose > 0 ? ` (-${analysis.kgToLose} kg)` : ''}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1">
              <span className="text-[11px] font-medium text-stone-500">Gasto Energético Estimado</span>
              <p className="text-xl font-serif font-semibold text-stone-900 tabular-nums">
                ~{analysis.tdeeKcal} kcal/dia
              </p>
              <p className="text-xs text-stone-600 tabular-nums">
                Basal (Mifflin): ~{analysis.bmrKcal} kcal/dia
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#03422A]/5 border border-[#03422A]/25 space-y-1">
              <span className="text-[11px] font-semibold text-[#03422A]">Dieta Estimada Para Reduzir</span>
              <p className="text-xl font-serif font-semibold text-[#03422A] tabular-nums">
                ~{analysis.estimatedDietKcal} kcal/dia
              </p>
              <p className="text-xs text-stone-700 tabular-nums">
                Déficit moderado (~{analysis.dailyDeficitKcal} kcal/dia, sem cortes extremos)
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#03422A]/5 border border-[#03422A]/25 space-y-1">
              <span className="text-[11px] font-semibold text-[#03422A] flex items-center gap-1">
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Avaliações Até a Meta</span>
              </span>
              {analysis.kgToLose > 0 ? (
                <>
                  <p className="text-xl font-serif font-semibold text-[#03422A] tabular-nums">
                    {analysis.estimatedEvaluationsMin} a {analysis.estimatedEvaluationsMax} avaliações
                  </p>
                  <p className="text-xs text-stone-700 leading-snug">
                    Ciclos de ajuste alimentar no EmagreSLIM para recalibrar porções e manter evolução
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xl font-serif font-semibold text-[#03422A]">1 avaliação</p>
                  <p className="text-xs text-stone-700">Ajuste de manutenção e preservação de massa magra.</p>
                </>
              )}
            </div>
          </div>

          {analysis.hasClinicalFlags && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
              <strong>Atenção clínica aplicada às suas respostas:</strong> como você informou condição de saúde ou histórico bariátrico, essa faixa calórica é apenas uma estimativa educativa — no plano completo ela passa por revisão obrigatória de um nutricionista em até 24h.
            </div>
          )}
        </div>

        {/* 2. HIDRATAÇÃO + 3. ATIVIDADE FÍSICA */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Água */}
          <div className="p-6 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-sky-900 flex items-center gap-1.5">
                  <Droplets className="w-4 h-4 text-sky-700" />
                  <span>2. Recomendação Personalizada de Água</span>
                </span>
                <h4 className="text-lg font-serif font-semibold text-stone-900 tabular-nums">
                  Meta ideal para seu peso: {(analysis.idealWaterMl / 1000).toFixed(1)} L/dia ({analysis.idealWaterCups} copos de 250 ml)
                </h4>
              </div>
            </div>

            <p className="text-xs text-stone-600 leading-relaxed tabular-nums">
              Você relatou beber aproximadamente <strong>{analysis.currentWaterLiters} L/dia</strong>.{' '}
              {analysis.waterGapMl > 0
                ? `Para alcançar seus 35 ml/kg (${analysis.idealWaterMl} ml), vale acrescentar cerca de +${analysis.waterGapMl} ml ao longo do dia.`
                : 'Seu consumo atual já está muito próximo do ideal para o seu peso!'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {waterPeriods.map(p => (
                <div key={p.label} className="p-3 rounded-lg bg-white border border-stone-200 space-y-1.5">
                  <span className="text-xs font-semibold text-stone-800 block">{p.label}</span>
                  <WaterCupIllustration cupsCount={p.cups} mlAmount={p.ml} />
                </div>
              ))}
            </div>
          </div>

          {/* Atividade Física + Barreira */}
          <div className="space-y-4">
            <div className="p-6 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-2.5">
              <span className="text-xs font-semibold text-[#03422A] flex items-center gap-1.5">
                <Activity className="w-4 h-4" />
                <span>3. Estímulo ao Movimento Para o Seu Nível Atual</span>
              </span>
              <h4 className="text-lg font-serif font-semibold text-stone-900">
                {analysis.exerciseRecommendationTitle}
              </h4>
              <p className="text-xs text-stone-600 leading-relaxed">
                {analysis.exerciseRecommendationDetail}
              </p>
            </div>

            <div className="p-6 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-2">
              <span className="text-xs font-semibold text-[#03422A]">
                4. Principal Barreira Identificada na Sua Rotina
              </span>
              <h4 className="text-lg font-serif font-semibold text-stone-900">{barrier.title}</h4>
              <p className="text-xs text-stone-600 leading-relaxed">{barrier.text}</p>
            </div>
          </div>
        </div>

        {/* 3 PASSOS PRÁTICOS + BOTÃO PDF */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold text-stone-900">
            3 ajustes práticos para você começar ainda esta semana:
          </h4>
          <ul className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-stone-700">
            {practicalTips.map((tip, idx) => (
              <li key={idx} className="flex items-start gap-2.5 p-4 rounded-xl bg-[#F9F8F4] border border-stone-200">
                <CheckCircle2 className="w-4 h-4 text-[#03422A] shrink-0 mt-0.5" />
                <span className="leading-relaxed">{tip}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-stone-200">
          <p className="text-xs text-stone-500 leading-relaxed max-w-2xl">
            <strong>Nota clínica:</strong> esta análise gratuita organiza sua estimativa metabólica, ciclos de ajuste alimentar, hidratação e barreira de adesão. Ela não substitui consulta presencial nem constitui prescrição médica.
          </p>
          <button
            type="button"
            onClick={handleDownloadFreePdf}
            className="px-5 py-2.5 rounded-xl border border-[#03422A] text-[#03422A] hover:bg-[#03422A]/5 text-xs font-semibold flex items-center justify-center gap-2 shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Salvar Mapeamento em PDF</span>
          </button>
        </div>
      </div>

      {/* BLOCO 2 — TRANSIÇÃO PARA OFERTA PRINCIPAL + ORDER BUMP OPCIONAL CHÁFIT 21D */}
      <div className="bg-[#03422A] text-white rounded-2xl p-6 sm:p-10 space-y-6">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-emerald-800 pb-5">
          <div className="space-y-2 max-w-2xl">
            <span className="text-xs font-semibold text-[#A3E635]">
              Próximo Passo · Plano Alimentar Personalizado EmagreSLIM
            </span>
            <h3 className="text-2xl sm:text-3xl font-serif font-semibold leading-snug text-balance">
              Sua avaliação foi concluída. Agora transforme suas respostas em um plano alimentar feito para você.
            </h3>
            <p className="text-sm text-emerald-100/90 leading-relaxed">
              Tudo o que você já respondeu continua salvo. Após confirmar o pedido, você preenche apenas suas preferências finais (sem repetir perguntas) para gerar seu plano completo de ~{analysis.estimatedDietKcal} kcal/dia na tela e em PDF.
            </p>
          </div>

          <div className="md:text-right shrink-0">
            <p className="text-3xl sm:text-4xl font-serif font-semibold tabular-nums">
              {formatBrl(PLAN_PRICE_BRL)}
            </p>
            <p className="text-xs text-emerald-200 mt-0.5">Pagamento único · Sem mensalidade</p>
          </div>
        </div>

        {/* 4 Benefícios Palpáveis do Plano Completo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
          {[
            {
              icon: Utensils,
              title: 'Cardápio completo para sua rotina (3 a 6 refeições)',
              desc: 'Pratos variados com folhas à vontade, alto volume de legumes, frutas diferentes ao longo do dia e proteínas do dia a dia.'
            },
            {
              icon: FileText,
              title: 'Porções exatas em gramas e medidas caseiras',
              desc: 'Quantidades calculadas para a sua meta calórica e proteica, com Regra da Metade para montar o prato sem pesar tudo.'
            },
            {
              icon: CheckCircle2,
              title: 'Lista completa de substituições por grupo',
              desc: 'Troque carboidratos, frutas, legumes, proteínas e gorduras mantendo o equilíbrio da dieta sem enjoar.'
            },
            {
              icon: ShieldCheck,
              title: 'Relatório técnico, PAN e triagem clínica',
              desc: 'Memorial completo em PDF para baixar. Se houver condição clínica ou bariátrica, passa por revisão de nutricionista em até 24h.'
            }
          ].map(item => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="p-4 rounded-xl bg-white/10 border border-emerald-700/60 flex items-start gap-3"
              >
                <Icon className="w-4 h-4 text-[#A3E635] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-white">{item.title}</p>
                  <p className="text-xs text-emerald-100/85 mt-1 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            );
          })}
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
        <div className="pt-2 border-t border-emerald-800 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1 text-xs sm:text-sm">
            <div className="flex items-center gap-3 text-emerald-100/90 tabular-nums">
              <span>Plano Alimentar Personalizado:</span>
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
              <span className="text-2xl font-serif font-semibold">{formatBrl(totalAmountBrl)}</span>
            </div>
          </div>

          <div className="flex flex-col sm:items-end gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onApproveCheckout(includeChaFit21D, appliedCoupon?.code)}
              className="w-full sm:w-auto px-7 py-4 rounded-xl bg-white text-[#03422A] hover:bg-emerald-50 text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 shrink-0"
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>
                {isSubmitting
                  ? 'Abrindo pagamento seguro...'
                  : `QUERO RECEBER MEU PLANO PERSONALIZADO (${formatBrl(totalAmountBrl)})`}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <p className="text-[11px] text-emerald-200/85">
              Pagamento seguro via Mercado Pago · Garantia legal de 7 dias · Acesso imediato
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
    </section>
  );
};

