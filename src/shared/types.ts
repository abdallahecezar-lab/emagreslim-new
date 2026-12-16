export type Sex = 'feminino' | 'masculino';

export type JourneyType = 'new_profile' | 'reassessment';

export type RecentWeightChange =
  | 'estavel'
  | 'ganho_gradual'
  | 'ganho_rapido'
  | 'perda_intencional'
  | 'inexplicada';

export type WorkActivityLevel =
  | 'sentado_escritorio'
  | 'moderado_em_pe'
  | 'intenso_fisico';

export type HungerPeakTime =
  | 'manha'
  | 'almoco'
  | 'tarde_noite'
  | 'madrugada_pos_turno';

export type LossOfControlFrequency =
  | 'nunca_raramente'
  | 'mensal'
  | 'semanal_com_sofrimento'
  | 'frequente_diario';

export type DietaryPreference =
  | 'onivoro'
  | 'vegetariano'
  | 'vegano';

export type AssessmentStatus =
  | 'purchased'
  | 'in_progress'
  | 'awaiting_review'
  | 'awaiting_member_clarification'
  | 'completed'
  | 'emergency_redirect'
  | 'cancelled';

export interface FoodCatalogItem {
  id: string;
  name: string;
  source: string;
  sourceCode: string;
  state: string;
  householdMeasure: string;
  portionGrams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sodium_mg: number | null;
  allergens: string[];
  costTier: 'economico' | 'moderado';
  requiresFridge: boolean;
  mealGroup:
    | 'carboidrato_base'
    | 'leguminosa'
    | 'proteina_principal'
    | 'cafe_lanche_base'
    | 'fruta'
    | 'lacteo'
    | 'hortalica';
  veganFriendly: boolean;
  vegetarianFriendly: boolean;
}

export interface AssessmentInput {
  journeyType: JourneyType;
  memberName: string;
  email: string;
  whatsapp?: string;
  emailConfirmed: boolean;
  age: number;
  sex: Sex;
  weightKg: number;
  heightCm: number;
  targetWeightKg: number;
  freePrimaryBarrier: string;
  goalDescription: string;
  deadlineEvent: string;
  recentWeightChange: RecentWeightChange;
  healthConditions: string[];
  pregnantOrBreastfeeding: boolean;
  bariatricHistory: boolean;
  fluidRestriction: boolean;
  emergencySymptoms: boolean;
  medications: string;
  unknownMedicationDose: boolean;
  allergies: string;
  allergySeverityUnknown: boolean;
  intolerances: string;
  dietaryPreference: DietaryPreference;
  wakeTime: string;
  sleepTime: string;
  shiftWorker: boolean;
  sleepQuality: string;
  exerciseType: string;
  exerciseMinutesPerWeek: number;
  workActivityLevel: WorkActivityLevel;
  waterIntakeLiters: number;
  bowelFunction: string;
  mealLocations: string[];
  hasFridge: boolean;
  hasMicrowave: boolean;
  whoCooks: string;
  cookingTimeAvailable: string;
  budgetPriority: boolean;
  preferredMealCount: 3 | 4 | 5 | 6;
  hungerPeakTime: HungerPeakTime;
  hungerCauseContext: string;
  lossOfControlFrequency: LossOfControlFrequency;
  purgingOrCompensation: boolean;
  weekendChanges: string;
  keepFoods: string;
  avoidFoods: string;
  previousAttempts: string;
  whatWouldMakeHard: string;
  firstWeekChange: string;
  reassessmentFeedback?: ReassessmentFeedback;
}

export type ReassessmentTrainingChange =
  | 'sem_mudanca'
  | 'aumentou_frequencia_intensidade'
  | 'comecou_treinar'
  | 'diminuiu_ou_parou'
  | 'mudou_horario_treino';

export type ReassessmentTargetStatus = 'sim' | 'parcial' | 'nao';

