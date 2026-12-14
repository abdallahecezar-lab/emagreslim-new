import type { AssessmentInput, EmailTemplateKey, FoodCatalogItem } from './types.js';

/**
 * ============================================================================
 * EMAGRESLIM v0.6 — CATÁLOGO DE ALIMENTOS CURADO (TACO 4ª ED. / IBGE POF)
 * ============================================================================
 * Precedência oficial (Seção 7):
 * - TACO 4ª edição revisada e ampliada (NEPA/Unicamp, 2011)
 * - IBGE POF 2008-2009: Tabela de Medidas Referidas para Alimentos Consumidos no Brasil
 * - Dado ausente permanece null (nunca 0 silencioso).
 */
export const CURATED_FOOD_CATALOG: FoodCatalogItem[] = [
  {
    id: 'TACO-001',
    name: 'Arroz, integral, cozido',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 4',
    state: 'cozido',
    householdMeasure: '4 colheres de sopa cheias (IBGE)',
    portionGrams: 100,
    kcal: 124,
    protein_g: 2.6,
    carbs_g: 25.8,
    fat_g: 1.0,
    fiber_g: 2.7,
    sodium_mg: 1,
    allergens: [],
    costTier: 'economico',
    requiresFridge: true,
    mealGroup: 'carboidrato_base',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-002',
    name: 'Arroz, tipo 1, cozido',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 6',
    state: 'cozido',
    householdMeasure: '4 colheres de sopa cheias (IBGE)',
    portionGrams: 100,
    kcal: 128,
    protein_g: 2.5,
    carbs_g: 28.1,
    fat_g: 0.2,
    fiber_g: 1.6,
    sodium_mg: 1,
    allergens: [],
    costTier: 'economico',
    requiresFridge: true,
    mealGroup: 'carboidrato_base',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-003',
    name: 'Feijão, carioca, cozido (50% grão / 50% caldo)',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 521',
    state: 'cozido',
    householdMeasure: '1 concha média rasa (IBGE)',
    portionGrams: 86,
    kcal: 66,
    protein_g: 4.1,
    carbs_g: 11.7,
    fat_g: 0.4,
    fiber_g: 7.3,
    sodium_mg: 2,
    allergens: [],
    costTier: 'economico',
    requiresFridge: true,
    mealGroup: 'leguminosa',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-004',
    name: 'Frango, peito, sem pele, grelhado',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 412',
    state: 'grelhado',
    householdMeasure: '1 filé médio (IBGE)',
    portionGrams: 100,
    kcal: 159,
    protein_g: 32.0,
    carbs_g: 0.0,
    fat_g: 2.5,
    fiber_g: null,
    sodium_mg: 50,
    allergens: [],
    costTier: 'moderado',
    requiresFridge: true,
    mealGroup: 'proteina_principal',
    veganFriendly: false,
    vegetarianFriendly: false,
  },
  {
    id: 'TACO-005',
    name: 'Ovo, de galinha, inteiro, cozido (10 min)',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 475',
    state: 'cozido',
    householdMeasure: '2 unidades médias (IBGE)',
    portionGrams: 90,
    kcal: 131,
    protein_g: 12.0,
    carbs_g: 0.5,
    fat_g: 8.6,
    fiber_g: null,
    sodium_mg: 131,
    allergens: ['ovo'],
    costTier: 'economico',
    requiresFridge: false,
    mealGroup: 'proteina_principal',
    veganFriendly: false,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-006',
    name: 'Pão, trigo, francês',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 72',
    state: 'pronto',
    householdMeasure: '1 unidade média (50g - IBGE)',
    portionGrams: 50,
    kcal: 150,
    protein_g: 4.0,
    carbs_g: 29.3,
    fat_g: 1.6,
    fiber_g: 1.2,
    sodium_mg: 324,
    allergens: ['gluten', 'trigo'],
    costTier: 'economico',
    requiresFridge: false,
    mealGroup: 'cafe_lanche_base',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-007',
    name: 'Banana, prata, crua',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 176',
    state: 'crua',
    householdMeasure: '1 unidade média (65g - IBGE)',
    portionGrams: 65,
    kcal: 64,
    protein_g: 0.8,
    carbs_g: 16.9,
    fat_g: 0.1,
    fiber_g: 1.3,
    sodium_mg: null,
    allergens: [],
    costTier: 'economico',
    requiresFridge: false,
    mealGroup: 'fruta',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-008',
    name: 'Aveia, flocos, crua',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 14',
    state: 'crua',
    householdMeasure: '2 colheres de sopa (30g - IBGE)',
    portionGrams: 30,
    kcal: 118,
    protein_g: 4.2,
    carbs_g: 20.0,
    fat_g: 2.6,
    fiber_g: 2.7,
    sodium_mg: 2,
    allergens: ['aveia_tracos_gluten'],
    costTier: 'economico',
    requiresFridge: false,
    mealGroup: 'cafe_lanche_base',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-009',
    name: 'Leite, de vaca, desnatado, UHT',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 455',
    state: 'pronto',
    householdMeasure: '1 copo americano duplo (240ml)',
    portionGrams: 240,
    kcal: 79,
    protein_g: 7.9,
    carbs_g: 11.5,
    fat_g: 0.2,
    fiber_g: null,
    sodium_mg: 127,
    allergens: ['leite', 'lactose'],
    costTier: 'economico',
    requiresFridge: true,
    mealGroup: 'lacteo',
    veganFriendly: false,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-010',
    name: 'Sardinha, conserva em óleo (drenada)',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 351',
    state: 'pronto_conserva',
    householdMeasure: '1 lata pequena drenada (84g)',
    portionGrams: 84,
    kcal: 162,
    protein_g: 20.6,
    carbs_g: 0.0,
    fat_g: 8.8,
    fiber_g: null,
    sodium_mg: 390,
    allergens: ['peixe'],
    costTier: 'economico',
    requiresFridge: false,
    mealGroup: 'proteina_principal',
    veganFriendly: false,
    vegetarianFriendly: false,
  },
  {
    id: 'TACO-011',
    name: 'Batata, inglesa, cozida',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 95',
    state: 'cozida',
    householdMeasure: '1 unidade média picada (140g)',
    portionGrams: 140,
    kcal: 73,
    protein_g: 1.7,
    carbs_g: 16.7,
    fat_g: 0.1,
    fiber_g: 1.8,
    sodium_mg: 3,
    allergens: [],
    costTier: 'economico',
    requiresFridge: true,
    mealGroup: 'carboidrato_base',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-012',
    name: 'Alface, crespa, crua + Tomate, salada, cru',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 84 + 165',
    state: 'crua',
    householdMeasure: '1 prato de sobremesa cheio (IBGE)',
    portionGrams: 120,
    kcal: 18,
    protein_g: 1.3,
    carbs_g: 3.5,
    fat_g: 0.2,
    fiber_g: 1.8,
    sodium_mg: 6,
    allergens: [],
    costTier: 'economico',
    requiresFridge: true,
    mealGroup: 'hortalica',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-013',
    name: 'Cuscuz de milho, cozido com sal',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 24',
    state: 'cozido',
    householdMeasure: '1 fatia média / 4 colheres de sopa (100g)',
    portionGrams: 100,
    kcal: 113,
    protein_g: 2.2,
    carbs_g: 25.3,
    fat_g: 0.7,
    fiber_g: 2.1,
    sodium_mg: 245,
    allergens: [],
    costTier: 'economico',
    requiresFridge: false,
    mealGroup: 'cafe_lanche_base',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-014',
    name: 'Lentilha, cozida',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 534',
    state: 'cozida',
    householdMeasure: '1 concha cheia (100g - IBGE)',
    portionGrams: 100,
    kcal: 93,
    protein_g: 6.3,
    carbs_g: 16.3,
    fat_g: 0.5,
    fiber_g: 7.9,
    sodium_mg: 2,
    allergens: [],
    costTier: 'economico',
    requiresFridge: true,
    mealGroup: 'proteina_principal',
    veganFriendly: true,
    vegetarianFriendly: true,
  },
  {
    id: 'TACO-015',
    name: 'Amendoim, grão, torrado, sem sal',
    source: 'TACO 4ª ed. (NEPA/Unicamp)',
    sourceCode: 'Cód. 512',
    state: 'pronto',
    householdMeasure: '1 colher de sopa rasa (20g)',
    portionGrams: 20,
    kcal: 118,
    protein_g: 4.5,
    carbs_g: 3.7,
    fat_g: 9.8,
    fiber_g: 1.6,
    sodium_mg: 1,
    allergens: ['amendoim'],
    costTier: 'economico',
    requiresFridge: false,
    mealGroup: 'cafe_lanche_base',
    veganFriendly: true,
    vegetarianFriendly: true,
  }
];

