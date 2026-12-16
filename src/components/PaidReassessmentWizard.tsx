import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  Dumbbell,
  Droplets,
  Leaf,
  Send,
  Sparkles
} from 'lucide-react';
import { evaluateDataSanityLock } from '../shared/clinicalEngine';
import type {
  AssessmentInput,
  ReassessmentFeedback,
  ReassessmentTargetStatus,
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
  onSavePaidProgress?: (
    stepNumber: number,
    totalSteps: number,
    stepLabel: string,
    currentForm: AssessmentInput
  ) => void;
  isSubmitting: boolean;
}

const TOTAL_REASSESSMENT_STEPS = 11;

const REASSESSMENT_STEP_LABELS: Record<number, string> = {
  1: 'Reavaliação: Peso atual e meta',
  2: 'Reavaliação: Adesão semanal (0 a 10)',
  3: 'Reavaliação: Satisfação com a evolução',
  4: 'Reavaliação: Dificuldade da dieta',
  5: 'Reavaliação: Refeição mais fácil',
  6: 'Reavaliação: Refeição mais difícil',
  7: 'Reavaliação: Rotina de treinos',
  8: 'Reavaliação: Frutas, verduras, legumes e água',
  9: 'Reavaliação: Sinais do corpo e fim de semana',
  10: 'Reavaliação: Novidades clínicas e observações',
  11: 'Reavaliação: Revisão final'
};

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

const FRUITS_BARRIER_REASONS = [
  'Sem tempo para lavar, descascar ou picar no dia a dia',
  'Difícil de levar para o trabalho ou comer fora de casa',
  'Não gosto muito ou enjoei das opções sugeridas',
  'Custo elevado ou difícil de encontrar no mercado',
  'Acabei esquecendo de comer nos horários dos lanches'
];

const VEGGIES_BARRIER_REASONS = [
  'Sem tempo ou disposição para lavar e preparar saladas/legumes',
  'Como fora de casa e o restaurante tem poucas opções',
  'Não gosto do sabor/textura ou enjoei das opções',
  'Estragam rápido em casa ou pesaram no orçamento',
  'Esqueci ou deixei de lado na correria das refeições'
];

const WATER_BARRIER_REASONS = [
  'Esqueço de beber na correria do trabalho ou da rotina',
  'Não sinto sede e não tenho o hábito de beber água',
  'Não deixo garrafinha por perto quando saio de casa',
  'Evito beber muito para não precisar ir ao banheiro toda hora',
  'Acho sem graça beber só água pura (chás nos intervalos ajudariam)'
];

const TARGET_STATUS_OPTIONS: Array<{
  key: ReassessmentTargetStatus;
  label: string;
}> = [
  { key: 'sim', label: 'Sim, atingi quase todos os dias' },
  { key: 'parcial', label: 'Parcialmente (alguns dias sim, outros não)' },
  { key: 'nao', label: 'Não consegui atingir' }
];

function mapWeekly10ToScore5(val: number): 1 | 2 | 3 | 4 | 5 {
  if (val <= 2) return 1;
  if (val <= 4) return 2;
  if (val <= 6) return 3;
  if (val <= 8) return 4;
  return 5;
}

