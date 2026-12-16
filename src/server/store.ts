import fs from 'fs';
import path from 'path';
import pg from 'pg';
import { PRESET_SCENARIOS } from '../shared/catalog.js';
import { runEmagreSlimEngineV06 } from '../shared/clinicalEngine.js';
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
  MarketingCampaignRecord,
  RefundRequestRecord
} from '../shared/types.js';

const { Pool } = pg;

export interface OrderDraft {
  orderId: string;
  email: string;
  memberName: string;
  emailConfirmed: boolean;
  paymentStatus: 'pending' | 'approved' | 'rejected';
  includeChaFit21D?: boolean;
  totalAmountBrl?: number;
  couponCode?: string;
  discountAmountBrl?: number;
  affiliateCode?: string;
  paidAt?: string;
  mpPreferenceId?: string;
  mpPaymentId?: string;
  upsellPaymentStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  upsellMpPreferenceId?: string;
  upsellMpPaymentId?: string;
  fbp?: string;
  fbc?: string;
  clientIp?: string;
  clientUserAgent?: string;
  eventSourceUrl?: string;
  metaPurchaseSent?: boolean;
  metaUpsellSent?: boolean;
  isManualGrant?: boolean;
  manualGrantNote?: string;
  currentPaidStep?: number;
  paidTotalSteps?: number;
  paidStepLabel?: string;
  paidReminderSentAt?: string;
  paidReminderChannel?: 'email' | 'whatsapp' | 'auto_email';
  formData?: AssessmentInput;
  updatedAt: string;
}

export interface ClientOtpRecord {
  codeHash: string;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

export interface StoreState {
  assessments: AssessmentRecord[];
  emailOutbox: EmailOutboxItem[];
  gtmEvents: GtmAuditEvent[];
  drafts: Record<string, OrderDraft>;
  leads: LeadRecord[];
  clientOtpCodes?: Record<string, ClientOtpRecord>;
  sentConversionEvents?: Record<string, { eventName: string; status: string; updatedAt: string }>;
  blogPosts: BlogPost[];
  coupons: CouponRecord[];
  affiliates: Record<string, AffiliateProfile>;
  commissions: AffiliateCommission[];
  payoutRequests: AffiliatePayoutRequest[];
  refundRequests: RefundRequestRecord[];
  unsubscribedEmails?: string[];
  marketingCampaigns?: MarketingCampaignRecord[];
}

const STORE_ROW_KEY = 'emagreslim_main_store';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'emagreslim_store.json');

let pgPool: pg.Pool | null = null;
let tableInitialized = false;

export function getDatabaseUrl(): string | undefined {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.STORAGE_DATABASE_URL ||
    process.env.STORAGE_URL ||
    undefined
  )?.trim() || undefined;
}

function getPool(): pg.Pool | null {
  const dbUrl = getDatabaseUrl();
  if (!dbUrl) return null;
  if (!pgPool) {
    const isLocal = dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1');
    pgPool = new Pool({
      connectionString: dbUrl,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 3
    });
  }
  return pgPool;
}