export const EMAIL_TEMPLATES: Record<EmailTemplateKey, { subject: string; body: string }> = {
  free_mapping_summary: {
    subject: 'EmagreSLIM — Sua leitura inicial do Mapeamento Nutricional',
    body: `Olá, {{memberName}}!

Aqui está o resumo da sua leitura inicial realizada no Mapeamento Gratuito EmagreSLIM.
Lembramos que esta leitura organiza sua principal barreira de adesão e ponto de partida — ela não constitui diagnóstico clínico nem prescrição de dieta.

Quando quiser transformar essas informações em um plano alimentar individualizado (com Relatório + PAN, Cardápio na base TACO/IBGE e Lista de Substituições), você pode acessar sua Avaliação Completa pelo link seguro deste e-mail.

Qualquer dúvida, basta responder diretamente a este e-mail.

Atenciosamente,
Equipe Clínica EmagreSLIM — Nutrição Baseada em Evidências`
  },
  purchase_confirmed: {
    subject: 'EmagreSLIM — Confirmação da sua Avaliação Completa #{{assessmentNumber}}',
    body: `Olá, {{memberName}}!

Confirmamos o pagamento da sua Avaliação Completa EmagreSLIM (Pedido #{{orderId}} • R$ 67,90).
Para proteger seus dados de saúde, o acesso à avaliação é exclusivo pelo seu e-mail confirmado ({{email}}).

Atenciosamente,
Equipe Clínica EmagreSLIM — Nutrição Baseada em Evidências`
  },
  awaiting_review_24h: {
    subject: 'EmagreSLIM — Recebemos sua avaliação (Análise do Nutricionista em até 24h)',
    body: `Olá, {{memberName}}!

Recebemos sua avaliação. Algumas informações precisam da análise do nosso nutricionista antes da definição do plano.
A previsão de liberação é de até 24 horas corridas após o envio completo da avaliação. Você receberá os materiais (Relatório Nutricional + PAN, Plano Alimentar e Lista de Substituições) por e-mail.

Atenciosamente,
Equipe Clínica EmagreSLIM — Nutrição Baseada em Evidências`
  },
  plan_delivered: {
    subject: 'EmagreSLIM — Seu plano alimentar e materiais estão prontos',
    body: `Olá, {{memberName}}!

Seu plano alimentar está pronto. Ele foi elaborado com base nas respostas da sua Avaliação Completa e no método EmagreSLIM.

Entregáveis anexados / disponíveis no seu acesso protegido:
1. Relatório Nutricional & PAN (Plano de Ação Nutricional)
2. Plano Alimentar Individualizado (TACO 4ª ed. / IBGE)
3. Lista de Substituições Equivalentes

Suas dúvidas são respondidas pelo nosso nutricionista: basta responder a este e-mail.

Atenciosamente,
Equipe Clínica EmagreSLIM — Nutrição Baseada em Evidências`
  },
  clarification_request: {
    subject: 'EmagreSLIM — Precisamos confirmar uma informação da sua avaliação',
    body: `Olá, {{memberName}}!

Estou analisando a sua Avaliação Completa #{{assessmentNumber}} e, para elaborar um plano seguro e viável para a sua rotina, preciso esclarecer o seguinte ponto:

"{{clarificationQuestion}}"

Por favor, responda diretamente a este e-mail com essa informação para darmos sequência à liberação do seu plano.

Atenciosamente,
Equipe Clínica EmagreSLIM — Nutrição Baseada em Evidências`
  },
  client_access_code: {
    subject: 'EmagreSLIM — Seu código de acesso à Área do Cliente',
    body: `Olá, {{memberName}}!

Recebemos sua solicitação para entrar na Área do Cliente EmagreSLIM e acessar seus planos alimentares, PDFs e histórico de avaliações.

Use o código de 6 dígitos abaixo (válido por 15 minutos). Se você não solicitou este acesso, basta ignorar esta mensagem.

Atenciosamente,
Equipe Clínica EmagreSLIM — Nutrição Baseada em Evidências`
  }
};

