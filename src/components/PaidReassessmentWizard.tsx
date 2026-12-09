import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  Dumbbell,
  Send,
  Sparkles
} from 'lucide-react';
import { evaluateDataSanityLock } from '../shared/clinicalEngine';
import type {
  AssessmentInput,
  ReassessmentFeedback,
  ReassessmentTrainingChange
} from '../shared/types';

interface PaidReassessmentWizardProps {
  step: number;
  setStep: (step: number) => void;
  formData: AssessmentInput;
  setFormData: React.Dispatch<React.SetStateAction<AssessmentInput>>;
  orderId: string;
  onBackToCheckout: () => void;
  onSubmitFullAssessment: () => Promise<void>;
  isSubmitting: boolean;
}

const TOTAL_REASSESSMENT_STEPS = 10;

const MEAL_SLOTS = [
  'Café da manhã',
  'Lanche da manhã',
  'Almoço',
  'Lanche da tarde',
  'Jantar',
  'Ceia'
];

const EASIEST_MEAL_REASONS = [
  'Fácil porque eu estava em casa e os alimentos eram práticos de preparar',
  'Fácil porque é o horário em que sinto mais fome e tinha boa quantidade de comida',
  'Fácil porque os alimentos escolhidos já combinam com o meu paladar diário',
  'Fácil porque eu conseguia deixar pronto ou marmitado com antecedência',
  'Fácil porque as substituições deram variedade e evitaram enjoo',
  'Fácil porque é um horário tranquilo da rotina, sem correria ou estresse'
];

const HARDEST_MEAL_REASONS = [
  'Difícil por fome forte ou muita vontade de doces nesse horário',
  'Difícil pela correria do trabalho/rua, sem tempo ou estrutura para preparar',
  'Difícil porque a quantidade de comida pareceu pouca para a minha fome',
  'Difícil porque enjoei das opções ou não me adaptei aos alimentos desse horário',
  'Difícil por ansiedade, cansaço emocional ou hábito de beliscar',
  'Difícil porque compromissos sociais ou finais de semana atrapalharam'
];

const TRAINING_OPTIONS: Array<{
  key: ReassessmentTrainingChange;
  label: string;
  sub: string;
}> = [
  {
    key: 'sem_mudanca',
    label: 'Sem mudança — mantive o mesmo ritmo de treinos',
    sub: 'Frequência e intensidade parecidas com o ciclo anterior.'
  },
  {
    key: 'aumentou_frequencia_intensidade',
    label: 'Aumentei a frequência ou intensidade dos treinos',
    sub: 'Estou treinando mais dias por semana ou mais pesado.'
  },
  {
    key: 'comecou_treinar',
    label: 'Comecei a treinar agora (antes estava sedentário)',
    sub: 'Iniciei musculação, caminhada estruturada ou outro exercício.'
  },
  {
    key: 'diminuiu_ou_parou',
    label: 'Diminuí a frequência ou precisei pausar os treinos',
    sub: 'Menos gasto calórico semanal — precisamos calibrar a dieta.'
  },
  {
    key: 'mudou_horario_treino',
    label: 'Mudei o horário em que treino',
    sub: 'Ex.: passei a treinar cedo ou à noite (impacta pré/pós-treino).'
  }
];

const ADHERENCE_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Quase não consegui seguir (menos de 30%)',
  2: 'Segui pouco, escapei vários dias (30% a 50%)',
  3: 'Segui razoavelmente bem (50% a 70%)',
  4: 'Segui bem a maior parte dos dias (70% a 85%)',
  5: 'Segui praticamente à risca (acima de 85%)'
};

const SATISFACTION_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Muito insatisfeito(a) com o resultado até aqui',
  2: 'Pouco satisfeito(a) — esperava evoluir mais',
  3: 'Satisfação moderada — evoluí, mas quero ajustar',
  4: 'Satisfeito(a) — vi melhora real nas medidas e rotina',
  5: 'Muito satisfeito(a) — resultado excelente e quero avançar'
};

const DIFFICULTY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Muito fácil — quase sem esforço, sobrou fôlego',
  2: 'Fácil — me adaptei rápido e sem sofrimento',
  3: 'Moderada — exigiu foco, mas foi possível manter',
  4: 'Difícil — senti fome, falta de praticidade ou aperto',
  5: 'Muito difícil — quase abandonei em vários momentos'
};

