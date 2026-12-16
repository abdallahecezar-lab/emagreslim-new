import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Edit3,
  FileText,
  Mail,
  Save,
  Search,
  Send,
  ShieldAlert,
  Trash2
} from 'lucide-react';
import { computeFreeMappingAnalysis } from '../shared/clinicalEngine';
import type { AssessmentRecord } from '../shared/types';
import {
  exportAssessmentAnswersPdf,
  exportAssessmentPlanPdf,
  exportFreeMappingPdf,
  exportOnePageFridgePdf
} from '../utils/pdfExport';

interface ClinicalQueueViewProps {
  assessments: AssessmentRecord[];
  selectedReviewId: string;
  setSelectedReviewId: (id: string) => void;
  nowTick: number;
  onSendClarification: (assessmentId: string, question: string) => Promise<void>;
  onApproveAndRelease: (
    assessmentId: string,
    payload: {
      reviewedByCrn: string;
      targetKcal: number;
      proteinG: number;
      waterTargetMl: number;
      manualPlanText: string;
      nutritionistClinicalNote: string;
    }
  ) => Promise<void>;
  onUpdatePatientInput: (
    assessmentId: string,
    payload: Record<string, unknown>
  ) => Promise<void>;
  onCancelDiet?: (assessmentId: string) => Promise<void>;
  onDeleteAssessment?: (assessmentId: string) => Promise<void>;
  initialDetailTab?: 'decision' | 'answers' | 'edit';
  initialDetailTabKey?: number;
}

const ADMIN_HEALTH_CONDITION_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'nenhuma', label: 'Nenhuma condição clínica' },
  { key: 'diabetes_tipo_1', label: 'Diabetes Tipo 1' },
  { key: 'diabetes_tipo_2', label: 'Diabetes Tipo 2' },
  { key: 'hipertensao', label: 'Hipertensão Arterial' },
  { key: 'doenca_renal', label: 'Doença Renal' },
  { key: 'doenca_hepatica', label: 'Doença Hepática' },
  { key: 'doenca_cardiaca', label: 'Doença Cardíaca' },
  { key: 'doenca_gi_ativa', label: 'Doença Gastrointestinal Ativa' },
  { key: 'cancer_tratamento', label: 'Câncer em Tratamento' }
];

const DEFAULT_MANUAL_PLAN = `• Café da Manhã (06:30): 1 Pão francês (50g · TACO Cód. 72) + 2 Ovos cozidos (90g · TACO Cód. 475) + Café sem açúcar.
• Lanche da Manhã (09:30): 1 Banana prata (65g · TACO Cód. 176) + 2 col. sopa de Aveia (30g · TACO Cód. 14).
• Almoço (12:30): 4 col. sopa Arroz cozido (100g · TACO Cód. 6) + 1 concha Feijão carioca (86g · TACO Cód. 521) + 1 Filé de frango grelhado (100g · TACO Cód. 412) + Salada verde.
• Lanche da Tarde (16:30): 1 copo Leite desnatado (240ml · TACO Cód. 455) + 1 fruta.
• Jantar (20:00): 140g Batata inglesa cozida (TACO Cód. 95) + 100g Frango grelhado + Legumes.`;