export const PRESET_SCENARIOS: Record<
  string,
  { label: string; shortTag: string; data: AssessmentInput }
> = {
  preset_a_eligible: {
    label: 'Preset A: Elegível Padrão (Liberação Direta)',
    shortTag: 'Elegível',
    data: {
      journeyType: 'new_profile',
      memberName: 'Mariana Souza',
      email: 'mariana.souza@exemplo.com.br',
      emailConfirmed: true,
      age: 34,
      sex: 'feminino',
      weightKg: 76.5,
      heightCm: 164,
      targetWeightKg: 68.0,
      freePrimaryBarrier: 'fome_noturna_tarde',
      goalDescription:
        'Reduzir medidas abdominais, melhorar disposição à tarde e manter rotina alimentar sustentável sem cortar comida de verdade.',
      deadlineEvent: 'Sem evento rígido; busca constância nos próximos 4 meses.',
      recentWeightChange: 'estavel',
      healthConditions: ['nenhuma'],
      pregnantOrBreastfeeding: false,
      bariatricHistory: false,
      fluidRestriction: false,
      emergencySymptoms: false,
      medications: 'Nenhum medicamento de uso contínuo.',
      unknownMedicationDose: false,
      allergies: '',
      allergySeverityUnknown: false,
      intolerances: 'Nenhuma relatada.',
      dietaryPreference: 'onivoro',
      wakeTime: '06:30',
      sleepTime: '23:00',
      shiftWorker: false,
      sleepQuality: 'regular_6_7h',
      exerciseType: 'Caminhada rápida + musculação leve',
      exerciseMinutesPerWeek: 150,
      workActivityLevel: 'sentado_escritorio',
      waterIntakeLiters: 1.8,
      bowelFunction: 'regular',
      mealLocations: ['casa', 'marmita_trabalho'],
      hasFridge: true,
      hasMicrowave: true,
      whoCooks: 'eu_mesma',
      cookingTimeAvailable: 'medio_30min',
      budgetPriority: false,
      preferredMealCount: 4,
      hungerPeakTime: 'tarde_noite',
      hungerCauseContext:
        'Almoço às 12h e fico até 19h30 sem comer nada; chego em casa com muita fome.',
      lossOfControlFrequency: 'nunca_raramente',
      purgingOrCompensation: false,
      weekendChanges: 'Almoço em família no domingo e 1 lanche fora no sábado à noite.',
      keepFoods: 'Arroz, feijão, frango, ovo, pão francês no café da manhã e banana.',
      avoidFoods: 'Fígado e jiló.',
      previousAttempts:
        'Tentei cortar totalmente carboidrato (low carb) por 2 vezes; abandonei porque sentia fraqueza e não conseguia manter na rotina de trabalho.',
      whatWouldMakeHard:
        'Receitas muito elaboradas com ingredientes caros ou ter que comer de 3 em 3 horas no trabalho.',
      firstWeekChange:
        'Organizar um lanche da tarde prático no trabalho e ajustar porções do jantar.'
    }
  },
  preset_b_diabetes: {
    label: 'Preset B: Diabetes + Insulina (Fila 24h)',
    shortTag: 'Agravante 24h',
    data: {
      journeyType: 'new_profile',
      memberName: 'Carlos Eduardo Mendes',
      email: 'carlos.mendes@exemplo.com.br',
      emailConfirmed: true,
      age: 54,
      sex: 'masculino',
      weightKg: 98.0,
      heightCm: 175,
      targetWeightKg: 85.0,
      freePrimaryBarrier: 'condicao_clinica_medos',
      goalDescription: 'Emagrecer com segurança e melhorar controle glicêmico.',
      deadlineEvent: 'Retorno médico em 60 dias.',
      recentWeightChange: 'inexplicada',
      healthConditions: ['diabetes_tipo_2', 'hipertensao'],
      pregnantOrBreastfeeding: false,
      bariatricHistory: false,
      fluidRestriction: false,
      emergencySymptoms: false,
      medications:
        'Metformina 850mg + Insulina NPH noturna (não sei a dose exata da unidade atual)',
      unknownMedicationDose: true,
      allergies: 'Camarão (urticária moderada)',
      allergySeverityUnknown: false,
      intolerances: '',
      dietaryPreference: 'onivoro',
      wakeTime: '06:00',
      sleepTime: '22:30',
      shiftWorker: false,
      sleepQuality: 'sono_fragmentado',
      exerciseType: 'Caminhada leve 2x na semana',
      exerciseMinutesPerWeek: 60,
      workActivityLevel: 'moderado_em_pe',
      waterIntakeLiters: 2.0,
      bowelFunction: 'regular',
      mealLocations: ['casa', 'restaurante_kg'],
      hasFridge: true,
      hasMicrowave: true,
      whoCooks: 'conjuge',
      cookingTimeAvailable: 'medio_30min',
      budgetPriority: false,
      preferredMealCount: 5,
      hungerPeakTime: 'tarde_noite',
      hungerCauseContext: 'Fome antes de dormir.',
      lossOfControlFrequency: 'nunca_raramente',
      purgingOrCompensation: false,
      weekendChanges: 'Churrasco em família aos domingos.',
      keepFoods: 'Arroz, feijão, carnes grelhadas, salada, café sem açúcar.',
      avoidFoods: 'Doces concentrados.',
      previousAttempts: 'Dietas muito restritivas que causaram tontura e hipoglicemia.',
      whatWouldMakeHard: 'Ficar muitas horas em jejum por causa da medicação.',
      firstWeekChange: 'Regularizar horários do café da manhã e lanche da tarde.'
    }
  },
  preset_c_behavioral: {
    label: 'Preset C: Perda de Controle / Compensação (Fila 24h)',
    shortTag: 'Comportamental',
    data: {
      journeyType: 'reassessment',
      memberName: 'Juliana Ferreira',
      email: 'juliana.ferreira@exemplo.com.br',
      emailConfirmed: true,
      age: 29,
      sex: 'feminino',
      weightKg: 89.0,
      heightCm: 160,
      targetWeightKg: 70.0,
      freePrimaryBarrier: 'restricao_abandono',
      goalDescription:
        'Parar de descontar o cansaço na comida à noite e recuperar relação tranquila com a alimentação.',
      deadlineEvent: 'Nenhum prazo fixo.',
      recentWeightChange: 'ganho_rapido',
      healthConditions: ['nenhuma'],
      pregnantOrBreastfeeding: false,
      bariatricHistory: false,
      fluidRestriction: false,
      emergencySymptoms: false,
      medications: 'Nenhum',
      unknownMedicationDose: false,
      allergies: '',
      allergySeverityUnknown: false,
      intolerances: '',
      dietaryPreference: 'onivoro',
      wakeTime: '06:30',
      sleepTime: '23:30',
      shiftWorker: false,
      sleepQuality: 'ruim_menos_5h',
      exerciseType: 'Nenhum no momento',
      exerciseMinutesPerWeek: 0,
      workActivityLevel: 'sentado_escritorio',
      waterIntakeLiters: 1.2,
      bowelFunction: 'constipacao',
      mealLocations: ['casa'],
      hasFridge: true,
      hasMicrowave: true,
      whoCooks: 'eu_mesma',
      cookingTimeAvailable: 'baixo_15min',
      budgetPriority: false,
      preferredMealCount: 4,
      hungerPeakTime: 'tarde_noite',
      hungerCauseContext:
        'Após dias estressantes como rápido em grande quantidade até passar mal e depois tento compensar ficando sem comer.',
      lossOfControlFrequency: 'semanal_com_sofrimento',
      purgingOrCompensation: true,
      weekendChanges: 'Alternância entre restrição e excessos.',
      keepFoods: 'Arroz, feijão, frutas, pão, ovo.',
      avoidFoods: 'Dietas proibitivas.',
      previousAttempts: 'Jejum intermitente longo e cortes radicais de calorias.',
      whatWouldMakeHard: 'Qualquer restrição rígida ou proibição de alimentos.',
      firstWeekChange: 'Manter refeições regulares sem pular café ou almoço.'
    }
  },
  preset_d_no_fridge_budget: {
    label: 'Preset D: Sem Geladeira & Orçamento Baixo (Adaptado)',
    shortTag: 'Sem Geladeira',
    data: {
      journeyType: 'new_profile',
      memberName: 'Rafael Oliveira',
      email: 'rafael.oliveira@exemplo.com.br',
      emailConfirmed: true,
      age: 38,
      sex: 'masculino',
      weightKg: 86.0,
      heightCm: 176,
      targetWeightKg: 78.0,
      freePrimaryBarrier: 'custo_estrutura_preparo',
      goalDescription:
        'Perder 8 kg trabalhando na rua sem gastar com produtos caros ou suplementos.',
      deadlineEvent: 'Nenhum evento específico.',
      recentWeightChange: 'estavel',
      healthConditions: ['nenhuma'],
      pregnantOrBreastfeeding: false,
      bariatricHistory: false,
      fluidRestriction: false,
      emergencySymptoms: false,
      medications: 'Nenhum',
      unknownMedicationDose: false,
      allergies: '',
      allergySeverityUnknown: false,
      intolerances: '',
      dietaryPreference: 'onivoro',
      wakeTime: '05:30',
      sleepTime: '22:30',
      shiftWorker: false,
      sleepQuality: 'regular_6_7h',
      exerciseType: 'Caminhada',
      exerciseMinutesPerWeek: 90,
      workActivityLevel: 'moderado_em_pe',
      waterIntakeLiters: 2.2,
      bowelFunction: 'regular',
      mealLocations: ['marmita_trabalho', 'casa'],
      hasFridge: false,
      hasMicrowave: false,
      whoCooks: 'eu_mesma',
      cookingTimeAvailable: 'baixo_15min',
      budgetPriority: true,
      preferredMealCount: 3,
      hungerPeakTime: 'tarde_noite',
      hungerCauseContext:
        'Passo o dia na rua sem geladeira e acabo comendo salgado na padaria.',
      lossOfControlFrequency: 'nunca_raramente',
      purgingOrCompensation: false,
      weekendChanges: 'Almoço em casa com a família.',
      keepFoods: 'Arroz, feijão, ovo, banana, pão francês, sardinha, cuscuz.',
      avoidFoods: 'Itens caros, whey ou produtos diet.',
      previousAttempts:
        'Tentei seguir cardápios da internet que pediam salmão, castanhas e marmitas refrigeradas que estragavam na mochila.',
      whatWouldMakeHard:
        'Alimentos que precisem de geladeira durante o dia ou ingredientes caros.',
      firstWeekChange:
        'Levar lanches não perecíveis (banana, aveia, pão, ovo cozido do dia/sardinha) na mochila.'
    }
  }
};