export interface ReassessmentFeedback {
  previousWeightKg?: number;
  adherenceScore: 1 | 2 | 3 | 4 | 5;
  weeklyAdherence0to10?: number;
  satisfactionScore: 1 | 2 | 3 | 4 | 5;
  difficultyScore: 1 | 2 | 3 | 4 | 5;
  easiestMeal: string;
  easiestMealReasons: string[];
  hardestMeal: string;
  hardestMealReasons: string[];
  trainingChange: ReassessmentTrainingChange;
  routineNotes?: string;
  // Auditoria de frutas, verduras/legumes e água (base do alto volume + micronutrientes)
  fruitsTargetMet?: ReassessmentTargetStatus;
  fruitsBarrierReasons?: string[];
  veggiesTargetMet?: ReassessmentTargetStatus;
  veggiesBarrierReasons?: string[];
  waterTargetMet?: ReassessmentTargetStatus;
  waterBarrierReasons?: string[];
  // Segunda consulta completa ligada ao PAN & sinais fisiológicos
  panBarrierProgress?: 'melhorou_muito' | 'melhorou_pouco' | 'igual' | 'nova_barreira';
  weekendAdherence?: 'seguiu_bem' | 'saiu_1_2_refeicoes' | 'perdeu_ritmo_fds';
  hungerLevelScore?: 1 | 2 | 3 | 4 | 5;
  energySleepScore?: 1 | 2 | 3 | 4 | 5;
  bowelHydrationStatus?: 'otimo' | 'agua_baixa' | 'constipacao_estufamento';
  bodyMeasuresProgress?: 'roupas_folgadas' | 'pouca_mudanca' | 'sem_mudanca';
  substitutionsUsed?: 'sim_ajudou' | 'pouco' | 'enjoei_alimentos';
  newClinicalChanges?: boolean;
  newClinicalChangesNotes?: string;
}

export interface AggravationTrigger {
  group: string;
  reason: string;
}

export interface FeasibilityAxis {
  axis: string;
  status: string;
  detail: string;
}

export interface PanDocument {
  primaryBarrier: string;
  secondaryBarriers: string[];
  memberEvidence: string[];
  methodInterventions: string[];
  needsClarificationCount: number;
}

export interface MealSlot {
  roleLabel: string;
  primary: FoodCatalogItem;
  swapOptions: FoodCatalogItem[];
}

export interface MealSection {
  name: string;
  suggestedWindow: string;
  items: FoodCatalogItem[];
  slots?: MealSlot[];
}

export interface SubstitutionGroup {
  group: string;
  original: string;
  equivalents: string[];
}

export interface PrescriptionResult {
  scientificReferences: string[];
  equationUsed: string;
  bmrKcal?: number;
  activityFactorUsed?: number;
  tdeeKcal?: number;
  targetKcal: number;
  macros: {
    proteinG: number;
    proteinPerKg: number;
    carbsG: number;
    fatG: number;
  };
  waterTargetMl: number;
  waterNote: string;
  meals?: MealSection[];
  substitutions?: SubstitutionGroup[];
  manualPlanText?: string;
  reassessmentStrategySummary?: string;
  proteinStrategy?: {
    tier: 'standard' | 'active_moderate' | 'sports_high_frequency';
    label: string;
    detail: string;
    targetPerKgReference: number;
    referenceWeightKg: number;
    usedAdjustedWeight: boolean;
  };
}

export interface EngineEvaluationResult {
  engineVersion: string;
  eligibilityStatus: 'direct_release' | 'awaiting_review' | 'manual_approved_released' | 'emergency_redirect';
  requiresReview: boolean;
  emergencyRedirect: boolean;
  triggers: AggravationTrigger[];
  anthropometry: {
    bmi: number | null;
  };
  prescriptionBlocked: boolean;
  blockedMessage?: string;
  reviewedBy?: string;
  reviewedByCrn?: string;
  reviewedAt?: string;
  nutritionistClinicalNote?: string;
  feasibilityProfile: FeasibilityAxis[];
  pan: PanDocument;
  prescription: PrescriptionResult | null;
}

export interface ClarificationRecord {
  id: string;
  question: string;
  sentAt: string;
  memberReply?: string;
  repliedAt?: string;
}

export interface CheckinRecord {
  id: string;
  date: string;
  weightKg: number;
  hungerScore: number;
  adherenceNote: string;
}

export interface AssessmentRecord {
  id: string;
  orderId: string;
  assessmentNumber: number;
  memberName: string;
  email: string;
  status: AssessmentStatus;
  submittedAt: string;
  slaDueAt: string;
  input: AssessmentInput;
  engineResult: EngineEvaluationResult;
  clarifications: ClarificationRecord[];
  checkins: CheckinRecord[];
  panConfirmedByMember: boolean;
  memberPanFeedback: string;
  includeChaFit21D?: boolean;
  totalAmountBrl?: number;
  unusualDataFlags?: string[];
  editedByAdminAt?: string;
  dietWhatsappSentAt?: string;
}