function createDefaultFeedback(prevWeight?: number): ReassessmentFeedback {
  return {
    previousWeightKg: prevWeight,
    adherenceScore: 4,
    satisfactionScore: 4,
    difficultyScore: 2,
    easiestMeal: '',
    easiestMealReasons: [],
    hardestMeal: '',
    hardestMealReasons: [],
    trainingChange: 'sem_mudanca',
    routineNotes: '',
    panBarrierProgress: 'melhorou_pouco',
    weekendAdherence: 'saiu_1_2_refeicoes',
    hungerLevelScore: 3,
    energySleepScore: 4,
    bowelHydrationStatus: 'otimo',
    bodyMeasuresProgress: 'roupas_folgadas',
    substitutionsUsed: 'sim_ajudou',
    newClinicalChanges: false,
    newClinicalChangesNotes: ''
  };
}

export const PaidReassessmentWizard: React.FC<PaidReassessmentWizardProps> = ({
  step,
  setStep,
  formData,
  setFormData,
  orderId,
  onBackToCheckout,
  onSubmitFullAssessment,
  isSubmitting
}) => {
  const currentStep = Math.min(TOTAL_REASSESSMENT_STEPS, Math.max(1, step));
  const progressPercent = Math.round((currentStep / TOTAL_REASSESSMENT_STEPS) * 100);

  const [stepError, setStepError] = useState<string | null>(null);
  const [weightInput, setWeightInput] = useState(
    formData.weightKg ? String(formData.weightKg) : ''
  );
  const [targetInput, setTargetInput] = useState(
    formData.targetWeightKg ? String(formData.targetWeightKg) : ''
  );
  const [adherenceConfirmed, setAdherenceConfirmed] = useState(
    Boolean(formData.reassessmentFeedback)
  );
  const [satisfactionConfirmed, setSatisfactionConfirmed] = useState(
    Boolean(formData.reassessmentFeedback)
  );
  const [difficultyConfirmed, setDifficultyConfirmed] = useState(
    Boolean(formData.reassessmentFeedback)
  );
  const [trainingConfirmed, setTrainingConfirmed] = useState(
    Boolean(formData.reassessmentFeedback)
  );

  const feedback: ReassessmentFeedback =
    formData.reassessmentFeedback || createDefaultFeedback(formData.weightKg);

  const updateFeedback = (patch: Partial<ReassessmentFeedback>) => {
    setStepError(null);
    setFormData(prev => ({
      ...prev,
      journeyType: 'reassessment',
      reassessmentFeedback: {
        ...(prev.reassessmentFeedback || createDefaultFeedback(prev.weightKg)),
        ...patch
      }
    }));
  };

  const toggleReason = (
    field: 'easiestMealReasons' | 'hardestMealReasons',
    reason: string
  ) => {
    const current = feedback[field] || [];
    const exists = current.includes(reason);
    const updated = exists ? current.filter(r => r !== reason) : [...current, reason];
    updateFeedback({ [field]: updated });
  };

  const strategyPreview = useMemo(() => {
    const remaining = Math.max(0, Number((formData.weightKg - formData.targetWeightKg).toFixed(1)));
    if (feedback.newClinicalChanges) {
      return {
        title: 'Calibração com Revisão Clínica Prioritária (até 24h)',
        tone: 'amber' as const,
        detail:
          'Como você sinalizou novidades clínicas, exames ou novos medicamentos neste ciclo, sua reavaliação será analisada pela nossa equipe de nutricionistas antes da liberação final.'
      };
    }
    const lowEnergyOrHighHunger =
      (feedback.energySleepScore ?? 4) <= 2 || (feedback.hungerLevelScore ?? 3) >= 4;
    if (
      feedback.adherenceScore >= 4 &&
      feedback.satisfactionScore >= 4 &&
      feedback.difficultyScore <= 2 &&
      !lowEnergyOrHighHunger &&
      remaining >= 6
    ) {
      return {
        title: 'Ritmo Mais Enxuto e Acelerado (Seguro)',
        tone: 'emerald' as const,
        detail: `Como você teve ótima adesão (${feedback.adherenceScore}/5), alta satisfação (${feedback.satisfactionScore}/5), boa energia/controle de fome e ainda tem ${remaining} kg até sua meta, vamos calibrar um déficit mais assertivo (-24% TDEE) com proteína elevada (1,7 g/kg) para acelerar resultados sem perder massa magra.`
      };
    }
    if (feedback.difficultyScore >= 4 || feedback.adherenceScore <= 2 || lowEnergyOrHighHunger) {
      return {
        title: 'Ritmo de Alta Adesão, Energia e Saciedade',
        tone: 'amber' as const,
        detail: `Como o ciclo anterior apresentou mais fricção, fome ou queda de energia, vamos suavizar o déficit (-14% TDEE) e reforçar volume/praticidade especialmente em "${feedback.hardestMeal || 'sua refeição mais difícil'}" para destravar constância.`
      };
    }
    return {
      title: 'Ritmo Equilibrado Progressivo',
      tone: 'stone' as const,
      detail: `Vamos manter um déficit consistente (-19% TDEE), preservar o que funcionou bem em "${feedback.easiestMeal || 'sua rotina'}" e ajustar substituições e porções na refeição mais desafiadora ("${feedback.hardestMeal || 'tarde/noite'}").`
    };
  }, [feedback, formData.weightKg, formData.targetWeightKg]);

  const goTo = (next: number) => {
    setStepError(null);
    setStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStep1Next = () => {
    const w = Number(weightInput.replace(',', '.'));
    const t = Number(targetInput.replace(',', '.'));
    if (!Number.isFinite(w) || w < 38 || w > 250) {
      setStepError('Informe seu peso atual em kg (entre 38 kg e 250 kg).');
      return;
    }
    if (!Number.isFinite(t) || t < 38 || t > 250) {
      setStepError('Informe sua meta de peso em kg.');
      return;
    }
    const sanity = evaluateDataSanityLock({
      age: formData.age,
      heightCm: formData.heightCm,
      weightKg: w,
      targetWeightKg: t,
      previousWeightKg: feedback.previousWeightKg
    });
    if (sanity.blocked) {
      setStepError(sanity.reasons[0] || sanity.message);
      return;
    }
    const prevWeight = feedback.previousWeightKg ?? formData.weightKg;
    const recentChange =
      w < prevWeight - 0.4
        ? 'perda_intencional'
        : w > prevWeight + 1.5
          ? 'ganho_gradual'
          : 'estavel';
    setFormData(prev => ({
      ...prev,
      journeyType: 'reassessment',
      weightKg: w,
      targetWeightKg: t,
      recentWeightChange: recentChange,
      reassessmentFeedback: {
        ...(prev.reassessmentFeedback || createDefaultFeedback(prevWeight)),
        previousWeightKg: prevWeight
      }
    }));
    goTo(2);
  };

  return (
    <section className="max-w-2xl mx-auto space-y-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-stone-600 tabular-nums">
          <span>
            Reavaliação Inteligente Pós-Ciclo · Pedido <strong>{orderId}</strong>
          </span>
          <span className="font-semibold text-stone-800">
            Etapa {currentStep} de {TOTAL_REASSESSMENT_STEPS} ({progressPercent}%)
          </span>
        </div>
        <div className="w-full h-1.5 bg-stone-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-linear-to-r from-[#03422A] to-[#73AF04] transition-all duration-200"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <p className="text-[11px] text-stone-500">
          Fluxo exclusivo de evolução para quem já seguiu o plano EmagreSLIM — vamos calibrar sua nova dieta com base na sua experiência real.
        </p>
      </div>

      <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 shadow-xs space-y-6">
        {/* ETAPA 1 — Peso Atual e Meta */}
        {currentStep === 1 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 1 · Atualização de medidas</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual é o seu peso hoje e a sua meta para este novo ciclo?
              </h2>
              <p className="text-sm text-stone-600">
                {feedback.previousWeightKg
                  ? `No último registro você estava com ${feedback.previousWeightKg} kg. Informe seu peso atual para recalcularmos seu déficit.`
                  : 'Informe seu peso atual e sua meta para recalcularmos a nova estratégia.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Peso atual (kg)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={weightInput}
                  onChange={e => {
                    setStepError(null);
                    setWeightInput(e.target.value);
                  }}
                  placeholder="Ex.: 74,5"
                  className="w-full px-4 py-3 rounded-xl border border-stone-300 text-base font-medium tabular-nums focus:border-[#03422A] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Peso meta (kg)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={targetInput}
                  onChange={e => {
                    setStepError(null);
                    setTargetInput(e.target.value);
                  }}
                  placeholder="Ex.: 65,0"
                  className="w-full px-4 py-3 rounded-xl border border-stone-300 text-base font-medium tabular-nums focus:border-[#03422A] focus:outline-none"
                />
              </div>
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
                onClick={onBackToCheckout}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={handleStep1Next}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 2 — Adesão (1 a 5) */}
        {currentStep === 2 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 2 · Adesão à dieta anterior</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                De 1 a 5, o quanto você conseguiu seguir a dieta?
              </h2>
              <p className="text-sm text-stone-600">
                Seja 100% sincero(a): essa nota define se precisamos simplificar ou avançar a intensidade do próximo plano.
              </p>
            </div>

            <div className="space-y-2.5">
              {([1, 2, 3, 4, 5] as const).map(score => {
                const selected = adherenceConfirmed && feedback.adherenceScore === score;
                return (
                  <button
                    key={score}
                    type="button"
                    onClick={() => {
                      setAdherenceConfirmed(true);
                      updateFeedback({ adherenceScore: score });
                    }}
                    className={`w-full p-4 rounded-xl border text-left flex items-center gap-4 transition-colors ${
                      selected
                        ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A]'
                        : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm shrink-0 tabular-nums ${
                        selected
                          ? 'bg-[#03422A] text-white'
                          : 'bg-stone-100 text-stone-700 border border-stone-200'
                      }`}
                    >
                      {score}
                    </span>
                    <span className="text-sm font-medium">{ADHERENCE_LABELS[score]}</span>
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
                onClick={() => goTo(1)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!adherenceConfirmed) {
                    setStepError('Selecione uma nota de 1 a 5 sobre a sua adesão.');
                    return;
                  }
                  goTo(3);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 3 — Satisfação com Resultados (1 a 5) */}
        {currentStep === 3 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 3 · Percepção de resultado</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                De 1 a 5, o quanto você está satisfeito(a) com os resultados?
              </h2>
              <p className="text-sm text-stone-600">
                Considere balança, roupas, disposição, inchaço e controle da fome.
              </p>
            </div>

            <div className="space-y-2.5">
              {([1, 2, 3, 4, 5] as const).map(score => {
                const selected = satisfactionConfirmed && feedback.satisfactionScore === score;
                return (
                  <button
                    key={score}
                    type="button"
                    onClick={() => {
                      setSatisfactionConfirmed(true);
                      updateFeedback({ satisfactionScore: score });
                    }}
                    className={`w-full p-4 rounded-xl border text-left flex items-center gap-4 transition-colors ${
                      selected
                        ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A]'
                        : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm shrink-0 tabular-nums ${
                        selected
                          ? 'bg-[#03422A] text-white'
                          : 'bg-stone-100 text-stone-700 border border-stone-200'
                      }`}
                    >
                      {score}
                    </span>
                    <span className="text-sm font-medium">{SATISFACTION_LABELS[score]}</span>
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
                onClick={() => goTo(2)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!satisfactionConfirmed) {
                    setStepError('Selecione uma nota de 1 a 5 sobre a sua satisfação.');
                    return;
                  }
                  goTo(4);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 4 — Grau de Dificuldade (1 a 5) */}
        {currentStep === 4 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 4 · Nível de esforço</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                De 1 a 5, qual foi o grau de dificuldade dessa dieta?
              </h2>
              <p className="text-sm text-stone-600">
                Se você achou fácil e ainda quer perder bastante peso, podemos intensificar com segurança; se achou difícil, vamos aliviar a fricção.
              </p>
            </div>

            <div className="space-y-2.5">
              {([1, 2, 3, 4, 5] as const).map(score => {
                const selected = difficultyConfirmed && feedback.difficultyScore === score;
                return (
                  <button
                    key={score}
                    type="button"
                    onClick={() => {
                      setDifficultyConfirmed(true);
                      updateFeedback({ difficultyScore: score });
                    }}
                    className={`w-full p-4 rounded-xl border text-left flex items-center gap-4 transition-colors ${
                      selected
                        ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A]'
                        : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm shrink-0 tabular-nums ${
                        selected
                          ? 'bg-[#03422A] text-white'
                          : 'bg-stone-100 text-stone-700 border border-stone-200'
                      }`}
                    >
                      {score}
                    </span>
                    <span className="text-sm font-medium">{DIFFICULTY_LABELS[score]}</span>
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
                onClick={() => goTo(3)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!difficultyConfirmed) {
                    setStepError('Selecione uma nota de 1 a 5 sobre a dificuldade.');
                    return;
                  }
                  goTo(5);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 5 — Refeição MAIS FÁCIL + Por quê (6 alternativas) */}
        {currentStep === 5 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 5 · O que funcionou melhor</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual foi a refeição MAIS FÁCIL de seguir — e por quê?
              </h2>
              <p className="text-sm text-stone-600">
                Escolha a refeição que fluiu melhor e marque um ou mais motivos abaixo.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-stone-700">
                1. Selecione a refeição mais fácil:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {MEAL_SLOTS.map(meal => {
                  const selected = feedback.easiestMeal === meal;
                  return (
                    <button
                      key={meal}
                      type="button"
                      onClick={() => updateFeedback({ easiestMeal: meal })}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-[#03422A] bg-[#03422A] text-white'
                          : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      {meal}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="block text-xs font-semibold text-stone-700">
                2. Por que essa refeição foi a mais fácil? (pode marcar mais de uma)
              </label>
              <div className="space-y-2">
                {EASIEST_MEAL_REASONS.map(reason => {
                  const checked = feedback.easiestMealReasons.includes(reason);
                  return (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => toggleReason('easiestMealReasons', reason)}
                      className={`w-full p-3.5 rounded-xl border text-left text-xs sm:text-sm flex items-start gap-3 transition-colors ${
                        checked
                          ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                          : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 mt-0.5 rounded-md border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-[#03422A] border-[#03422A] text-white'
                            : 'border-stone-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span>{reason}</span>
                    </button>
                  );
                })}
              </div>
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
                onClick={() => goTo(4)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!feedback.easiestMeal) {
                    setStepError('Selecione qual foi a refeição mais fácil.');
                    return;
                  }
                  if (feedback.easiestMealReasons.length === 0) {
                    setStepError('Marque pelo menos um motivo pelo qual ela foi fácil.');
                    return;
                  }
                  goTo(6);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 6 — Refeição MAIS DIFÍCIL + Por quê (6 alternativas) */}
        {currentStep === 6 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 6 · Ponto de maior ajuste</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Qual foi a refeição MAIS DIFÍCIL de seguir — e por quê?
              </h2>
              <p className="text-sm text-stone-600">
                É aqui que vamos concentrar os ajustes inteligentes da sua próxima dieta.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-stone-700">
                1. Selecione a refeição mais difícil:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {MEAL_SLOTS.map(meal => {
                  const selected = feedback.hardestMeal === meal;
                  return (
                    <button
                      key={meal}
                      type="button"
                      onClick={() => {
                        updateFeedback({ hardestMeal: meal });
                        const mappedPeak =
                          meal === 'Café da manhã' || meal === 'Lanche da manhã'
                            ? 'manha'
                            : meal === 'Almoço'
                              ? 'almoco'
                              : 'tarde_noite';
                        setFormData(prev => ({ ...prev, hungerPeakTime: mappedPeak }));
                      }}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-[#03422A] bg-[#03422A] text-white'
                          : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      {meal}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <label className="block text-xs font-semibold text-stone-700">
                2. Por que essa refeição foi a mais difícil? (pode marcar mais de uma)
              </label>
              <div className="space-y-2">
                {HARDEST_MEAL_REASONS.map(reason => {
                  const checked = feedback.hardestMealReasons.includes(reason);
                  return (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => toggleReason('hardestMealReasons', reason)}
                      className={`w-full p-3.5 rounded-xl border text-left text-xs sm:text-sm flex items-start gap-3 transition-colors ${
                        checked
                          ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A] font-semibold'
                          : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 mt-0.5 rounded-md border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-[#03422A] border-[#03422A] text-white'
                            : 'border-stone-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span>{reason}</span>
                    </button>
                  );
                })}
              </div>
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
                onClick={() => goTo(5)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!feedback.hardestMeal) {
                    setStepError('Selecione qual foi a refeição mais difícil.');
                    return;
                  }
                  if (feedback.hardestMealReasons.length === 0) {
                    setStepError('Marque pelo menos um motivo pelo qual ela foi difícil.');
                    return;
                  }
                  setFormData(prev => ({
                    ...prev,
                    hungerCauseContext: `${feedback.hardestMeal}: ${feedback.hardestMealReasons.join('; ')}`,
                    whatWouldMakeHard: feedback.hardestMealReasons.join('; ')
                  }));
                  goTo(7);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 7 — Rotina de Treinos e Trabalho */}
        {currentStep === 7 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A] inline-flex items-center gap-1.5">
                <Dumbbell className="w-3.5 h-3.5" />
                <span>Etapa 7 · Treinos e gasto energético</span>
              </span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Teve alguma alteração na sua rotina de treinos ou trabalho?
              </h2>
              <p className="text-sm text-stone-600">
                Mudanças de treino alteram seu gasto diário e a distribuição de energia nas refeições.
              </p>
            </div>

            <div className="space-y-2">
              {TRAINING_OPTIONS.map(opt => {
                const selected = trainingConfirmed && feedback.trainingChange === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setTrainingConfirmed(true);
                      updateFeedback({ trainingChange: opt.key });
                    }}
                    className={`w-full p-3.5 rounded-xl border text-left transition-colors ${
                      selected
                        ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A]'
                        : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                    }`}
                  >
                    <p className="text-sm font-semibold">{opt.label}</p>
                    <p className="text-xs text-stone-500 mt-0.5">{opt.sub}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Minutos de treino por semana (atual)
                </label>
                <select
                  value={formData.exerciseMinutesPerWeek}
                  onChange={e =>
                    setFormData(prev => ({
                      ...prev,
                      exerciseMinutesPerWeek: Number(e.target.value)
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm bg-white"
                >
                  <option value={0}>0 min/sem (sem treino no momento)</option>
                  <option value={60}>~60 min/sem (1 a 2 dias leves)</option>
                  <option value={120}>~120 min/sem (2 a 3 dias)</option>
                  <option value={180}>~180 min/sem (3 a 4 dias)</option>
                  <option value={240}>~240 min/sem (4 a 5 dias)</option>
                  <option value={360}>~360+ min/sem (5 a 6 dias intenso)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Ritmo físico no trabalho hoje
                </label>
                <select
                  value={formData.workActivityLevel}
                  onChange={e =>
                    setFormData(prev => ({
                      ...prev,
                      workActivityLevel: e.target.value as AssessmentInput['workActivityLevel']
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm bg-white"
                >
                  <option value="sentado_escritorio">Maior parte sentado(a)</option>
                  <option value="moderado_em_pe">Moderado / parte do dia em pé</option>
                  <option value="intenso_fisico">Intenso / trabalho físico</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Alguma mudança de horário, viagem ou rotina para considerarmos? (opcional)
              </label>
              <input
                type="text"
                value={feedback.routineNotes || ''}
                onChange={e => updateFeedback({ routineNotes: e.target.value })}
                placeholder="Ex.: Passei a treinar às 6h da manhã ou voltei para o escritório presencial"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs sm:text-sm"
              />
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
                onClick={() => goTo(6)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!trainingConfirmed) {
                    setStepError('Selecione uma opção sobre sua rotina de treinos.');
                    return;
                  }
                  goTo(8);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 8 — Evolução do PAN, Fim de Semana e Sinais do Corpo */}
        {currentStep === 8 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">
                Etapa 8 · Evolução do PAN e sinais fisiológicos
              </span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Como seu corpo e sua barreira principal responderam neste ciclo?
              </h2>
              <p className="text-sm text-stone-600">
                Esses sinais ajudam a ajustar fome, sono, hidratação, intestino e finais de semana como em uma consulta completa de retorno.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Evolução da sua barreira principal (PAN)
                </label>
                <select
                  value={feedback.panBarrierProgress || 'melhorou_pouco'}
                  onChange={e =>
                    updateFeedback({
                      panBarrierProgress: e.target.value as ReassessmentFeedback['panBarrierProgress']
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs sm:text-sm bg-white"
                >
                  <option value="melhorou_muito">Melhorou muito (quase não atrapalhou)</option>
                  <option value="melhorou_pouco">Melhorou um pouco, mas ainda exige atenção</option>
                  <option value="igual">Continuou igual ao ciclo anterior</option>
                  <option value="nova_barreira">Surgiu uma nova barreira na rotina</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Como foram os finais de semana?
                </label>
                <select
                  value={feedback.weekendAdherence || 'saiu_1_2_refeicoes'}
                  onChange={e =>
                    updateFeedback({
                      weekendAdherence: e.target.value as ReassessmentFeedback['weekendAdherence']
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs sm:text-sm bg-white"
                >
                  <option value="seguiu_bem">Segui bem, praticamente sem escapes</option>
                  <option value="saiu_1_2_refeicoes">Saí em 1 a 2 refeições livres e voltei ao ritmo</option>
                  <option value="perdeu_ritmo_fds">Perdi o ritmo no fim de semana inteiro</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Nível médio de fome durante a dieta (1 = pouca · 5 = forte)
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {([1, 2, 3, 4, 5] as const).map(n => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => updateFeedback({ hungerLevelScore: n })}
                      className={`py-2 rounded-lg border text-xs font-semibold tabular-nums ${
                        (feedback.hungerLevelScore ?? 3) === n
                          ? 'border-[#03422A] bg-[#03422A] text-white'
                          : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Energia e qualidade do sono (1 = muito cansado · 5 = ótimo)
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {([1, 2, 3, 4, 5] as const).map(n => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => updateFeedback({ energySleepScore: n })}
                      className={`py-2 rounded-lg border text-xs font-semibold tabular-nums ${
                        (feedback.energySleepScore ?? 4) === n
                          ? 'border-[#03422A] bg-[#03422A] text-white'
                          : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Intestino e hidratação
                </label>
                <select
                  value={feedback.bowelHydrationStatus || 'otimo'}
                  onChange={e =>
                    updateFeedback({
                      bowelHydrationStatus: e.target.value as ReassessmentFeedback['bowelHydrationStatus']
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs sm:text-sm bg-white"
                >
                  <option value="otimo">Intestino regular e boa ingestão de água</option>
                  <option value="agua_baixa">Esqueci de beber água na meta diária</option>
                  <option value="constipacao_estufamento">Intestino preso ou sensação de estufamento</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Medidas além da balança (roupas e cintura)
                </label>
                <select
                  value={feedback.bodyMeasuresProgress || 'roupas_folgadas'}
                  onChange={e =>
                    updateFeedback({
                      bodyMeasuresProgress: e.target.value as ReassessmentFeedback['bodyMeasuresProgress']
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs sm:text-sm bg-white"
                >
                  <option value="roupas_folgadas">Roupas mais folgadas / menos inchaço</option>
                  <option value="pouca_mudanca">Percebi pouca mudança nas roupas</option>
                  <option value="sem_mudanca">Ainda não percebi mudança nas medidas</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Como foi o uso da lista de substituições?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  { key: 'sim_ajudou' as const, label: 'Usei e ajudou muito' },
                  { key: 'pouco' as const, label: 'Usei pouco, segui o fixo' },
                  { key: 'enjoei_alimentos' as const, label: 'Enjoei e quero variar mais' }
                ].map(opt => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => updateFeedback({ substitutionsUsed: opt.key })}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                      feedback.substitutionsUsed === opt.key
                        ? 'border-[#03422A] bg-[#03422A] text-white'
                        : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(feedback.newClinicalChanges)}
                  onChange={e =>
                    updateFeedback({
                      newClinicalChanges: e.target.checked,
                      ...(e.target.checked ? {} : { newClinicalChangesNotes: '' })
                    })
                  }
                  className="mt-0.5 w-4 h-4 accent-[#03422A]"
                />
                <span className="text-xs font-semibold text-stone-800 leading-snug">
                  Tive alteração clínica nova desde o último ciclo (ex.: novo diagnóstico, gestação, exame alterado ou início de medicação controlada)
                </span>
              </label>
              {feedback.newClinicalChanges && (
                <textarea
                  rows={2}
                  value={feedback.newClinicalChangesNotes || ''}
                  onChange={e => updateFeedback({ newClinicalChangesNotes: e.target.value })}
                  placeholder="Descreva brevemente para nossa equipe clínica revisar sua reavaliação com segurança."
                  className="w-full px-3.5 py-2 rounded-xl border border-stone-300 text-xs bg-white"
                />
              )}
            </div>

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goTo(7)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => goTo(9)}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 9 — Atualização de Preferências, Refeições e Segurança */}
        {currentStep === 9 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 9 · Ajuste fino do cardápio</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Quer ajustar o número de refeições ou trocar algum alimento?
              </h2>
              <p className="text-sm text-stone-600">
                Se houve algum medicamento ou preferência alimentar nova desde o último ciclo, atualize aqui também.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-stone-700">
                Quantas refeições por dia funcionam melhor agora?
              </label>
              <div className="grid grid-cols-4 gap-2">
                {([3, 4, 5, 6] as const).map(cnt => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, preferredMealCount: cnt }))}
                    className={`py-2.5 rounded-xl border text-xs font-semibold tabular-nums ${
                      formData.preferredMealCount === cnt
                        ? 'border-[#03422A] bg-[#03422A] text-white'
                        : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                    }`}
                  >
                    {cnt} refeições
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Alimentos que funcionaram bem e quer MANTER
                </label>
                <input
                  type="text"
                  value={formData.keepFoods}
                  onChange={e => setFormData(prev => ({ ...prev, keepFoods: e.target.value }))}
                  placeholder="Ex.: ovos, arroz e feijão, pão francês, banana"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Alimentos que enjoou ou quer EVITAR agora
                </label>
                <input
                  type="text"
                  value={formData.avoidFoods}
                  onChange={e => setFormData(prev => ({ ...prev, avoidFoods: e.target.value }))}
                  placeholder="Ex.: batata doce, peixe, iogurte"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Iniciou algum medicamento novo desde o último ciclo? (deixe em branco se não)
              </label>
              <input
                type="text"
                value={formData.medications}
                onChange={e => setFormData(prev => ({ ...prev, medications: e.target.value }))}
                placeholder="Ex.: Nenhum novo medicamento"
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs"
              />
            </div>

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => goTo(8)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormData(prev => ({
                    ...prev,
                    firstWeekChange:
                      prev.firstWeekChange ||
                      `Ajustar ${feedback.hardestMeal} mantendo o que funcionou em ${feedback.easiestMeal}.`
                  }));
                  goTo(10);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Ver resumo da calibração</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 10 — Resumo da Estratégia Individualizada & Envio */}
        {currentStep === 10 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Etapa 10 · Calibração pronta para o novo ciclo</span>
              </span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Resumo da sua Reavaliação Individualizada
              </h2>
            </div>

            <div
              className={`p-4 rounded-xl border space-y-1.5 ${
                strategyPreview.tone === 'amber'
                  ? 'bg-amber-50/70 border-amber-200'
                  : 'bg-emerald-50/70 border-emerald-200'
              }`}
            >
              <p className="text-xs font-bold text-[#03422A] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{strategyPreview.title}</span>
              </p>
              <p className="text-xs text-stone-700 leading-relaxed">{strategyPreview.detail}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-[#F9F8F4] border border-stone-200">
                <span className="text-[11px] text-stone-500 block">Adesão</span>
                <strong className="text-lg font-serif text-stone-900 tabular-nums">
                  {feedback.adherenceScore}/5
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-[#F9F8F4] border border-stone-200">
                <span className="text-[11px] text-stone-500 block">Satisfação</span>
                <strong className="text-lg font-serif text-stone-900 tabular-nums">
                  {feedback.satisfactionScore}/5
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-[#F9F8F4] border border-stone-200">
                <span className="text-[11px] text-stone-500 block">Dificuldade</span>
                <strong className="text-lg font-serif text-stone-900 tabular-nums">
                  {feedback.difficultyScore}/5
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-[#F9F8F4] border border-stone-200">
                <span className="text-[11px] text-stone-500 block">Fome</span>
                <strong className="text-lg font-serif text-stone-900 tabular-nums">
                  {feedback.hungerLevelScore ?? 3}/5
                </strong>
              </div>
              <div className="p-3 rounded-xl bg-[#F9F8F4] border border-stone-200 col-span-2 sm:col-span-1">
                <span className="text-[11px] text-stone-500 block">Energia/Sono</span>
                <strong className="text-lg font-serif text-stone-900 tabular-nums">
                  {feedback.energySleepScore ?? 4}/5
                </strong>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 text-xs text-stone-700 space-y-1.5">
              <p>
                <strong>Medidas:</strong> {formData.weightKg} kg → Meta {formData.targetWeightKg} kg · Treino: {formData.exerciseMinutesPerWeek} min/sem
              </p>
              <p>
                <strong>Refeição mais fácil:</strong> {feedback.easiestMeal} ({feedback.easiestMealReasons.length} motivo(s))
              </p>
              <p>
                <strong>Refeição mais difícil:</strong> {feedback.hardestMeal} ({feedback.hardestMealReasons.length} motivo(s))
              </p>
            </div>

            <div className="pt-2 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goTo(9)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Ajustar respostas</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onSubmitFullAssessment}
                className="px-6 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>{isSubmitting ? 'Gerando novo plano...' : 'Gerar minha nova dieta calibrada'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