export const BARRIER_EXPLANATIONS: Record<string, { title: string; text: string }> = {
  fome_noturna_tarde: {
    title: 'Pico de fome no fim da tarde e à noite',
    text: 'Longos intervalos sem alimentação adequada durante o dia costumam concentrar a fome à noite. O foco não é força de vontade isolada, mas redistribuir energia, proteína e fibra nos horários críticos.'
  },
  restricao_abandono: {
    title: 'Abandono após tentativas muito restritivas',
    text: 'Cortes radicais ou proibição de alimentos culturais (como arroz e feijão) geram fadiga de decisão e abandono. A base do método é ajustar porções mantendo alimentos reconhecíveis.'
  },
  custo_estrutura_preparo: {
    title: 'Tempo, custo ou falta de estrutura fora de casa',
    text: 'Prescrever alimentos que exigem geladeira ou ingredientes caros inviabiliza a execução. O plano precisa nascer adaptado à sua estrutura real de compras e conservação.'
  },
  condicao_clinica_medos: {
    title: 'Cuidados clínicos, medicamentos ou receio de errar',
    text: 'Quando há condições de saúde ou medicamentos em uso, a segurança vem antes de qualquer cálculo automático — por isso casos assim passam pela revisão do nutricionista em até 24h.'
  }
};