export type EmailTemplateKey =
  | 'free_mapping_summary'
  | 'purchase_confirmed'
  | 'awaiting_review_24h'
  | 'plan_delivered'
  | 'clarification_request'
  | 'client_access_code';

export interface EmailOutboxItem {
  id: string;
  idempotencyKey: string;
  recipientEmail: string;
  memberName: string;
  templateKey: EmailTemplateKey;
  safeSubject: string;
  deliveryStatus: 'prepared' | 'sent_to_provider' | 'delivered' | 'bounced' | 'failed';
  createdAt: string;
  auditNote: string;
}

export interface GtmAuditEvent {
  id: string;
  time: string;
  eventName: string;
  payload: string;
  audit: string;
}

export type LeadStage =
  | 'quiz_em_andamento'
  | 'lead_gratuito'
  | 'checkout_iniciado'
  | 'cliente_pago'
  | 'cliente_com_chafit';

export interface LeadRecord {
  id: string;
  memberName: string;
  email: string;
  whatsapp: string;
  sex: Sex;
  age: number;
  weightKg: number;
  heightCm: number;
  targetWeightKg: number;
  primaryBarrier: string;
  stage: LeadStage;
  orderId?: string;
  totalAmountBrl?: number;
  lastFreeStep?: number;
  lastFreeStepLabel?: string;
  lastPaidStep?: number;
  lastPaidStepLabel?: string;
  paidTotalSteps?: number;
  paidQuestionnaireStatus?: 'pending_questionnaire' | 'completed';
  resumePaidUrl?: string;
  paidAt?: string;
  paidReminderSentAt?: string;
  paidReminderChannel?: 'email' | 'whatsapp' | 'auto_email';
  dietWhatsappSentAt?: string;
  assessmentId?: string;
  assessmentStatus?: AssessmentStatus;
  isManualGrant?: boolean;
  isCourtesy?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  category: string;
  excerpt: string;
  content: string;
  coverImageUrl?: string;
  authorName: string;
  status: 'published' | 'draft';
  publishedAt: string;
  updatedAt: string;
  newsletterSentAt?: string;
}

export type MarketingAudience = 'all' | 'leads_only' | 'quiz_incomplete' | 'paid_only';

export interface MarketingCampaignRecord {
  id: string;
  type: 'campaign' | 'blog_post';
  subject: string;
  bodyText: string;
  ctaLabel?: string;
  ctaUrl?: string;
  audience: MarketingAudience;
  blogPostId?: string;
  blogSlug?: string;
  sentCount: number;
  failedCount: number;
  skippedUnsubscribedCount: number;
  createdAt: string;
}

export interface CouponRecord {
  id: string;
  code: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  active: boolean;
  maxUses?: number;
  usesCount: number;
  expiresAt?: string;
  description?: string;
  createdAt: string;
}

export type PixKeyType = 'cpf' | 'email' | 'telefone' | 'aleatoria';

export interface AffiliateProfile {
  email: string;
  memberName: string;
  referralCode: string;
  whatsapp?: string;
  commissionRate?: number;
  addedManually?: boolean;
  notes?: string;
  pixKeyType?: PixKeyType;
  pixKey?: string;
  holderName?: string;
  holderCpf?: string;
  createdAt: string;
  updatedAt: string;
}

export type CommissionStatus =
  | 'pending_hold'
  | 'available'
  | 'requested'
  | 'paid'
  | 'cancelled_refund';

export interface AffiliateCommission {
  id: string;
  affiliateEmail: string;
  affiliateCode: string;
  orderId: string;
  buyerName: string;
  buyerEmail: string;
  orderAmountBrl: number;
  commissionRate: number;
  commissionBrl: number;
  status: CommissionStatus;
  createdAt: string;
  availableAt: string;
  payoutRequestId?: string;
  cancelReason?: string;
}

export interface AffiliatePayoutRequest {
  id: string;
  affiliateEmail: string;
  affiliateName: string;
  referralCode: string;
  amountBrl: number;
  commissionIds: string[];
  pixKeyType: PixKeyType;
  pixKey: string;
  holderName: string;
  holderCpf: string;
  status: 'requested' | 'paid' | 'rejected';
  requestedAt: string;
  processedAt?: string;
  adminNote?: string;
}

export interface RefundRequestRecord {
  id: string;
  orderId: string;
  assessmentId?: string;
  memberName: string;
  email: string;
  amountBrl: number;
  reason: string;
  status: 'requested' | 'approved_refunded' | 'rejected';
  requestedAt: string;
  processedAt?: string;
  adminNote?: string;
}