async function ensureTable(pool: pg.Pool): Promise<void> {
  if (tableInitialized) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS emagreslim_kv_store (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS emagreslim_conversion_events (
      event_id TEXT PRIMARY KEY,
      event_name TEXT NOT NULL,
      order_id TEXT,
      status TEXT NOT NULL DEFAULT 'claimed',
      http_status INTEGER,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  tableInitialized = true;
}

const localClaimedEvents = new Set<string>();

/**
 * Reserva atomicamente um event_id no Postgres (INSERT ... ON CONFLICT DO NOTHING).
 * Retorna true apenas na primeira execução; requisições concorrentes (ex.: webhook + /verify) recebem false.
 */
export async function claimConversionEventId(params: {
  eventId: string;
  eventName: string;
  orderId?: string;
}): Promise<boolean> {
  const key = params.eventId.trim();
  if (!key) return false;
  const pool = getPool();
  if (pool) {
    try {
      await ensureTable(pool);
      const res = await pool.query(
        `
        INSERT INTO emagreslim_conversion_events (event_id, event_name, order_id, status)
        VALUES ($1, $2, $3, 'claimed')
        ON CONFLICT (event_id) DO NOTHING
        RETURNING event_id;
        `,
        [key, params.eventName, params.orderId || null]
      );
      return (res.rowCount ?? 0) > 0;
    } catch (err) {
      console.error('Postgres claimConversionEventId error:', err);
      // Em falha transitória de banco, cai para trava de processo local para evitar duplicidade imediata
    }
  }

  if (localClaimedEvents.has(key)) return false;
  localClaimedEvents.add(key);
  return true;
}

export async function updateConversionEventStatus(params: {
  eventId: string;
  status: 'sent' | 'skipped_env' | 'failed';
  httpStatus?: number;
  errorMessage?: string;
}): Promise<void> {
  const key = params.eventId.trim();
  if (!key) return;
  const pool = getPool();
  if (!pool) return;
  try {
    await ensureTable(pool);
    await pool.query(
      `
      UPDATE emagreslim_conversion_events
      SET status = $2,
          http_status = $3,
          error_message = $4,
          updated_at = NOW()
      WHERE event_id = $1;
      `,
      [key, params.status, params.httpStatus ?? null, params.errorMessage?.slice(0, 300) ?? null]
    );
  } catch (err) {
    console.error('Postgres updateConversionEventStatus error:', err);
  }
}

export function createInitialState(): StoreState {
  const now = Date.now();
  const initialCarlos = runEmagreSlimEngineV06(PRESET_SCENARIOS.preset_b_diabetes.data);
  const carlosSubmittedAt = new Date(now - 21 * 3600 * 1000).toISOString();
  const carlosSlaDueAt = new Date(now + 3 * 3600 * 1000).toISOString();

  return {
    assessments: [
      {
        id: 'ASM-2026-0142',
        orderId: 'ORD-2026-8810',
        assessmentNumber: 1,
        memberName: PRESET_SCENARIOS.preset_b_diabetes.data.memberName,
        email: PRESET_SCENARIOS.preset_b_diabetes.data.email,
        status: 'awaiting_review',
        submittedAt: carlosSubmittedAt,
        slaDueAt: carlosSlaDueAt,
        input: PRESET_SCENARIOS.preset_b_diabetes.data,
        engineResult: initialCarlos,
        clarifications: [],
        checkins: [],
        panConfirmedByMember: false,
        memberPanFeedback: ''
      }
    ],
    emailOutbox: [
      {
        id: 'EML-9001',
        idempotencyKey: 'ASM-2026-0142:awaiting_review_24h',
        recipientEmail: PRESET_SCENARIOS.preset_b_diabetes.data.email,
        memberName: PRESET_SCENARIOS.preset_b_diabetes.data.memberName,
        templateKey: 'awaiting_review_24h',
        safeSubject: 'EmagreSLIM — Recebemos sua avaliação (Análise do Nutricionista em até 24h)',
        deliveryStatus: 'delivered',
        createdAt: new Date(now - 21 * 3600 * 1000).toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit'
        }),
        auditNote: 'Canal exclusivo por e-mail · Sem dados clínicos no assunto'
      }
    ],
    gtmEvents: [
      {
        id: 'GTM-001',
        time: new Date(now).toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }),
        eventName: 'page_view_home',
        payload: JSON.stringify({
          path: '/',
          whatsapp_collector: false,
          clinical_status: 'OMITTED'
        }),
        audit: 'OK — Conformidade LGPD/GTM-5THGKLB4 validada'
      }
    ],
    drafts: {},
    leads: [],
    clientOtpCodes: {},
    sentConversionEvents: {},
    blogPosts: [
      {
        id: 'POST-001',
        slug: 'como-emagrecer-comendo-arroz-feijao-todos-os-dias',
        title: 'Por que você não precisa cortar arroz e feijão para emagrecer de verdade',
        category: 'Nutrição na Prática',
        excerpt:
          'Entenda por que dietas extremamente restritivas geram efeito rebote e como ajustar porções caseiras para emagrecer com saciedade.',
        content:
          'Um dos maiores motivos de abandono em qualquer dieta é tentar substituir a alimentação cultural do dia a dia por cardápios artificiais e caros.\n\nO arroz com feijão fornece energia de liberação gradual, fibras e aminoácidos complementares. Quando combinado com uma proteína magra na medida correta e alto volume de folhas verdes e legumes, o prato entrega saciedade prolongada e controla a fome do fim da tarde.\n\nO segredo não está em proibir alimentos comuns, mas em calcular o déficit calórico sustentável para o seu gasto energético real e ter uma lista de substituições equivalentes para manter consistência semana após semana.',
        authorName: 'Equipe Clínica EmagreSLIM',
        status: 'published',
        publishedAt: new Date(now - 2 * 86400 * 1000).toISOString(),
        updatedAt: new Date(now - 2 * 86400 * 1000).toISOString()
      },
      {
        id: 'POST-002',
        slug: 'fome-no-fim-da-tarde-como-controlar-sem-sofrimento',
        title: 'Fome forte no fim da tarde e à noite: o ajuste simples que evita beliscos',
        category: 'Comportamento Alimentar',
        excerpt:
          'Chegar em casa exausto e atacar doces ou pães não é falta de força de vontade — quase sempre é erro de distribuição das refeições.',
        content:
          'Ficar mais de 5 ou 6 horas sem comer entre o almoço e o jantar faz a fome fisiológica se somar ao cansaço mental do fim do dia. O resultado é previsível: beliscos automáticos e perda de controle à noite.\n\nNo método EmagreSLIM, estruturamos um lanche estratégico cerca de 2h30 antes do seu maior pico de fome, combinando fibra e proteína prática (como fruta com aveia, iogurte ou ovo/sanduíche equilibrado).\n\nAlém disso, fracionar a ingestão de água em 4 períodos do dia reduz falsos sinais de fome e melhora a disposição até a hora do jantar.',
        authorName: 'Equipe Clínica EmagreSLIM',
        status: 'published',
        publishedAt: new Date(now - 86400 * 1000).toISOString(),
        updatedAt: new Date(now - 86400 * 1000).toISOString()
      }
    ],
    coupons: [
      {
        id: 'CPN-001',
        code: 'BEMVINDO10',
        discountType: 'percent',
        discountValue: 10,
        active: true,
        usesCount: 0,
        description: '10% de desconto de boas-vindas no Plano EmagreSLIM',
        createdAt: new Date(now).toISOString()
      }
    ],
    affiliates: {},
    commissions: [],
    payoutRequests: [],
    refundRequests: [],
    unsubscribedEmails: [],
    marketingCampaigns: []
  };
}