function describeWeeklyAdherence10(val: number): string {
  if (val <= 2) return 'Adesão muito baixa — precisamos simplificar a rotina e remover fricções.';
  if (val <= 4) return 'Adesão baixa (escapou vários dias) — vamos ajustar praticidade e saciedade.';
  if (val <= 6) return 'Adesão intermediária — boa base, mas há pontos claros para destravar.';
  if (val <= 8) return 'Boa adesão semanal — ritmo consistente com margem para ajuste fino.';
  return 'Excelente adesão (praticamente à risca) — ótimo fôlego para evoluir.';
}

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
    weeklyAdherence0to10: 8,
    satisfactionScore: 4,
    difficultyScore: 2,
    easiestMeal: '',
    easiestMealReasons: [],
    hardestMeal: '',
    hardestMealReasons: [],
    trainingChange: 'sem_mudanca',
    routineNotes: '',
    fruitsTargetMet: 'sim',
    fruitsBarrierReasons: [],
    veggiesTargetMet: 'sim',
    veggiesBarrierReasons: [],
    waterTargetMet: 'sim',
    waterBarrierReasons: [],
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
  onSavePaidProgress,
  isSubmitting
}) => {
  const currentStep = Math.min(TOTAL_REASSESSMENT_STEPS, Math.max(1, step));
  const progressPercent = Math.round((currentStep / TOTAL_REASSESSMENT_STEPS) * 100);

  const [stepError, setStepError] = useState<string | null>(null);
  const [reassessmentReviewConfirmed, setReassessmentReviewConfirmed] = useState(false);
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
    field:
      | 'easiestMealReasons'
      | 'hardestMealReasons'
      | 'fruitsBarrierReasons'
      | 'veggiesBarrierReasons'
      | 'waterBarrierReasons',
    reason: string
  ) => {
    const current = feedback[field] || [];
    const exists = current.includes(reason);
    const updated = exists ? current.filter(r => r !== reason) : [...current, reason];
    updateFeedback({ [field]: updated });
  };

  const weeklyScore10 =
    typeof feedback.weeklyAdherence0to10 === 'number'
      ? feedback.weeklyAdherence0to10
      : feedback.adherenceScore * 2;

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
    const missedCoreVolume =
      feedback.fruitsTargetMet === 'nao' ||
      feedback.veggiesTargetMet === 'nao' ||
      feedback.waterTargetMet === 'nao';

    if (
      weeklyScore10 >= 8 &&
      feedback.satisfactionScore >= 4 &&
      feedback.difficultyScore <= 2 &&
      !lowEnergyOrHighHunger &&
      !missedCoreVolume &&
      remaining >= 6
    ) {
      return {
        title: 'Ritmo Acelerado Seguro (até -35% TDEE · Proteína 1,8 g/kg)',
        tone: 'emerald' as const,
        detail: `Como você teve ótima adesão semanal (${weeklyScore10}/10), bateu frutas, verduras e água, manteve boa energia/fome e ainda tem ${remaining} kg até sua meta, vamos intensificar o déficit com segurança mantendo alto volume e proteção muscular.`
      };
    }
    if (feedback.difficultyScore >= 4 || weeklyScore10 <= 4 || lowEnergyOrHighHunger) {
      return {
        title: 'Ritmo de Alta Adesão, Energia e Saciedade',
        tone: 'amber' as const,
        detail: `Como o ciclo anterior apresentou mais fricção (adesão ${weeklyScore10}/10), fome ou queda de energia, vamos suavizar o déficit e reforçar praticidade em "${feedback.hardestMeal || 'sua refeição mais difícil'}" e nos pilares que faltaram.`
      };
    }
    return {
      title: 'Ritmo Calibrado Progressivo com Ajustes de Rotina',
      tone: 'stone' as const,
      detail: `Vamos recalibrar as calorias para o seu novo peso (${formData.weightKg} kg), preservar o que funcionou em "${feedback.easiestMeal || 'sua rotina'}" e ajustar "${feedback.hardestMeal || 'sua refeição mais difícil'}" junto aos pontos de frutas, vegetais e água.`
    };
  }, [feedback, weeklyScore10, formData.weightKg, formData.targetWeightKg]);

  const goTo = (next: number, latestForm?: AssessmentInput) => {
    const clamped = Math.min(TOTAL_REASSESSMENT_STEPS, Math.max(1, next));
    setStepError(null);
    setStep(clamped);
    onSavePaidProgress?.(
      clamped,
      TOTAL_REASSESSMENT_STEPS,
      REASSESSMENT_STEP_LABELS[clamped] || `Reavaliação etapa ${clamped}`,
      latestForm || formData
    );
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
    const nextForm: AssessmentInput = {
      ...formData,
      journeyType: 'reassessment',
      weightKg: w,
      targetWeightKg: t,
      recentWeightChange: recentChange,
      reassessmentFeedback: {
        ...(formData.reassessmentFeedback || createDefaultFeedback(prevWeight)),
        previousWeightKg: prevWeight
      }
    };
    setFormData(nextForm);
    goTo(2, nextForm);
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

        {/* ETAPA 2 — Adesão Semanal (Escala de 0 a 10) */}
        {currentStep === 2 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 2 · Adesão durante a semana</span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Em uma escala de 0 a 10, o quanto você conseguiu seguir a dieta durante a semana?
              </h2>
              <p className="text-sm text-stone-600">
                Seja 100% sincero(a): 0 significa que não conseguiu seguir e 10 significa que seguiu praticamente à risca. Essa nota calibra o ritmo do próximo plano.
              </p>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-6 sm:grid-cols-11 gap-2">
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(val => {
                  const selected = adherenceConfirmed && weeklyScore10 === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setAdherenceConfirmed(true);
                        updateFeedback({
                          weeklyAdherence0to10: val,
                          adherenceScore: mapWeekly10ToScore5(val)
                        });
                      }}
                      className={`py-3 rounded-xl border text-sm font-bold tabular-nums transition-colors ${
                        selected
                          ? 'border-[#03422A] bg-[#03422A] text-white'
                          : 'border-stone-200 hover:bg-stone-50 text-stone-800'
                      }`}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[11px] text-stone-500 px-0.5">
                <span>0 · Não consegui seguir</span>
                <span>10 · Segui à risca</span>
              </div>

              {adherenceConfirmed && (
                <div className="p-4 rounded-xl bg-[#F9F8F4] border border-[#03422A]/20 text-xs sm:text-sm text-stone-800">
                  <strong className="text-[#03422A] tabular-nums">Nota {weeklyScore10}/10:</strong>{' '}
                  {describeWeeklyAdherence10(weeklyScore10)}
                </div>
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
                    setStepError('Selecione uma nota de 0 a 10 sobre o quanto seguiu a dieta na semana.');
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

        {/* ETAPA 8 — Auditoria de Frutas, Verduras/Legumes e Consumo de Água */}
        {currentStep === 8 && (
          <div className="space-y-6">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A] inline-flex items-center gap-1.5">
                <Leaf className="w-3.5 h-3.5" />
                <span>Etapa 8 · Auditoria de Frutas, Verduras/Legumes e Água</span>
              </span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Você conseguiu atingir as porções de frutas, verduras/legumes e a meta de água?
              </h2>
              <p className="text-sm text-stone-600">
                Esses 3 pilares garantem saciedade, fibras e micronutrientes. Se algum não foi batido, vamos investigar o motivo exato para ajustar no seu novo plano.
              </p>
            </div>

            {/* 1. FRUTAS */}
            <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-stone-900">
                1. As quantidades e porções diárias de FRUTAS foram atingidas?
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {TARGET_STATUS_OPTIONS.map(opt => {
                  const active = (feedback.fruitsTargetMet || 'sim') === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        updateFeedback({
                          fruitsTargetMet: opt.key,
                          ...(opt.key === 'sim' ? { fruitsBarrierReasons: [] } : {})
                        })
                      }
                      className={`px-3 py-2.5 rounded-xl border text-xs font-semibold text-left sm:text-center transition-colors ${
                        active
                          ? 'border-[#03422A] bg-[#03422A] text-white'
                          : 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {feedback.fruitsTargetMet && feedback.fruitsTargetMet !== 'sim' && (
                <div className="pt-1 space-y-2">
                  <p className="text-[11px] font-semibold text-[#03422A]">
                    O que dificultou bater as frutas? (marque um ou mais motivos)
                  </p>
                  <div className="space-y-1.5">
                    {FRUITS_BARRIER_REASONS.map(reason => {
                      const checked = (feedback.fruitsBarrierReasons || []).includes(reason);
                      return (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => toggleReason('fruitsBarrierReasons', reason)}
                          className={`w-full px-3 py-2.5 rounded-lg border text-left text-xs flex items-center gap-2.5 transition-colors ${
                            checked
                              ? 'border-[#03422A] bg-white text-[#03422A] font-semibold'
                              : 'border-stone-200 bg-white/70 hover:bg-white text-stone-700'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#03422A] border-[#03422A] text-white'
                                : 'border-stone-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span>{reason}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 2. VERDURAS E LEGUMES */}
            <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-stone-900">
                2. As porções diárias de VERDURAS e LEGUMES foram atingidas?
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {TARGET_STATUS_OPTIONS.map(opt => {
                  const active = (feedback.veggiesTargetMet || 'sim') === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        updateFeedback({
                          veggiesTargetMet: opt.key,
                          ...(opt.key === 'sim' ? { veggiesBarrierReasons: [] } : {})
                        })
                      }
                      className={`px-3 py-2.5 rounded-xl border text-xs font-semibold text-left sm:text-center transition-colors ${
                        active
                          ? 'border-[#03422A] bg-[#03422A] text-white'
                          : 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {feedback.veggiesTargetMet && feedback.veggiesTargetMet !== 'sim' && (
                <div className="pt-1 space-y-2">
                  <p className="text-[11px] font-semibold text-[#03422A]">
                    O que dificultou comer verduras e legumes? (marque um ou mais motivos)
                  </p>
                  <div className="space-y-1.5">
                    {VEGGIES_BARRIER_REASONS.map(reason => {
                      const checked = (feedback.veggiesBarrierReasons || []).includes(reason);
                      return (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => toggleReason('veggiesBarrierReasons', reason)}
                          className={`w-full px-3 py-2.5 rounded-lg border text-left text-xs flex items-center gap-2.5 transition-colors ${
                            checked
                              ? 'border-[#03422A] bg-white text-[#03422A] font-semibold'
                              : 'border-stone-200 bg-white/70 hover:bg-white text-stone-700'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#03422A] border-[#03422A] text-white'
                                : 'border-stone-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span>{reason}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 3. CONSUMO DE ÁGUA */}
            <div className="p-4 rounded-xl bg-sky-50/50 border border-sky-200/80 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs sm:text-sm font-semibold text-stone-900 flex items-center gap-1.5">
                  <Droplets className="w-4 h-4 text-sky-700 shrink-0" />
                  <span>3. A meta diária de ÁGUA foi atingida?</span>
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-medium text-stone-600">Média atual:</span>
                  <select
                    value={formData.waterIntakeLiters}
                    onChange={e =>
                      setFormData(prev => ({
                        ...prev,
                        waterIntakeLiters: Number(e.target.value)
                      }))
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-sky-200 bg-white text-xs font-semibold text-stone-800 tabular-nums"
                  >
                    <option value={0.8}>~0,8 L/dia</option>
                    <option value={1.2}>~1,2 L/dia</option>
                    <option value={1.5}>~1,5 L/dia</option>
                    <option value={2.0}>~2,0 L/dia</option>
                    <option value={2.5}>~2,5 L/dia</option>
                    <option value={3.0}>~3,0 L/dia</option>
                    <option value={3.5}>~3,5 L/dia ou mais</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {TARGET_STATUS_OPTIONS.map(opt => {
                  const active = (feedback.waterTargetMet || 'sim') === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        updateFeedback({
                          waterTargetMet: opt.key,
                          ...(opt.key === 'sim'
                            ? { waterBarrierReasons: [] }
                            : { bowelHydrationStatus: 'agua_baixa' })
                        })
                      }
                      className={`px-3 py-2.5 rounded-xl border text-xs font-semibold text-left sm:text-center transition-colors ${
                        active
                          ? 'border-[#03422A] bg-[#03422A] text-white'
                          : 'border-stone-200 bg-white hover:bg-stone-50 text-stone-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {feedback.waterTargetMet && feedback.waterTargetMet !== 'sim' && (
                <div className="pt-1 space-y-2">
                  <p className="text-[11px] font-semibold text-sky-900">
                    O que dificultou beber água todos os dias? (marque um ou mais motivos)
                  </p>
                  <div className="space-y-1.5">
                    {WATER_BARRIER_REASONS.map(reason => {
                      const checked = (feedback.waterBarrierReasons || []).includes(reason);
                      return (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => toggleReason('waterBarrierReasons', reason)}
                          className={`w-full px-3 py-2.5 rounded-lg border text-left text-xs flex items-center gap-2.5 transition-colors ${
                            checked
                              ? 'border-[#03422A] bg-white text-[#03422A] font-semibold'
                              : 'border-sky-200/80 bg-white/80 hover:bg-white text-stone-700'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#03422A] border-[#03422A] text-white'
                                : 'border-stone-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span>{reason}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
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
                onClick={() => goTo(7)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (
                    feedback.fruitsTargetMet &&
                    feedback.fruitsTargetMet !== 'sim' &&
                    (!feedback.fruitsBarrierReasons || feedback.fruitsBarrierReasons.length === 0)
                  ) {
                    setStepError('Marque pelo menos um motivo pelo qual as porções de frutas não foram totalmente atingidas.');
                    return;
                  }
                  if (
                    feedback.veggiesTargetMet &&
                    feedback.veggiesTargetMet !== 'sim' &&
                    (!feedback.veggiesBarrierReasons || feedback.veggiesBarrierReasons.length === 0)
                  ) {
                    setStepError('Marque pelo menos um motivo pelo qual verduras e legumes não foram totalmente atingidos.');
                    return;
                  }
                  if (
                    feedback.waterTargetMet &&
                    feedback.waterTargetMet !== 'sim' &&
                    (!feedback.waterBarrierReasons || feedback.waterBarrierReasons.length === 0)
                  ) {
                    setStepError('Marque pelo menos um motivo pelo qual a meta de água não foi totalmente atingida.');
                    return;
                  }
                  goTo(9);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 9 — Evolução do PAN, Fim de Semana e Sinais do Corpo */}
        {currentStep === 9 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">
                Etapa 9 · Evolução do PAN e sinais fisiológicos
              </span>
              <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-stone-900">
                Como seu corpo e sua barreira principal responderam neste ciclo?
              </h2>
              <p className="text-sm text-stone-600">
                Esses sinais ajudam a ajustar fome, sono, intestino e finais de semana como em uma consulta completa de retorno.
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
                  Intestino e conforto digestivo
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
                onClick={() => goTo(8)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
              <button
                type="button"
                onClick={() => goTo(10)}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Continuar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 10 — Atualização de Preferências, Refeições e Segurança */}
        {currentStep === 10 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A]">Etapa 10 · Ajuste fino do cardápio</span>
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
                onClick={() => goTo(9)}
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
                  goTo(11);
                }}
                className="px-6 py-2.5 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span>Ver resumo da calibração</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 11 — Resumo da Estratégia Individualizada & Envio */}
        {currentStep === 11 && (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#03422A] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Etapa 11 · Calibração pronta para o novo ciclo</span>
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
                <span className="text-[11px] text-stone-500 block">Adesão Semanal</span>
                <strong className="text-lg font-serif text-[#03422A] tabular-nums">
                  {weeklyScore10}/10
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
              <div className="flex items-center justify-between gap-2 pb-1">
                <strong className="text-stone-900">Resumo das respostas da Reavaliação</strong>
                <button
                  type="button"
                  onClick={() => goTo(1)}
                  className="text-[#03422A] font-semibold hover:underline"
                >
                  Editar peso/meta
                </button>
              </div>
              <p>
                <strong>Contato:</strong> {formData.memberName} · {formData.email}
                {formData.whatsapp ? ` · ${formData.whatsapp}` : ''}
              </p>
              <p>
                <strong>Medidas:</strong> {formData.weightKg} kg → Meta {formData.targetWeightKg} kg · Treino: {formData.exerciseMinutesPerWeek} min/sem · Água: {formData.waterIntakeLiters} L/dia
              </p>
              <p>
                <strong>Pilares de volume e hidratação:</strong> Frutas ({feedback.fruitsTargetMet || 'sim'}) · Verduras/Legumes ({feedback.veggiesTargetMet || 'sim'}) · Água ({feedback.waterTargetMet || 'sim'})
              </p>
              <p>
                <strong>Refeição mais fácil:</strong> {feedback.easiestMeal} ({feedback.easiestMealReasons.length} motivo(s))
              </p>
              <p>
                <strong>Refeição mais difícil:</strong> {feedback.hardestMeal} ({feedback.hardestMealReasons.length} motivo(s))
              </p>
            </div>

            <label
              className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-colors ${
                reassessmentReviewConfirmed
                  ? 'border-[#03422A] bg-emerald-50/70'
                  : 'border-stone-300 bg-white hover:bg-stone-50'
              }`}
            >
              <input
                type="checkbox"
                checked={reassessmentReviewConfirmed}
                onChange={e => {
                  setStepError(null);
                  setReassessmentReviewConfirmed(e.target.checked);
                }}
                className="mt-0.5 h-4 w-4 rounded border-stone-300 text-[#03422A] focus:ring-[#03422A]"
              />
              <span className="text-xs text-stone-800 leading-relaxed">
                <strong>OK, revisei minha reavaliação:</strong> confirmo que meu novo peso, adesão e observações acima estão corretos para recalibrar meu Plano Alimentar.
              </span>
            </label>

            {stepError && (
              <p className="text-xs text-rose-700 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{stepError}</span>
              </p>
            )}

            <div className="pt-2 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goTo(10)}
                className="px-5 py-2.5 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Ajustar respostas</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  if (!reassessmentReviewConfirmed) {
                    setStepError(
                      'Marque a caixa acima confirmando que revisou suas informações antes de gerar a nova dieta.'
                    );
                    return;
                  }
                  setStepError(null);
                  void onSubmitFullAssessment();
                }}
                className="px-6 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>{isSubmitting ? 'Gerando novo plano...' : 'Confirmar e gerar minha nova dieta'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