export const ClinicalQueueView: React.FC<ClinicalQueueViewProps> = ({
  assessments,
  selectedReviewId,
  setSelectedReviewId,
  nowTick,
  onSendClarification,
  onApproveAndRelease,
  onUpdatePatientInput,
  onCancelDiet,
  onDeleteAssessment,
  initialDetailTab,
  initialDetailTabKey
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [detailTab, setDetailTab] = useState<'decision' | 'answers' | 'edit'>(
    initialDetailTab || 'decision'
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmCancelDietId, setConfirmCancelDietId] = useState<string | null>(null);
  const [isCancellingDiet, setIsCancellingDiet] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [clarificationText, setClarificationText] = useState('');
  const [crn, setCrn] = useState('CRN-3 00000');
  const [manualKcal, setManualKcal] = useState(1850);
  const [manualProteinG, setManualProteinG] = useState(145);
  const [manualWaterMl, setManualWaterMl] = useState(2800);
  const [manualPlanText, setManualPlanText] = useState(DEFAULT_MANUAL_PLAN);
  const [clinicalNote, setClinicalNote] = useState('');

  // Estado de edição de cadastro (correção de erros / alergias / intolerâncias / geração de nova dieta)
  const [editMemberName, setEditMemberName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editWhatsapp, setEditWhatsapp] = useState('');
  const [editSex, setEditSex] = useState<'feminino' | 'masculino'>('feminino');
  const [editAge, setEditAge] = useState('');
  const [editWeightKg, setEditWeightKg] = useState('');
  const [editHeightCm, setEditHeightCm] = useState('');
  const [editTargetWeightKg, setEditTargetWeightKg] = useState('');
  const [editExerciseMin, setEditExerciseMin] = useState('');
  const [editWaterLiters, setEditWaterLiters] = useState('');
  const [editMedications, setEditMedications] = useState('');
  const [editAllergies, setEditAllergies] = useState('');
  const [editIntolerances, setEditIntolerances] = useState('');
  const [editDietaryPreference, setEditDietaryPreference] = useState<'onivoro' | 'vegetariano' | 'vegano'>('onivoro');
  const [editPreferredMealCount, setEditPreferredMealCount] = useState<3 | 4 | 5 | 6>(5);
  const [editHungerPeakTime, setEditHungerPeakTime] = useState<'manha' | 'almoco' | 'tarde_noite' | 'madrugada_pos_turno'>('tarde_noite');
  const [editHealthConditions, setEditHealthConditions] = useState<string[]>(['nenhuma']);
  const [editPregnantOrBreastfeeding, setEditPregnantOrBreastfeeding] = useState(false);
  const [editBariatricHistory, setEditBariatricHistory] = useState(false);
  const [editFluidRestriction, setEditFluidRestriction] = useState(false);
  const [editHasFridge, setEditHasFridge] = useState(true);
  const [editHasMicrowave, setEditHasMicrowave] = useState(true);
  const [editBudgetPriority, setEditBudgetPriority] = useState(false);
  const [editKeepFoods, setEditKeepFoods] = useState('');
  const [editAvoidFoods, setEditAvoidFoods] = useState('');
  const [releaseIfEligible, setReleaseIfEligible] = useState(true);
  const [resendPlanEmail, setResendPlanEmail] = useState(true);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const filteredAssessments = useMemo(() => {
    return assessments.filter(item => {
      if (statusFilter === 'pending') {
        const isPending = item.status === 'awaiting_review' || item.status === 'awaiting_member_clarification';
        if (!isPending) return false;
      } else if (statusFilter === 'completed' && item.status !== 'completed') {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.memberName.toLowerCase().includes(q) ||
          item.email.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [assessments, statusFilter, searchQuery]);

  const selectedAssessment = useMemo(
    () => assessments.find(a => a.id === selectedReviewId) || filteredAssessments[0] || assessments[0],
    [assessments, filteredAssessments, selectedReviewId]
  );

  useEffect(() => {
    if (initialDetailTab) {
      setDetailTab(initialDetailTab);
    }
  }, [initialDetailTab, initialDetailTabKey]);

  useEffect(() => {
    if (!selectedAssessment) return;
    const inp = selectedAssessment.input;
    setEditMemberName(inp.memberName || '');
    setEditEmail(inp.email || '');
    setEditWhatsapp(inp.whatsapp || '');
    setEditSex(inp.sex === 'masculino' ? 'masculino' : 'feminino');
    setEditAge(String(inp.age ?? ''));
    setEditWeightKg(String(inp.weightKg ?? ''));
    setEditHeightCm(String(inp.heightCm ?? ''));
    setEditTargetWeightKg(String(inp.targetWeightKg ?? ''));
    setEditExerciseMin(String(inp.exerciseMinutesPerWeek ?? 0));
    setEditWaterLiters(String(inp.waterIntakeLiters ?? 2));
    setEditMedications(inp.medications || '');
    setEditAllergies(inp.allergies || '');
    setEditIntolerances(inp.intolerances || '');
    setEditDietaryPreference(
      inp.dietaryPreference === 'vegetariano' || inp.dietaryPreference === 'vegano'
        ? inp.dietaryPreference
        : 'onivoro'
    );
    const mealCount = Number(inp.preferredMealCount);
    setEditPreferredMealCount(
      mealCount === 3 || mealCount === 4 || mealCount === 5 || mealCount === 6 ? mealCount : 5
    );
    setEditHungerPeakTime(
      inp.hungerPeakTime === 'manha' ||
        inp.hungerPeakTime === 'almoco' ||
        inp.hungerPeakTime === 'tarde_noite' ||
        inp.hungerPeakTime === 'madrugada_pos_turno'
        ? inp.hungerPeakTime
        : 'tarde_noite'
    );
    setEditHealthConditions(
      Array.isArray(inp.healthConditions) && inp.healthConditions.length > 0
        ? inp.healthConditions
        : ['nenhuma']
    );
    setEditPregnantOrBreastfeeding(Boolean(inp.pregnantOrBreastfeeding));
    setEditBariatricHistory(Boolean(inp.bariatricHistory));
    setEditFluidRestriction(Boolean(inp.fluidRestriction));
    setEditHasFridge(inp.hasFridge !== false);
    setEditHasMicrowave(inp.hasMicrowave !== false);
    setEditBudgetPriority(Boolean(inp.budgetPriority));
    setEditKeepFoods(inp.keepFoods || '');
    setEditAvoidFoods(inp.avoidFoods || '');
    setReleaseIfEligible(true);
    setResendPlanEmail(true);
    setConfirmCancelDietId(null);
  }, [selectedAssessment?.id, selectedAssessment?.editedByAdminAt, selectedAssessment?.status]);

  const toggleEditHealthCondition = (key: string) => {
    setEditHealthConditions(prev => {
      if (key === 'nenhuma') return ['nenhuma'];
      const withoutNone = prev.filter(c => c !== 'nenhuma');
      const exists = withoutNone.includes(key);
      const updated = exists ? withoutNone.filter(c => c !== key) : [...withoutNone, key];
      return updated.length === 0 ? ['nenhuma'] : updated;
    });
  };

  const handleSavePatientEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssessment) return;
    setIsSavingEdit(true);
    try {
      await onUpdatePatientInput(selectedAssessment.id, {
        memberName: editMemberName.trim(),
        email: editEmail.trim(),
        whatsapp: editWhatsapp.trim(),
        sex: editSex,
        age: Number(editAge),
        weightKg: Number(editWeightKg),
        heightCm: Number(editHeightCm),
        targetWeightKg: Number(editTargetWeightKg),
        exerciseMinutesPerWeek: Number(editExerciseMin),
        waterIntakeLiters: Number(editWaterLiters),
        medications: editMedications.trim(),
        allergies: editAllergies.trim(),
        intolerances: editIntolerances.trim(),
        dietaryPreference: editDietaryPreference,
        preferredMealCount: editPreferredMealCount,
        hungerPeakTime: editHungerPeakTime,
        healthConditions: editHealthConditions,
        pregnantOrBreastfeeding: editPregnantOrBreastfeeding,
        bariatricHistory: editBariatricHistory,
        fluidRestriction: editFluidRestriction,
        hasFridge: editHasFridge,
        hasMicrowave: editHasMicrowave,
        budgetPriority: editBudgetPriority,
        keepFoods: editKeepFoods.trim(),
        avoidFoods: editAvoidFoods.trim(),
        releaseIfEligible,
        resendPlanEmail
      });
      setDetailTab('decision');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const getSlaCountdown = (slaDueAtIso: string) => {
    const diffMs = new Date(slaDueAtIso).getTime() - nowTick;
    if (diffMs <= 0) {
      return { text: 'Prazo 24h excedido · Ação manual obrigatória', isRisk: true, isOverdue: true };
    }
    const totalMinutes = Math.floor(diffMs / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return {
      text: `${hours}h ${String(minutes).padStart(2, '0')}m restantes`,
      isRisk: hours < 4,
      isOverdue: false
    };
  };

  const getStatusLabel = (status: AssessmentRecord['status']) => {
    switch (status) {
      case 'completed':
        return 'Liberado';
      case 'awaiting_member_clarification':
        return 'Aguardando Membro';
      case 'emergency_redirect':
        return 'Urgência Médica';
      default:
        return 'Pendente 24h';
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Lista da Fila */}
        <aside className="lg:col-span-4 bg-white border border-stone-200 rounded-xl p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-serif font-semibold text-stone-900">
              Fila de Revisão Clínica (24h)
            </h2>
            <p className="text-xs text-stone-500 leading-relaxed">
              Contagem de 24 horas corridas após envio definitivo. Nenhum caso pendente expira ou libera automaticamente.
            </p>
          </div>

          {/* Filtros e busca */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar por nome, e-mail ou ID..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-stone-300 text-xs"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg border border-stone-200 text-xs">
              {[
                { key: 'all', label: 'Todos' },
                { key: 'pending', label: 'Pendentes' },
                { key: 'completed', label: 'Liberados' }
              ].map(tab => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key as typeof statusFilter)}
                  className={`flex-1 py-1.5 rounded-md font-medium transition-colors ${
                    statusFilter === tab.key
                      ? 'bg-white text-stone-900 shadow-sm'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredAssessments.length === 0 ? (
            <div className="p-6 text-center border border-stone-200 rounded-xl bg-[#F9F8F4] text-xs text-stone-500">
              Nenhuma avaliação encontrada para o filtro selecionado.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredAssessments.map(item => {
                const sla = getSlaCountdown(item.slaDueAt);
                const selected = selectedAssessment?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedReviewId(item.id)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors space-y-1.5 ${
                      selected
                        ? 'bg-[#03422A] text-white border-[#03422A]'
                        : 'bg-[#F9F8F4] hover:bg-stone-100 border-stone-200 text-stone-900'
                    }`}
                  >
                    <div className="flex justify-between items-center text-[11px] font-mono tabular-nums">
                      <span className={selected ? 'text-emerald-200' : 'text-stone-500'}>
                        {item.id} · #{item.assessmentNumber}
                      </span>
                      <span
                        className={`font-sans font-semibold ${
                          selected
                            ? 'text-emerald-200'
                            : item.status === 'completed'
                              ? 'text-[#03422A]'
                              : item.status === 'emergency_redirect'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                        }`}
                      >
                        {getStatusLabel(item.status)}
                      </span>
                    </div>

                    <p className="font-semibold text-sm">{item.memberName}</p>
                    <p className={`text-xs truncate ${selected ? 'text-emerald-100/90' : 'text-stone-500'}`}>
                      {item.email}
                    </p>

                    {item.unusualDataFlags && item.unusualDataFlags.length > 0 && (
                      <p
                        className={`text-[11px] font-semibold flex items-center gap-1 ${
                          selected ? 'text-amber-300' : 'text-rose-700'
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>Dados incomuns · conferir digitação</span>
                      </p>
                    )}

                    {(item.status === 'awaiting_review' || item.status === 'awaiting_member_clarification') && (
                      <div
                        className={`pt-2 border-t text-[11px] font-medium flex items-center gap-1.5 tabular-nums ${
                          selected
                            ? 'border-emerald-800 text-amber-200'
                            : sla.isRisk
                              ? 'border-stone-200 text-rose-700'
                              : 'border-stone-200 text-amber-800'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>{sla.text}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Área Principal do Prontuário e Decisão */}
        {selectedAssessment ? (
          <div className="lg:col-span-8 bg-white border border-stone-200 rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
              <div className="space-y-1">
                <span className="text-xs font-mono text-stone-500 tabular-nums">
                  {selectedAssessment.id} · Pedido {selectedAssessment.orderId}
                </span>
                <h3 className="text-2xl font-serif font-semibold text-stone-900">
                  {selectedAssessment.memberName}
                </h3>
                <p className="text-xs text-stone-600 tabular-nums">
                  E-mail confirmado: <strong>{selectedAssessment.email}</strong> · {selectedAssessment.input.age} anos · {selectedAssessment.input.weightKg} kg · {selectedAssessment.input.heightCm} cm · IMC {selectedAssessment.engineResult.anthropometry.bmi ?? 'N/D'} kg/m²
                </p>
              </div>

              <div className="flex flex-col items-end gap-2">
                {selectedAssessment.status !== 'completed' && selectedAssessment.status !== 'emergency_redirect' && (
                  <div className="text-right text-xs tabular-nums">
                    <span className="block font-semibold text-amber-800">
                      {getSlaCountdown(selectedAssessment.slaDueAt).text}
                    </span>
                    <span className="text-stone-500">Limite 24h corridas</span>
                  </div>
                )}

                {onDeleteAssessment && (
                  confirmDeleteId === selectedAssessment.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={async () => {
                          setIsDeleting(true);
                          try {
                            await onDeleteAssessment(selectedAssessment.id);
                            setConfirmDeleteId(null);
                          } finally {
                            setIsDeleting(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-semibold transition-colors disabled:opacity-50"
                      >
                        {isDeleting ? 'Excluindo...' : 'Confirmar exclusão'}
                      </button>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 text-[11px] font-medium"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedAssessment.id)}
                      className="px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-medium flex items-center gap-1 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Excluir registro</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {selectedAssessment.unusualDataFlags && selectedAssessment.unusualDataFlags.length > 0 && (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs text-amber-950">
                <div className="space-y-1.5">
                  <p className="font-semibold text-amber-900 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Cadastro retido por valores incomuns / possível erro de digitação</span>
                  </p>
                  <ul className="list-disc list-inside space-y-0.5 text-amber-900">
                    {selectedAssessment.unusualDataFlags.map((flag, i) => (
                      <li key={i}>{flag}</li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailTab('edit')}
                  className="px-3.5 py-2 rounded-lg bg-amber-900 hover:bg-amber-950 text-white font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Corrigir Dados</span>
                </button>
              </div>
            )}

            {/* Ações rápidas de PDF + Abas do Prontuário */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F9F8F4] border border-stone-200 rounded-xl p-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-white border border-stone-200 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setDetailTab('decision')}
                  className={`px-3 py-1.5 rounded-md font-semibold transition-colors ${
                    detailTab === 'decision'
                      ? 'bg-[#03422A] text-white'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Prontuário e Decisão
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('answers')}
                  className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-colors ${
                    detailTab === 'answers'
                      ? 'bg-[#03422A] text-white'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  <span>Todas as Respostas</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('edit')}
                  className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-colors ${
                    detailTab === 'edit'
                      ? 'bg-[#03422A] text-white'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Editar Dados</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onCancelDiet && selectedAssessment.status === 'completed' && (
                  confirmCancelDietId === selectedAssessment.id ? (
                    <div className="flex items-center gap-1.5 bg-amber-50 border border-amber-300 rounded-lg px-2 py-1">
                      <button
                        type="button"
                        disabled={isCancellingDiet}
                        onClick={async () => {
                          setIsCancellingDiet(true);
                          try {
                            await onCancelDiet(selectedAssessment.id);
                            setConfirmCancelDietId(null);
                            setDetailTab('edit');
                          } finally {
                            setIsCancellingDiet(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        {isCancellingDiet ? 'Cancelando...' : 'Confirmar cancelamento e editar'}
                      </button>
                      <button
                        type="button"
                        disabled={isCancellingDiet}
                        onClick={() => setConfirmCancelDietId(null)}
                        className="px-2 py-1 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium"
                      >
                        Voltar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelDietId(selectedAssessment.id)}
                      title="Cancela e bloqueia a dieta atual para o paciente, abrindo o formulário para corrigir os dados e gerar uma nova dieta"
                      className="px-3 py-1.5 rounded-lg border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Cancelar Dieta e Editar</span>
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={() => exportAssessmentAnswersPdf(selectedAssessment)}
                  className="px-3 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF das Respostas</span>
                </button>

                {selectedAssessment.engineResult.prescription && (
                  <>
                    <button
                      type="button"
                      onClick={() => exportOnePageFridgePdf(selectedAssessment)}
                      className="px-3 py-1.5 rounded-lg border border-[#03422A] bg-[#03422A]/[0.05] text-[#03422A] hover:bg-[#03422A]/10 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF Resumido (1 Folha)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => exportAssessmentPlanPdf(selectedAssessment)}
                      className="px-3 py-1.5 rounded-lg border border-[#03422A] text-[#03422A] hover:bg-[#03422A]/5 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF da Dieta</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() =>
                    exportFreeMappingPdf(
                      selectedAssessment.input,
                      computeFreeMappingAnalysis(selectedAssessment.input)
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF Avaliação Inicial</span>
                </button>
              </div>
            </div>

            {detailTab === 'answers' ? (
              <div className="space-y-4 text-xs text-stone-700">
                {/* 1. Identificação & Antropometria */}
                <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-2">
                  <h4 className="font-serif font-semibold text-sm text-stone-900">
                    1. Identificação, Jornada e Antropometria
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 tabular-nums">
                    <p><strong>Tipo de jornada:</strong> {selectedAssessment.input.journeyType === 'reassessment' ? 'Reavaliação Pós-Dieta' : 'Primeira Avaliação'}</p>
                    <p><strong>WhatsApp:</strong> {selectedAssessment.input.whatsapp || 'Não informado'}</p>
                    <p><strong>Sexo biológico:</strong> {selectedAssessment.input.sex === 'feminino' ? 'Feminino' : 'Masculino'}</p>
                    <p><strong>Idade:</strong> {selectedAssessment.input.age} anos</p>
                    <p><strong>Peso atual / Meta:</strong> {selectedAssessment.input.weightKg} kg → {selectedAssessment.input.targetWeightKg} kg</p>
                    <p><strong>Altura / IMC:</strong> {selectedAssessment.input.heightCm} cm · IMC {selectedAssessment.engineResult.anthropometry.bmi ?? 'N/D'} kg/m²</p>
                    <p><strong>Evolução recente do peso:</strong> {selectedAssessment.input.recentWeightChange}</p>
                    <p><strong>Foco principal:</strong> {selectedAssessment.input.goalDescription || 'Não informado'}</p>
                  </div>
                </div>

                {/* 2. Feedback de Reavaliação (quando aplicável) */}
                {selectedAssessment.input.reassessmentFeedback && (
                  <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
                    <h4 className="font-serif font-semibold text-sm text-[#03422A]">
                      2. Feedback da Dieta Anterior (Reavaliação Individualizada)
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 tabular-nums">
                      <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                        <span className="text-[11px] text-stone-500 block">Adesão semanal à dieta</span>
                        <strong className="text-base text-[#03422A]">
                          {typeof selectedAssessment.input.reassessmentFeedback.weeklyAdherence0to10 === 'number'
                            ? `${selectedAssessment.input.reassessmentFeedback.weeklyAdherence0to10} / 10`
                            : `${selectedAssessment.input.reassessmentFeedback.adherenceScore} / 5`}
                        </strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                        <span className="text-[11px] text-stone-500 block">Satisfação com resultados</span>
                        <strong className="text-base text-[#03422A]">
                          {selectedAssessment.input.reassessmentFeedback.satisfactionScore} / 5
                        </strong>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white border border-emerald-200">
                        <span className="text-[11px] text-stone-500 block">Grau de dificuldade</span>
                        <strong className="text-base text-[#03422A]">
                          {selectedAssessment.input.reassessmentFeedback.difficultyScore} / 5
                        </strong>
                      </div>
                    </div>

                    {(selectedAssessment.input.reassessmentFeedback.fruitsTargetMet ||
                      selectedAssessment.input.reassessmentFeedback.veggiesTargetMet ||
                      selectedAssessment.input.reassessmentFeedback.waterTargetMet) && (
                      <div className="p-3 rounded-lg bg-white border border-emerald-200/90 space-y-1.5 text-xs">
                        <span className="font-semibold text-[#03422A] block">
                          Auditoria de Volume Alimentar e Hidratação (Frutas, Verduras/Legumes e Água)
                        </span>
                        {selectedAssessment.input.reassessmentFeedback.fruitsTargetMet && (
                          <p>
                            <strong>Frutas (porções diárias):</strong>{' '}
                            <span className="uppercase font-semibold">
                              {selectedAssessment.input.reassessmentFeedback.fruitsTargetMet}
                            </span>
                            {selectedAssessment.input.reassessmentFeedback.fruitsBarrierReasons &&
                            selectedAssessment.input.reassessmentFeedback.fruitsBarrierReasons.length > 0
                              ? ` — Motivos: ${selectedAssessment.input.reassessmentFeedback.fruitsBarrierReasons.join(' · ')}`
                              : ''}
                          </p>
                        )}
                        {selectedAssessment.input.reassessmentFeedback.veggiesTargetMet && (
                          <p>
                            <strong>Verduras e legumes (volume diário):</strong>{' '}
                            <span className="uppercase font-semibold">
                              {selectedAssessment.input.reassessmentFeedback.veggiesTargetMet}
                            </span>
                            {selectedAssessment.input.reassessmentFeedback.veggiesBarrierReasons &&
                            selectedAssessment.input.reassessmentFeedback.veggiesBarrierReasons.length > 0
                              ? ` — Motivos: ${selectedAssessment.input.reassessmentFeedback.veggiesBarrierReasons.join(' · ')}`
                              : ''}
                          </p>
                        )}
                        {selectedAssessment.input.reassessmentFeedback.waterTargetMet && (
                          <p>
                            <strong>Consumo de água ({selectedAssessment.input.waterIntakeLiters} L/dia):</strong>{' '}
                            <span className="uppercase font-semibold">
                              {selectedAssessment.input.reassessmentFeedback.waterTargetMet}
                            </span>
                            {selectedAssessment.input.reassessmentFeedback.waterBarrierReasons &&
                            selectedAssessment.input.reassessmentFeedback.waterBarrierReasons.length > 0
                              ? ` — Motivos: ${selectedAssessment.input.reassessmentFeedback.waterBarrierReasons.join(' · ')}`
                              : ''}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="space-y-1.5 pt-1">
                      {typeof selectedAssessment.input.reassessmentFeedback.previousWeightKg === 'number' && (
                        <p className="tabular-nums">
                          <strong>Peso do ciclo anterior:</strong> {selectedAssessment.input.reassessmentFeedback.previousWeightKg} kg
                          {' '}({(selectedAssessment.input.weightKg - selectedAssessment.input.reassessmentFeedback.previousWeightKg).toFixed(1)} kg de variação)
                        </p>
                      )}
                      <p>
                        <strong>Refeição mais fácil:</strong> {selectedAssessment.input.reassessmentFeedback.easiestMeal}
                      </p>
                      <p>
                        <strong>Por que foi mais fácil:</strong>{' '}
                        {selectedAssessment.input.reassessmentFeedback.easiestMealReasons.join(' · ') || 'Não detalhado'}
                      </p>
                      <p>
                        <strong>Refeição mais difícil:</strong> {selectedAssessment.input.reassessmentFeedback.hardestMeal}
                      </p>
                      <p>
                        <strong>Por que foi mais difícil:</strong>{' '}
                        {selectedAssessment.input.reassessmentFeedback.hardestMealReasons.join(' · ') || 'Não detalhado'}
                      </p>
                      <p>
                        <strong>Alteração na rotina de treinos:</strong> {selectedAssessment.input.reassessmentFeedback.trainingChange}
                        {selectedAssessment.input.reassessmentFeedback.routineNotes
                          ? ` — ${selectedAssessment.input.reassessmentFeedback.routineNotes}`
                          : ''}
                      </p>
                      {selectedAssessment.input.reassessmentFeedback.panBarrierProgress && (
                        <p>
                          <strong>Evolução da barreira PAN:</strong>{' '}
                          {selectedAssessment.input.reassessmentFeedback.panBarrierProgress}
                        </p>
                      )}
                      {selectedAssessment.input.reassessmentFeedback.weekendAdherence && (
                        <p>
                          <strong>Adesão nos finais de semana:</strong>{' '}
                          {selectedAssessment.input.reassessmentFeedback.weekendAdherence}
                        </p>
                      )}
                      {(selectedAssessment.input.reassessmentFeedback.hungerLevelScore ||
                        selectedAssessment.input.reassessmentFeedback.energySleepScore) && (
                        <p className="tabular-nums">
                          <strong>Sinais fisiológicos:</strong>{' '}
                          Saciedade/fome {selectedAssessment.input.reassessmentFeedback.hungerLevelScore ?? '—'}/5 · Energia e sono {selectedAssessment.input.reassessmentFeedback.energySleepScore ?? '—'}/5
                        </p>
                      )}
                      {selectedAssessment.input.reassessmentFeedback.bowelHydrationStatus && (
                        <p>
                          <strong>Intestino e hidratação:</strong>{' '}
                          {selectedAssessment.input.reassessmentFeedback.bowelHydrationStatus}
                        </p>
                      )}
                      {selectedAssessment.input.reassessmentFeedback.bodyMeasuresProgress && (
                        <p>
                          <strong>Medidas e sinais fora da balança:</strong>{' '}
                          {selectedAssessment.input.reassessmentFeedback.bodyMeasuresProgress}
                        </p>
                      )}
                      {selectedAssessment.input.reassessmentFeedback.substitutionsUsed && (
                        <p>
                          <strong>Uso das substituições equivalentes:</strong>{' '}
                          {selectedAssessment.input.reassessmentFeedback.substitutionsUsed}
                        </p>
                      )}
                      {selectedAssessment.input.reassessmentFeedback.newClinicalChanges && (
                        <p className="text-rose-800 font-semibold">
                          <strong>Novas alterações clínicas / exames / medicações:</strong> SIM
                          {selectedAssessment.input.reassessmentFeedback.newClinicalChangesNotes
                            ? ` — ${selectedAssessment.input.reassessmentFeedback.newClinicalChangesNotes}`
                            : ''}
                        </p>
                      )}
                      {selectedAssessment.engineResult.prescription?.reassessmentStrategySummary && (
                        <p className="pt-1 text-[#03422A] font-medium">
                          <strong>Estratégia calibrada pelo motor:</strong>{' '}
                          {selectedAssessment.engineResult.prescription.reassessmentStrategySummary}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* 3. Saúde, Condições e Medicamentos */}
                <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
                  <h4 className="font-serif font-semibold text-sm text-stone-900">
                    3. Histórico Clínico, Medicamentos e Alergias
                  </h4>
                  <p><strong>Condições declaradas:</strong> {(selectedAssessment.input.healthConditions || []).join(', ') || 'nenhuma'}</p>
                  <p><strong>Gestante/lactante:</strong> {selectedAssessment.input.pregnantOrBreastfeeding ? 'Sim' : 'Não'} · <strong>Bariátrica:</strong> {selectedAssessment.input.bariatricHistory ? 'Sim' : 'Não'} · <strong>Restrição hídrica:</strong> {selectedAssessment.input.fluidRestriction ? 'Sim' : 'Não'}</p>
                  <p><strong>Sinais de urgência aguda:</strong> {selectedAssessment.input.emergencySymptoms ? 'SIM (encaminhamento médico imediato)' : 'Não'}</p>
                  <p><strong>Medicamentos/suplementos:</strong> {selectedAssessment.input.medications || 'Nenhum'} (Dose desconhecida: {selectedAssessment.input.unknownMedicationDose ? 'Sim' : 'Não'})</p>
                  <p><strong>Alergias:</strong> {selectedAssessment.input.allergies || 'Nenhuma'} (Gravidade desconhecida: {selectedAssessment.input.allergySeverityUnknown ? 'Sim' : 'Não'})</p>
                  <p><strong>Intolerâncias:</strong> {selectedAssessment.input.intolerances || 'Nenhuma'}</p>
                </div>

                {/* 4. Rotina, Sono, Treino e Estrutura */}
                <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
                  <h4 className="font-serif font-semibold text-sm text-stone-900">
                    4. Rotina, Sono, Treinos e Estrutura Prática
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 tabular-nums">
                    <p><strong>Acorda / Dorme:</strong> {selectedAssessment.input.wakeTime} / {selectedAssessment.input.sleepTime} (Sono: {selectedAssessment.input.sleepQuality || 'N/D'} · {selectedAssessment.input.shiftWorker ? 'Turnos' : 'Fixo'})</p>
                    <p><strong>Atividade no trabalho:</strong> {selectedAssessment.input.workActivityLevel}</p>
                    <p><strong>Treino semanal:</strong> {selectedAssessment.input.exerciseMinutesPerWeek} min/sem</p>
                    <p><strong>Ingestão de água:</strong> {selectedAssessment.input.waterIntakeLiters} L/dia</p>
                    <p><strong>Refeições por dia:</strong> {selectedAssessment.input.preferredMealCount} refeições</p>
                    <p><strong>Padrão alimentar:</strong> {selectedAssessment.input.dietaryPreference}</p>
                    <p><strong>Locais de refeição:</strong> {(selectedAssessment.input.mealLocations || []).join(', ')}</p>
                    <p><strong>Geladeira / Micro-ondas:</strong> {selectedAssessment.input.hasFridge ? 'Sim' : 'Não'} / {selectedAssessment.input.hasMicrowave ? 'Sim' : 'Não'}</p>
                    <p><strong>Quem cozinha / Tempo:</strong> {selectedAssessment.input.whoCooks} ({selectedAssessment.input.cookingTimeAvailable})</p>
                    <p><strong>Prioridade econômica:</strong> {selectedAssessment.input.budgetPriority ? 'Sim' : 'Não'}</p>
                  </div>
                </div>

                {/* 5. Comportamento Alimentar e Preferências */}
                <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1.5">
                  <h4 className="font-serif font-semibold text-sm text-stone-900">
                    5. Comportamento, Preferências e Histórico
                  </h4>
                  <p><strong>Barreira inicial (Quiz Grátis):</strong> {selectedAssessment.input.freePrimaryBarrier || 'Não informada'}</p>
                  <p><strong>Pico de fome / Contexto:</strong> {selectedAssessment.input.hungerPeakTime} — {selectedAssessment.input.hungerCauseContext || 'Sem detalhe adicional'}</p>
                  <p><strong>Perda de controle / Compensação:</strong> {selectedAssessment.input.lossOfControlFrequency} / {selectedAssessment.input.purgingOrCompensation ? 'Com compensação' : 'Sem compensação'}</p>
                  <p><strong>Finais de semana:</strong> {selectedAssessment.input.weekendChanges || 'Não informado'}</p>
                  <p><strong>Alimentos que FAZ QUESTÃO de manter:</strong> {selectedAssessment.input.keepFoods || 'Não especificado'}</p>
                  <p><strong>Alimentos que NÃO come / evita:</strong> {selectedAssessment.input.avoidFoods || 'Não especificado'}</p>
                  <p><strong>Tentativas anteriores:</strong> {selectedAssessment.input.previousAttempts || 'Não informado'}</p>
                  <p><strong>O que dificultaria o plano:</strong> {selectedAssessment.input.whatWouldMakeHard || 'Não informado'}</p>
                  <p><strong>Mudança possível na Semana 1:</strong> {selectedAssessment.input.firstWeekChange || 'Não informado'}</p>
                </div>
              </div>
            ) : detailTab === 'edit' ? (
              <form onSubmit={handleSavePatientEdit} className="space-y-5 text-xs">
                <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-serif font-semibold text-sm text-stone-900">
                      Corrigir Informações da Avaliação e Gerar Nova Dieta
                    </h4>
                    {selectedAssessment.editedByAdminAt && (
                      <span className="text-[11px] font-mono text-stone-500 tabular-nums">
                        Última edição: {new Date(selectedAssessment.editedByAdminAt).toLocaleString('pt-BR')}
                      </span>
                    )}
                  </div>
                  <p className="text-stone-600 leading-relaxed">
                    Use esta aba se o paciente esqueceu alguma alergia, intolerância, condição de saúde ou errou algum dado. Ao salvar, o sistema recalcula automaticamente calorias, proteínas, cardápio e substitui o plano anterior.
                  </p>
                  {selectedAssessment.status === 'completed' && onCancelDiet && (
                    <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>Dieta atual está ativa na Área do Cliente.</strong> Você pode cancelá-la agora para bloquear o acesso enquanto edita, ou salvar abaixo para já substituí-la pela nova dieta.
                      </span>
                      <button
                        type="button"
                        disabled={isCancellingDiet}
                        onClick={async () => {
                          setIsCancellingDiet(true);
                          try {
                            await onCancelDiet(selectedAssessment.id);
                          } finally {
                            setIsCancellingDiet(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                      >
                        <Ban className="w-3 h-3" />
                        <span>{isCancellingDiet ? 'Cancelando...' : 'Cancelar Dieta Atual Agora'}</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Nome completo</label>
                    <input
                      type="text"
                      required
                      value={editMemberName}
                      onChange={e => setEditMemberName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">E-mail</label>
                    <input
                      type="email"
                      required
                      value={editEmail}
                      onChange={e => setEditEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">WhatsApp</label>
                    <input
                      type="text"
                      value={editWhatsapp}
                      onChange={e => setEditWhatsapp(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Sexo biológico</label>
                    <select
                      value={editSex}
                      onChange={e => setEditSex(e.target.value as 'feminino' | 'masculino')}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                    >
                      <option value="feminino">Feminino</option>
                      <option value="masculino">Masculino</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Idade (anos)</label>
                    <input
                      type="number"
                      min={18}
                      max={100}
                      required
                      value={editAge}
                      onChange={e => setEditAge(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Altura (cm)</label>
                    <input
                      type="number"
                      min={120}
                      max={230}
                      required
                      value={editHeightCm}
                      onChange={e => setEditHeightCm(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Peso atual (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={35}
                      max={280}
                      required
                      value={editWeightKg}
                      onChange={e => setEditWeightKg(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Meta de peso (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={35}
                      max={250}
                      required
                      value={editTargetWeightKg}
                      onChange={e => setEditTargetWeightKg(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Exercício (min/semana)</label>
                    <input
                      type="number"
                      min={0}
                      max={1200}
                      required
                      value={editExerciseMin}
                      onChange={e => setEditExerciseMin(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Água atual (L/dia)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={0.2}
                      max={8}
                      required
                      value={editWaterLiters}
                      onChange={e => setEditWaterLiters(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs tabular-nums"
                    />
                  </div>
                </div>

                {/* Alergias, Intolerâncias e Preferências Alimentares */}
                <div className="p-3.5 rounded-xl bg-white border border-stone-200 space-y-3">
                  <p className="font-semibold text-stone-900">
                    Alergias, Intolerâncias e Estrutura Alimentar
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-stone-700 mb-1">
                        Alergias alimentares (ex: ovo, peixe, amendoim, leite)
                      </label>
                      <input
                        type="text"
                        placeholder="Nenhuma ou listar separadas por vírgula"
                        value={editAllergies}
                        onChange={e => setEditAllergies(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-stone-700 mb-1">
                        Intolerâncias alimentares (ex: lactose, glúten)
                      </label>
                      <input
                        type="text"
                        placeholder="Nenhuma ou listar (lactose, glúten, frutose...)"
                        value={editIntolerances}
                        onChange={e => setEditIntolerances(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-stone-700 mb-1">Preferência alimentar</label>
                      <select
                        value={editDietaryPreference}
                        onChange={e =>
                          setEditDietaryPreference(
                            e.target.value as 'onivoro' | 'vegetariano' | 'vegano'
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                      >
                        <option value="onivoro">Onívoro (come de tudo)</option>
                        <option value="vegetariano">Vegetariano (sem carnes)</option>
                        <option value="vegano">Vegano (100% vegetal)</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-medium text-stone-700 mb-1">Nº de refeições</label>
                        <select
                          value={editPreferredMealCount}
                          onChange={e =>
                            setEditPreferredMealCount(Number(e.target.value) as 3 | 4 | 5 | 6)
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                        >
                          <option value={3}>3 refeições</option>
                          <option value={4}>4 refeições</option>
                          <option value={5}>5 refeições</option>
                          <option value={6}>6 refeições</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium text-stone-700 mb-1">Pico de fome</label>
                        <select
                          value={editHungerPeakTime}
                          onChange={e =>
                            setEditHungerPeakTime(
                              e.target.value as
                                | 'manha'
                                | 'almoco'
                                | 'tarde_noite'
                                | 'madrugada_pos_turno'
                            )
                          }
                          className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                        >
                          <option value="manha">Manhã</option>
                          <option value="almoco">Almoço</option>
                          <option value="tarde_noite">Tarde / Noite</option>
                          <option value="madrugada_pos_turno">Madrugada / Pós-turno</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium text-stone-700 mb-1">Alimentos que faz questão de manter</label>
                      <input
                        type="text"
                        value={editKeepFoods}
                        onChange={e => setEditKeepFoods(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-stone-700 mb-1">Alimentos que evita / não come</label>
                      <input
                        type="text"
                        value={editAvoidFoods}
                        onChange={e => setEditAvoidFoods(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-700">
                      <input
                        type="checkbox"
                        checked={editHasFridge}
                        onChange={e => setEditHasFridge(e.target.checked)}
                        className="rounded border-stone-300 text-[#03422A]"
                      />
                      <span>Tem geladeira no trabalho/rotina</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-700">
                      <input
                        type="checkbox"
                        checked={editHasMicrowave}
                        onChange={e => setEditHasMicrowave(e.target.checked)}
                        className="rounded border-stone-300 text-[#03422A]"
                      />
                      <span>Tem micro-ondas para aquecer</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-700">
                      <input
                        type="checkbox"
                        checked={editBudgetPriority}
                        onChange={e => setEditBudgetPriority(e.target.checked)}
                        className="rounded border-stone-300 text-[#03422A]"
                      />
                      <span>Priorizar alimentos mais econômicos</span>
                    </label>
                  </div>
                </div>

                {/* Condições Clínicas e Medicamentos */}
                <div className="p-3.5 rounded-xl bg-white border border-stone-200 space-y-3">
                  <p className="font-semibold text-stone-900">
                    Condições Clínicas, Segurança e Medicamentos
                  </p>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1">Medicamentos / Suplementos</label>
                    <input
                      type="text"
                      value={editMedications}
                      onChange={e => setEditMedications(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-stone-700 mb-1.5">
                      Condições de saúde declaradas
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {ADMIN_HEALTH_CONDITION_OPTIONS.map(opt => {
                        const active = editHealthConditions.includes(opt.key);
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => toggleEditHealthCondition(opt.key)}
                            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                              active
                                ? 'border-[#03422A] bg-[#03422A] text-white font-semibold'
                                : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-700">
                      <input
                        type="checkbox"
                        checked={editPregnantOrBreastfeeding}
                        onChange={e => setEditPregnantOrBreastfeeding(e.target.checked)}
                        className="rounded border-stone-300 text-[#03422A]"
                      />
                      <span>Gestação / Amamentação</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-700">
                      <input
                        type="checkbox"
                        checked={editBariatricHistory}
                        onChange={e => setEditBariatricHistory(e.target.checked)}
                        className="rounded border-stone-300 text-[#03422A]"
                      />
                      <span>Histórico de Cirurgia Bariátrica</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-700">
                      <input
                        type="checkbox"
                        checked={editFluidRestriction}
                        onChange={e => setEditFluidRestriction(e.target.checked)}
                        className="rounded border-stone-300 text-[#03422A]"
                      />
                      <span>Restrição hídrica médica</span>
                    </label>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={releaseIfEligible}
                      onChange={e => setReleaseIfEligible(e.target.checked)}
                      className="mt-0.5 rounded border-stone-300 text-[#03422A] focus:ring-[#03422A]"
                    />
                    <span className="text-stone-800 leading-relaxed">
                      <strong>Gerar e liberar nova dieta automaticamente se ficar elegível</strong> (se houver condição clínica crítica ou alergia que exija revisão manual, ficará na fila para sua aprovação).
                    </span>
                  </label>

                  {releaseIfEligible && (
                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-stone-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={resendPlanEmail}
                        onChange={e => setResendPlanEmail(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300 text-[#03422A] focus:ring-[#03422A]"
                      />
                      <span className="text-stone-700 leading-relaxed">
                        Enviar automaticamente o e-mail com a <strong>nova dieta atualizada</strong> para o paciente assim que ela for gerada.
                      </span>
                    </label>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDetailTab('decision')}
                    className="px-4 py-2.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 font-semibold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingEdit}
                    className="px-5 py-2.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white font-semibold flex items-center gap-2 disabled:opacity-60"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingEdit ? 'Gerando nova dieta...' : 'Salvar Correções e Gerar Nova Dieta'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <>
            {/* Gatilhos de Agravantes */}
            {selectedAssessment.engineResult.triggers.length > 0 && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 space-y-2 text-xs text-rose-950">
                <p className="font-semibold text-rose-900 flex items-center gap-1.5">
                  {selectedAssessment.engineResult.emergencyRedirect ? (
                    <ShieldAlert className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                  <span>Gatilhos identificados pela triagem conservadora</span>
                </p>
                <ul className="list-disc list-inside space-y-1">
                  {selectedAssessment.engineResult.triggers.map((t, idx) => (
                    <li key={idx}>
                      <strong>{t.group}:</strong> {t.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Resumo dos dados clínicos declarados */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#F9F8F4] border border-stone-200 rounded-xl p-4 text-xs">
              <div className="space-y-1.5">
                <p><strong>Medicamentos:</strong> {selectedAssessment.input.medications || 'Nenhum'}</p>
                <p><strong>Dose desconhecida:</strong> {selectedAssessment.input.unknownMedicationDose ? 'Sim' : 'Não'}</p>
                <p><strong>Alergias:</strong> {selectedAssessment.input.allergies || 'Nenhuma'}</p>
                <p><strong>Padrão alimentar:</strong> {selectedAssessment.input.dietaryPreference}</p>
              </div>
              <div className="space-y-1.5">
                <p><strong>Geladeira fora de casa:</strong> {selectedAssessment.input.hasFridge ? 'Sim' : 'Não'}</p>
                <p><strong>Prioridade econômica:</strong> {selectedAssessment.input.budgetPriority ? 'Sim' : 'Não'}</p>
                <p><strong>Perda de controle / compensação:</strong> {selectedAssessment.input.lossOfControlFrequency} / {selectedAssessment.input.purgingOrCompensation ? 'Com compensação' : 'Sem compensação'}</p>
                <p><strong>Barreira PAN:</strong> {selectedAssessment.engineResult.pan.primaryBarrier}</p>
              </div>
            </div>

            {/* Solicitar Esclarecimento por E-mail */}
            {!selectedAssessment.engineResult.emergencyRedirect && (
              <div className="space-y-3 border-t border-stone-200 pt-5">
                <label className="block text-xs font-semibold text-stone-800">
                  Solicitar esclarecimento ao membro por e-mail (registrado no histórico)
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={clarificationText}
                    onChange={e => setClarificationText(e.target.value)}
                    placeholder="Ex: Confirme a dose exata da insulina noturna ou resultado de hemoglobina glicada recente."
                    className="flex-1 px-3.5 py-2.5 rounded-lg border border-stone-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!clarificationText.trim()) return;
                      onSendClarification(selectedAssessment.id, clarificationText.trim());
                      setClarificationText('');
                    }}
                    className="px-4 py-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Enviar dúvida por e-mail</span>
                  </button>
                </div>

                {selectedAssessment.clarifications.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {selectedAssessment.clarifications.map(clr => (
                      <div key={clr.id} className="p-3 rounded-lg bg-[#F9F8F4] border border-stone-200 text-xs flex justify-between gap-4">
                        <span className="text-stone-700">"{clr.question}"</span>
                        <span className="text-stone-400 font-mono shrink-0 tabular-nums">{clr.sentAt}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Prescrição Clínica Manual e Liberação */}
            {!selectedAssessment.engineResult.emergencyRedirect && (
              <div className="space-y-4 border-t border-stone-200 pt-5">
                <div className="flex items-center justify-between">
                  <h4 className="font-serif font-semibold text-base text-stone-900">
                    Definição Clínica e Liberação por E-mail
                  </h4>
                  <span className="text-xs text-stone-500">Exige CRN válido para destravar caso agravado</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">CRN Responsável *</label>
                    <input
                      type="text"
                      value={crn}
                      onChange={e => setCrn(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Meta Calórica (kcal)</label>
                    <input
                      type="number"
                      value={manualKcal}
                      onChange={e => setManualKcal(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Proteína (g/dia)</label>
                    <input
                      type="number"
                      value={manualProteinG}
                      onChange={e => setManualProteinG(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 mb-1">Líquidos (ml/dia)</label>
                    <input
                      type="number"
                      value={manualWaterMl}
                      onChange={e => setManualWaterMl(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Cardápio Individualizado (TACO 4ª ed. e IBGE)
                  </label>
                  <textarea
                    rows={5}
                    value={manualPlanText}
                    onChange={e => setManualPlanText(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 text-xs leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Observação Clínica do Nutricionista (opcional)
                  </label>
                  <input
                    type="text"
                    value={clinicalNote}
                    onChange={e => setClinicalNote(e.target.value)}
                    placeholder="Ex: Manter intervalo máximo de 4h entre refeições devido ao uso de insulina noturna."
                    className="w-full px-3.5 py-2 rounded-lg border border-stone-300 text-xs"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      onApproveAndRelease(selectedAssessment.id, {
                        reviewedByCrn: crn,
                        targetKcal: Number(manualKcal),
                        proteinG: Number(manualProteinG),
                        waterTargetMl: Number(manualWaterMl),
                        manualPlanText,
                        nutritionistClinicalNote: clinicalNote
                      })
                    }
                    className="px-5 py-2.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold flex items-center gap-2"
                  >
                    {selectedAssessment.status === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>
                      {selectedAssessment.status === 'completed'
                        ? 'Atualizar plano revisado'
                        : 'Aprovar e liberar entregáveis por e-mail'}
                    </span>
                  </button>
                </div>
              </div>
            )}
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};