export async function loadStore(): Promise<StoreState> {
  const pool = getPool();
  if (pool) {
    try {
      await ensureTable(pool);
      const res = await pool.query<{ value: StoreState }>(
        'SELECT value FROM emagreslim_kv_store WHERE key = $1 LIMIT 1',
        [STORE_ROW_KEY]
      );
      if (res.rows[0]?.value) {
        const parsed = res.rows[0].value;
        const defaults = createInitialState();
        return {
          assessments: parsed.assessments || [],
          emailOutbox: parsed.emailOutbox || [],
          gtmEvents: parsed.gtmEvents || [],
          drafts: parsed.drafts || {},
          leads: parsed.leads || [],
          clientOtpCodes: parsed.clientOtpCodes || {},
          sentConversionEvents: parsed.sentConversionEvents || {},
          blogPosts: Array.isArray(parsed.blogPosts) ? parsed.blogPosts : defaults.blogPosts,
          coupons: Array.isArray(parsed.coupons) ? parsed.coupons : defaults.coupons,
          affiliates: parsed.affiliates || {},
          commissions: Array.isArray(parsed.commissions) ? parsed.commissions : [],
          payoutRequests: Array.isArray(parsed.payoutRequests) ? parsed.payoutRequests : [],
          refundRequests: Array.isArray(parsed.refundRequests) ? parsed.refundRequests : [],
          unsubscribedEmails: Array.isArray(parsed.unsubscribedEmails)
            ? parsed.unsubscribedEmails
            : [],
          marketingCampaigns: Array.isArray(parsed.marketingCampaigns)
            ? parsed.marketingCampaigns
            : []
        };
      }
      const initial = createInitialState();
      await saveStore(initial);
      return initial;
    } catch (err) {
      console.error('Postgres loadStore fallback:', err);
    }
  }

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      const initial = createInitialState();
      fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf-8');
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as StoreState;
    const defaults = createInitialState();
    return {
      assessments: parsed.assessments || [],
      emailOutbox: parsed.emailOutbox || [],
      gtmEvents: parsed.gtmEvents || [],
      drafts: parsed.drafts || {},
      leads: parsed.leads || [],
      clientOtpCodes: parsed.clientOtpCodes || {},
      sentConversionEvents: parsed.sentConversionEvents || {},
      blogPosts: Array.isArray(parsed.blogPosts) ? parsed.blogPosts : defaults.blogPosts,
      coupons: Array.isArray(parsed.coupons) ? parsed.coupons : defaults.coupons,
      affiliates: parsed.affiliates || {},
      commissions: Array.isArray(parsed.commissions) ? parsed.commissions : [],
      payoutRequests: Array.isArray(parsed.payoutRequests) ? parsed.payoutRequests : [],
      refundRequests: Array.isArray(parsed.refundRequests) ? parsed.refundRequests : [],
      unsubscribedEmails: Array.isArray(parsed.unsubscribedEmails)
        ? parsed.unsubscribedEmails
        : [],
      marketingCampaigns: Array.isArray(parsed.marketingCampaigns)
        ? parsed.marketingCampaigns
        : []
    };
  } catch {
    return createInitialState();
  }
}

export async function saveStore(state: StoreState): Promise<void> {
  const pool = getPool();
  if (pool) {
    await ensureTable(pool);
    await pool.query(
      `
      INSERT INTO emagreslim_kv_store (key, value, updated_at)
      VALUES ($1, $2::jsonb, NOW())
      ON CONFLICT (key)
      DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
      `,
      [STORE_ROW_KEY, JSON.stringify(state)]
    );
    return;
  }

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.error('File saveStore error:', err);
  }
}
