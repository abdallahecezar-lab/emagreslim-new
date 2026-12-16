import crypto from 'crypto';
import express from 'express';
import nodemailer from 'nodemailer';
import { EMAIL_TEMPLATES, PRESET_SCENARIOS } from '../shared/catalog.js';
import {
  CheckinInputSchema,
  ClarificationInputSchema,
  computeFreeMappingAnalysis,
  evaluateDataSanityLock,
  FreeMappingSchema,
  ManualApprovalInputSchema,
  PaidAssessmentInputSchema,
  runEmagreSlimEngineV06,
  UNUSUAL_DATA_LOCK_MESSAGE
} from '../shared/clinicalEngine.js';
import { buildRichMealSheets } from '../shared/mealBuilder.js';
import type {
  AffiliateCommission,
  AffiliatePayoutRequest,
  AffiliateProfile,
  AssessmentInput,
  AssessmentRecord,
  AssessmentStatus,
  BlogPost,
  CouponRecord,
  EmailOutboxItem,
  EmailTemplateKey,
  GtmAuditEvent,
  LeadRecord,
  LeadStage,
  MarketingAudience,
  MarketingCampaignRecord,
  PixKeyType,
  RefundRequestRecord
} from '../shared/types.js';
import {
  claimConversionEventId,
  createInitialState,
  getDatabaseUrl,
  loadStore,
  saveStore,
  updateConversionEventStatus,
  type OrderDraft,
  type StoreState
} from './store.js';

const PLAN_PRICE_BRL = 67.9;
const CHAFIT_PRICE_BRL = 27.9;
const CHAFIT_DOWNLOAD_URL = '/ebooks/EmagreSLIM_ChaFit_21D.pdf';
const CHAFIT_FILE_NAME = 'EmagreSLIM_ChaFit_21D.pdf';
const AFFILIATE_COMMISSION_RATE = 0.5;
const AFFILIATE_HOLD_DAYS = 10;
const REFUND_GUARANTEE_DAYS = 7;

function computeOrderTotalBrl(includeChaFit21D: boolean): number {
  return includeChaFit21D ? Number((PLAN_PRICE_BRL + CHAFIT_PRICE_BRL).toFixed(2)) : PLAN_PRICE_BRL;
}

function slugifyBlogTitle(title: string): string {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return normalized || `artigo-${Date.now()}`;
}

function normalizeWhatsappDigits(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return '';
  return digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
}

function validateCouponCode(
  state: StoreState,
  rawCode: string | undefined,
  includeChaFit21D: boolean
): {
  valid: boolean;
  coupon?: CouponRecord;
  baseTotalBrl: number;
  discountAmountBrl: number;
  finalTotalBrl: number;
  reason?: string;
} {
  const baseTotalBrl = computeOrderTotalBrl(includeChaFit21D);
  const code = (rawCode || '').trim().toUpperCase();
  if (!code) {
    return {
      valid: false,
      baseTotalBrl,
      discountAmountBrl: 0,
      finalTotalBrl: baseTotalBrl,
      reason: 'Informe um código de cupom.'
    };
  }
  const coupon = (state.coupons || []).find(c => c.code.trim().toUpperCase() === code);
  if (!coupon) {
    return {
      valid: false,
      baseTotalBrl,
      discountAmountBrl: 0,
      finalTotalBrl: baseTotalBrl,
      reason: 'Cupom não encontrado. Verifique o código digitado.'
    };
  }
  if (!coupon.active) {
    return {
      valid: false,
      baseTotalBrl,
      discountAmountBrl: 0,
      finalTotalBrl: baseTotalBrl,
      reason: 'Este cupom não está ativo no momento.'
    };
  }
  if (coupon.expiresAt) {
    const expMs = Date.parse(coupon.expiresAt);
    if (Number.isFinite(expMs) && expMs < Date.now()) {
      return {
        valid: false,
        baseTotalBrl,
        discountAmountBrl: 0,
        finalTotalBrl: baseTotalBrl,
        reason: 'Este cupom já expirou.'
      };
    }
  }
  if (typeof coupon.maxUses === 'number' && coupon.maxUses > 0 && coupon.usesCount >= coupon.maxUses) {
    return {
      valid: false,
      baseTotalBrl,
      discountAmountBrl: 0,
      finalTotalBrl: baseTotalBrl,
      reason: 'Este cupom atingiu o limite máximo de utilizações.'
    };
  }

  let rawDiscount =
    coupon.discountType === 'percent'
      ? baseTotalBrl * (coupon.discountValue / 100)
      : coupon.discountValue;

  const minFinal = includeChaFit21D ? 2.0 : 1.0;
  const maxDiscount = Math.max(0, baseTotalBrl - minFinal);
  rawDiscount = Math.min(Math.max(0, rawDiscount), maxDiscount);
  const discountAmountBrl = Number(rawDiscount.toFixed(2));
  const finalTotalBrl = Number((baseTotalBrl - discountAmountBrl).toFixed(2));

  return {
    valid: true,
    coupon,
    baseTotalBrl,
    discountAmountBrl,
    finalTotalBrl
  };
}

function buildDiscountedCheckoutItems(
  includeChaFit21D: boolean,
  discountAmountBrl: number,
  couponCode?: string
): Array<{
  id: string;
  title: string;
  quantity: number;
  currency_id: string;
  unit_price: number;
}> {
  let planPrice = PLAN_PRICE_BRL;
  let chafitPrice = CHAFIT_PRICE_BRL;

  if (discountAmountBrl > 0) {
    const planDiscount = Math.min(discountAmountBrl, Number((PLAN_PRICE_BRL - 1.0).toFixed(2)));
    planPrice = Number((PLAN_PRICE_BRL - planDiscount).toFixed(2));
    const remainingDiscount = Number((discountAmountBrl - planDiscount).toFixed(2));
    if (includeChaFit21D && remainingDiscount > 0) {
      chafitPrice = Number(Math.max(1.0, CHAFIT_PRICE_BRL - remainingDiscount).toFixed(2));
    }
  }

  const suffix = couponCode && discountAmountBrl > 0 ? ` (Cupom ${couponCode})` : '';
  const items = [
    {
      id: 'emagreslim-avaliacao-completa',
      title: `EmagreSLIM — Avaliação Nutricional Completa & Plano Personalizado${suffix}`,
      quantity: 1,
      currency_id: 'BRL',
      unit_price: planPrice
    }
  ];

  if (includeChaFit21D) {
    items.push({
      id: 'emagreslim-chafit-21d',
      title: 'CháFit 21D — Guia Digital de Chás e Hábitos para Sua Rotina (PDF)',
      quantity: 1,
      currency_id: 'BRL',
      unit_price: chafitPrice
    });
  }
  return items;
}

function ensureAffiliateProfile(
  state: StoreState,
  email: string,
  memberName: string,
  options?: {
    whatsapp?: string;
    commissionRate?: number;
    customReferralCode?: string;
    addedManually?: boolean;
    notes?: string;
  }
): AffiliateProfile {
  const emailNorm = email.trim().toLowerCase();
  if (!state.affiliates) state.affiliates = {};
  const existing = state.affiliates[emailNorm];
  const normalizedRate =
    typeof options?.commissionRate === 'number' &&
    Number.isFinite(options.commissionRate) &&
    options.commissionRate >= 0.01 &&
    options.commissionRate <= 0.9
      ? Number(options.commissionRate.toFixed(4))
      : undefined;

  if (existing) {
    let touched = false;
    if ((!existing.memberName || existing.memberName === 'Membro') && memberName.trim()) {
      existing.memberName = memberName.trim();
      touched = true;
    }
    if (options?.whatsapp && options.whatsapp.trim()) {
      existing.whatsapp = options.whatsapp.trim();
      touched = true;
    }
    if (typeof normalizedRate === 'number') {
      existing.commissionRate = normalizedRate;
      touched = true;
    }
    if (typeof options?.notes === 'string') {
      existing.notes = options.notes.trim() || undefined;
      touched = true;
    }
    if (touched) existing.updatedAt = new Date().toISOString();
    return existing;
  }

  const existingCodes = new Set(
    Object.values(state.affiliates).map(a => a.referralCode.toUpperCase())
  );

  let code = '';
  const customClean = (options?.customReferralCode || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toUpperCase()
    .slice(0, 24);
  if (customClean.length >= 4 && !existingCodes.has(customClean)) {
    code = customClean;
  }

  if (!code) {
    const firstWord = (memberName || 'SLIM')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z]/g, '')
      .toUpperCase()
      .slice(0, 4);
    const prefix = firstWord.length >= 3 ? firstWord : 'SLIM';

    for (let i = 0; i < 12; i++) {
      const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
      const candidate = `${prefix}${rand}`;
      if (!existingCodes.has(candidate)) {
        code = candidate;
        break;
      }
    }
  }
  if (!code) {
    code = `SLIM${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }

  const nowIso = new Date().toISOString();
  const profile: AffiliateProfile = {
    email: emailNorm,
    memberName: memberName.trim() || 'Membro EmagreSLIM',
    referralCode: code,
    whatsapp: options?.whatsapp?.trim() || undefined,
    commissionRate: normalizedRate ?? AFFILIATE_COMMISSION_RATE,
    addedManually: options?.addedManually ? true : undefined,
    notes: options?.notes?.trim() || undefined,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  state.affiliates[emailNorm] = profile;
  return profile;
}

function refreshMaturedCommissions(state: StoreState): boolean {
  if (!state.commissions) state.commissions = [];
  const nowMs = Date.now();
  let changed = false;
  for (const c of state.commissions) {
    if (c.status === 'pending_hold') {
      const availMs = Date.parse(c.availableAt);
      if (Number.isFinite(availMs) && availMs <= nowMs) {
        c.status = 'available';
        changed = true;
      }
    }
  }
  return changed;
}

function collectAffiliateWhatsappSet(state: StoreState, affiliateEmailNorm: string): Set<string> {
  const phones = new Set<string>();
  const affProfile = state.affiliates?.[affiliateEmailNorm];
  if (affProfile?.whatsapp) {
    const d = normalizeWhatsappDigits(affProfile.whatsapp);
    if (d) phones.add(d);
  }
  for (const lead of state.leads || []) {
    if (lead.email.trim().toLowerCase() === affiliateEmailNorm) {
      const d = normalizeWhatsappDigits(lead.whatsapp);
      if (d) phones.add(d);
    }
  }
  for (const asm of state.assessments || []) {
    if (asm.email.trim().toLowerCase() === affiliateEmailNorm) {
      const d = normalizeWhatsappDigits(asm.input?.whatsapp);
      if (d) phones.add(d);
    }
  }
  for (const draft of Object.values(state.drafts || {})) {
    if (draft.email.trim().toLowerCase() === affiliateEmailNorm) {
      const d = normalizeWhatsappDigits(draft.formData?.whatsapp);
      if (d) phones.add(d);
    }
  }
  return phones;
}

function recordAffiliateCommission(
  state: StoreState,
  params: {
    orderId: string;
    buyerEmail: string;
    buyerName: string;
    buyerWhatsapp?: string;
    paidAmountBrl: number;
    affiliateCode?: string;
  }
): AffiliateCommission | null {
  const codeNorm = (params.affiliateCode || '').trim().toUpperCase();
  if (!codeNorm || params.paidAmountBrl <= 0) return null;
  if (!state.commissions) state.commissions = [];
  if (state.commissions.some(c => c.orderId === params.orderId)) {
    return null;
  }

  const affiliate = Object.values(state.affiliates || {}).find(
    a => a.referralCode.trim().toUpperCase() === codeNorm
  );
  if (!affiliate) return null;

  const affiliateEmailNorm = affiliate.email.trim().toLowerCase();
  const buyerEmailNorm = params.buyerEmail.trim().toLowerCase();

  // Trava anti-autoindicação por e-mail
  if (affiliateEmailNorm === buyerEmailNorm) {
    recordSanitizedGtmEvent(state, 'affiliate_self_referral_blocked', {
      order_id: params.orderId,
      reason: 'same_email'
    });
    return null;
  }

  // Trava anti-autoindicação por WhatsApp
  const buyerPhone = normalizeWhatsappDigits(params.buyerWhatsapp);
  if (buyerPhone) {
    const affPhones = collectAffiliateWhatsappSet(state, affiliateEmailNorm);
    if (affPhones.has(buyerPhone)) {
      recordSanitizedGtmEvent(state, 'affiliate_self_referral_blocked', {
        order_id: params.orderId,
        reason: 'same_whatsapp'
      });
      return null;
    }
  }

  const appliedRate =
    typeof affiliate.commissionRate === 'number' &&
    Number.isFinite(affiliate.commissionRate) &&
    affiliate.commissionRate >= 0.01 &&
    affiliate.commissionRate <= 0.9
      ? affiliate.commissionRate
      : AFFILIATE_COMMISSION_RATE;

  const now = Date.now();
  const commission: AffiliateCommission = {
    id: `COM-${now}-${Math.floor(100 + Math.random() * 899)}`,
    affiliateEmail: affiliateEmailNorm,
    affiliateCode: affiliate.referralCode,
    orderId: params.orderId,
    buyerName: params.buyerName.trim() || 'Cliente EmagreSLIM',
    buyerEmail: buyerEmailNorm,
    orderAmountBrl: Number(params.paidAmountBrl.toFixed(2)),
    commissionRate: appliedRate,
    commissionBrl: Number((params.paidAmountBrl * appliedRate).toFixed(2)),
    status: 'pending_hold',
    createdAt: new Date(now).toISOString(),
    availableAt: new Date(now + AFFILIATE_HOLD_DAYS * 86400 * 1000).toISOString()
  };

  state.commissions.unshift(commission);
  return commission;
}

function cancelCommissionForOrder(state: StoreState, orderId: string, reason: string): boolean {
  if (!state.commissions) state.commissions = [];
  let cancelledAny = false;
  for (const c of state.commissions) {
    if (c.orderId === orderId && c.status !== 'paid' && c.status !== 'cancelled_refund') {
      const prevPayoutId = c.payoutRequestId;
      c.status = 'cancelled_refund';
      c.cancelReason = reason;
      c.payoutRequestId = undefined;
      cancelledAny = true;

      if (prevPayoutId && state.payoutRequests) {
        const payout = state.payoutRequests.find(p => p.id === prevPayoutId && p.status === 'requested');
        if (payout) {
          payout.commissionIds = payout.commissionIds.filter(id => id !== c.id);
          payout.amountBrl = Number(Math.max(0, payout.amountBrl - c.commissionBrl).toFixed(2));
          if (payout.commissionIds.length === 0 || payout.amountBrl <= 0) {
            payout.status = 'rejected';
            payout.processedAt = new Date().toISOString();
            payout.adminNote = `Saque cancelado automaticamente: ${reason}`;
          }
        }
      }
    }
  }
  return cancelledAny;
}

function onOrderApprovedSideEffects(state: StoreState, draft: OrderDraft): void {
  if (!draft.paidAt) {
    draft.paidAt = new Date().toISOString();
  }
  // 1. Todo cliente que compra ganha automaticamente seu perfil e link de afiliado (50%)
  ensureAffiliateProfile(state, draft.email, draft.memberName);

  // 2. Incrementa contador de uso do cupom aplicado
  if (draft.couponCode) {
    const codeNorm = draft.couponCode.trim().toUpperCase();
    const coupon = (state.coupons || []).find(c => c.code.trim().toUpperCase() === codeNorm);
    if (coupon) {
      coupon.usesCount = (coupon.usesCount || 0) + 1;
    }
  }

  // 3. Registra comissão de 50% para o afiliado indicador (carência de 10 dias)
  if (draft.affiliateCode) {
    const paidAmount =
      typeof draft.totalAmountBrl === 'number'
        ? draft.totalAmountBrl
        : computeOrderTotalBrl(Boolean(draft.includeChaFit21D));
    recordAffiliateCommission(state, {
      orderId: draft.orderId,
      buyerEmail: draft.email,
      buyerName: draft.memberName,
      buyerWhatsapp: draft.formData?.whatsapp,
      paidAmountBrl: paidAmount,
      affiliateCode: draft.affiliateCode
    });
  }
}

function generateOrderId(): string {
  return `ORD-2026-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function getAdminPassword(): string {
  return process.env.ADMIN_PASSWORD?.trim() || 'emagreslim2026';
}

function getTokenSecret(): string {
  return (
    process.env.ADMIN_TOKEN_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    'emagreslim-dev-token-secret'
  );
}

function signAdminToken(): string {
  const exp = Date.now() + 12 * 3600 * 1000;
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getTokenSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(payload)
    .digest('base64url');
  if (sig.length !== expectedSig.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function signOrderResumeToken(orderId: string): string {
  return crypto
    .createHmac('sha256', getTokenSecret())
    .update(`order-resume:${orderId.trim()}`)
    .digest('base64url')
    .slice(0, 32);
}

function verifyOrderResumeToken(orderId: string, token: string | undefined): boolean {
  if (!orderId || !token) return false;
  const expected = signOrderResumeToken(orderId);
  const a = Buffer.from(token.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function buildPaidQuestionnaireUrl(baseUrl: string, orderId: string): string {
  const token = signOrderResumeToken(orderId);
  return `${baseUrl}/?mp_status=approved&order_id=${encodeURIComponent(orderId)}&resume_token=${encodeURIComponent(token)}`;
}

function buildPurchaseConfirmedEmailHtml(params: {
  orderId: string;
  totalAmountBrl: number;
  includeChaFit21D?: boolean;
  resumeUrl: string;
  portalUrl: string;
}): string {
  const formattedTotal = params.totalAmountBrl.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
  return `
    <div style="margin: 18px 0; padding: 18px; background: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 12px;">
      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 700; color: #03422A;">
        Pedido #${escapeHtml(params.orderId)} · ${escapeHtml(formattedTotal)}${params.includeChaFit21D ? ' (Plano + CháFit 21D)' : ''}
      </p>
      <p style="margin: 0 0 14px 0; font-size: 13px; line-height: 1.55; color: #1c1917;">
        Clique no botão abaixo para abrir diretamente o seu <strong>Questionário Pago</strong> (com seus dados já puxados automaticamente) e liberar seu Plano Alimentar personalizado:
      </p>
      <p style="margin: 0 0 12px 0;">
        <a href="${escapeHtml(params.resumeUrl)}" style="display: inline-block; padding: 13px 22px; background: #03422A; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; border-radius: 10px;">
          Continuar Questionário Pago Agora →
        </a>
      </p>
      <p style="margin: 0; font-size: 11px; color: #57534e; line-height: 1.5;">
        Seu progresso é salvo automaticamente a cada etapa. Se precisar continuar depois, basta clicar novamente neste botão ou acessar a <a href="${escapeHtml(params.portalUrl)}" style="color: #03422A; font-weight: 600;">Área do Cliente</a>.
      </p>
    </div>
  `;
}

function extractBearerToken(req: express.Request): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return undefined;
}

function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const token = extractBearerToken(req);
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Acesso restrito à equipe clínica. Faça login no /admin.' });
    return;
  }
  next();
}

function signClientToken(email: string): string {
  const exp = Date.now() + 7 * 24 * 3600 * 1000;
  const payload = Buffer.from(
    JSON.stringify({ role: 'client', email: email.trim().toLowerCase(), exp })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getTokenSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyClientToken(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(payload)
    .digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      role?: string;
      email?: string;
      exp?: number;
    };
    if (
      parsed.role === 'client' &&
      typeof parsed.email === 'string' &&
      parsed.email.includes('@') &&
      typeof parsed.exp === 'number' &&
      parsed.exp > Date.now()
    ) {
      return parsed.email.trim().toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

function hashClientOtp(emailNorm: string, code: string): string {
  return crypto
    .createHmac('sha256', getTokenSecret())
    .update(`${emailNorm}:${code.trim()}`)
    .digest('hex');
}

function resolvePublicBaseUrl(req: express.Request): string {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildFreeMappingEmailHtml(params: {
  weightKg: number;
  targetWeightKg: number;
  age: number;
  heightCm: number;
  sex: 'feminino' | 'masculino';
  waterIntakeLiters: number;
  exerciseMinutesPerWeek: number;
  baseUrl: string;
}): string {
  const analysis = computeFreeMappingAnalysis({
    ...PRESET_SCENARIOS.preset_a_eligible.data,
    sex: params.sex,
    age: params.age,
    weightKg: params.weightKg,
    heightCm: params.heightCm,
    targetWeightKg: params.targetWeightKg,
    waterIntakeLiters: params.waterIntakeLiters,
    exerciseMinutesPerWeek: params.exerciseMinutesPerWeek,
    healthConditions: ['nenhuma'],
    bariatricHistory: false
  });

  return `
    <div style="margin: 20px 0; padding: 18px; background: #F9F8F4; border: 1px solid #e7e5e4; border-radius: 10px;">
      <p style="font-size: 13px; font-weight: bold; color: #03422A; margin: 0 0 12px 0;">Resumo da Sua Avaliação Inicial Gratuita</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #292524;">
        <tr>
          <td style="padding: 6px 0; border-bottom: 1px solid #e7e5e4;"><strong>Ponto de partida → Meta:</strong></td>
          <td style="padding: 6px 0; border-bottom: 1px solid #e7e5e4; text-align: right;">${escapeHtml(params.weightKg)} kg → ${escapeHtml(params.targetWeightKg)} kg (IMC ${escapeHtml(analysis.bmi)} → ${escapeHtml(analysis.targetBmi)})</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; border-bottom: 1px solid #e7e5e4;"><strong>Gasto energético estimado (TDEE):</strong></td>
          <td style="padding: 6px 0; border-bottom: 1px solid #e7e5e4; text-align: right;">~${escapeHtml(analysis.tdeeKcal)} kcal/dia</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; border-bottom: 1px solid #e7e5e4;"><strong>Faixa estimada para emagrecer:</strong></td>
          <td style="padding: 6px 0; border-bottom: 1px solid #e7e5e4; text-align: right; color: #03422A; font-weight: bold;">~${escapeHtml(analysis.estimatedDietKcal)} kcal/dia</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; border-bottom: 1px solid #e7e5e4;"><strong>Meta diária de água:</strong></td>
          <td style="padding: 6px 0; border-bottom: 1px solid #e7e5e4; text-align: right;">${escapeHtml((analysis.idealWaterMl / 1000).toFixed(1))} L/dia (${escapeHtml(analysis.idealWaterCups)} copos de 250 ml)</td>
        </tr>
        <tr>
          <td style="padding: 6px 0;"><strong>Ciclos estimados até a meta:</strong></td>
          <td style="padding: 6px 0; text-align: right;">${analysis.kgToLose > 0 ? `${escapeHtml(analysis.estimatedEvaluationsMin)} a ${escapeHtml(analysis.estimatedEvaluationsMax)} avaliações` : '1 avaliação de manutenção'}</td>
        </tr>
      </table>
      <p style="font-size: 12px; color: #57534e; margin: 14px 0 0 0; line-height: 1.5;">
        <strong>Movimento sugerido:</strong> ${escapeHtml(analysis.exerciseRecommendationTitle)} — ${escapeHtml(analysis.exerciseRecommendationDetail)}
      </p>
      <div style="margin-top: 16px;">
        <a href="${escapeHtml(params.baseUrl)}/cliente" style="display: inline-block; background: #03422A; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: bold; padding: 10px 18px; border-radius: 8px;">
          Acessar minha Área do Cliente
        </a>
      </div>
    </div>
  `;
}

function buildPlanDeliveredEmailHtml(record: AssessmentRecord, baseUrl: string): string {
  const rx = record.engineResult.prescription;
  if (!rx) return '';

  const sheets = buildRichMealSheets(record);
  const mealsHtml = rx.manualPlanText
    ? `<div style="margin: 14px 0; padding: 14px; background: #ffffff; border: 1px solid #e7e5e4; border-radius: 8px; white-space: pre-wrap; font-size: 13px; line-height: 1.6; color: #292524;">${escapeHtml(rx.manualPlanText)}</div>`
    : sheets
        .map(sheet => {
          const formulaLines = sheet.formula
            .map(
              f =>
                `<li style="margin: 3px 0;"><strong>${escapeHtml(f.label)}:</strong> ${escapeHtml(f.gramsLabel)} (${escapeHtml(f.measureHint)})</li>`
            )
            .join('');
          const bandsHtml = sheet.bands
            .map(
              b =>
                `<p style="font-size: 12px; color: #44403c; margin: 6px 0;"><strong>${escapeHtml(b.title)}:</strong> ${escapeHtml(b.itemsText)}</p>`
            )
            .join('');
          return `
            <div style="margin: 12px 0; padding: 14px; background: #ffffff; border: 1px solid #e7e5e4; border-radius: 8px;">
              <p style="font-size: 14px; font-weight: bold; color: #03422A; margin: 0 0 4px 0;">
                ${escapeHtml(sheet.orderLabel)} · ${escapeHtml(sheet.title)} (${escapeHtml(sheet.suggestedWindow)})
              </p>
              <p style="font-size: 12px; color: #57534e; margin: 0 0 8px 0;">~${escapeHtml(sheet.estimatedKcal)} kcal · ~${escapeHtml(sheet.estimatedProteinG)} g proteína</p>
              <ul style="margin: 0 0 8px 18px; padding: 0; font-size: 12px; color: #292524;">${formulaLines}</ul>
              ${bandsHtml}
            </div>
          `;
        })
        .join('');

  const chaFitBlock = record.includeChaFit21D
    ? `
      <div style="margin: 18px 0; padding: 16px; background: #03422A; color: #ffffff; border-radius: 10px;">
        <p style="font-size: 13px; font-weight: bold; color: #A3E635; margin: 0 0 6px 0;">Complemento Digital Liberado</p>
        <p style="font-size: 15px; font-weight: bold; margin: 0 0 6px 0;">E-book CháFit 21D (PDF)</p>
        <p style="font-size: 12px; color: #ecfdf5; margin: 0 0 12px 0; line-height: 1.5;">
          Clique abaixo para baixar seu guia digital de 21 dias com receitas de infusões por horário e orientações de rotina.
        </p>
        <a href="${escapeHtml(baseUrl)}${CHAFIT_DOWNLOAD_URL}" style="display: inline-block; background: #ffffff; color: #03422A; text-decoration: none; font-size: 13px; font-weight: bold; padding: 10px 16px; border-radius: 8px;">
          Baixar E-book CháFit 21D (PDF)
        </a>
        <p style="font-size: 11px; color: #d1fae5; margin: 10px 0 0 0;">
          Aviso: material informativo. Gestantes, lactantes, hipertensos ou pessoas em uso contínuo de medicamentos devem consultar médico ou nutricionista antes de consumir ervas e infusões.
        </p>
      </div>
    `
    : '';

  return `
    <div style="margin: 18px 0; padding: 16px; background: #F9F8F4; border: 1px solid #e7e5e4; border-radius: 10px;">
      <p style="font-size: 13px; font-weight: bold; color: #03422A; margin: 0 0 10px 0;">Suas Metas Diárias — Plano EmagreSLIM (${escapeHtml(record.id)})</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #292524;">
        <tr>
          <td style="padding: 5px 0; border-bottom: 1px solid #e7e5e4;"><strong>Meta calórica:</strong></td>
          <td style="padding: 5px 0; border-bottom: 1px solid #e7e5e4; text-align: right;"><strong>${escapeHtml(rx.targetKcal)} kcal/dia</strong></td>
        </tr>
        <tr>
          <td style="padding: 5px 0; border-bottom: 1px solid #e7e5e4;"><strong>Proteínas / Carboidratos / Gorduras:</strong></td>
          <td style="padding: 5px 0; border-bottom: 1px solid #e7e5e4; text-align: right;">${escapeHtml(rx.macros.proteinG)}g / ${escapeHtml(rx.macros.carbsG)}g / ${escapeHtml(rx.macros.fatG)}g</td>
        </tr>
        <tr>
          <td style="padding: 5px 0;"><strong>Meta de hidratação:</strong></td>
          <td style="padding: 5px 0; text-align: right;">${escapeHtml((rx.waterTargetMl / 1000).toFixed(1))} L/dia (${escapeHtml(rx.waterTargetMl)} ml)</td>
        </tr>
      </table>
    </div>
    <p style="font-size: 14px; font-weight: bold; color: #1c1917; margin: 18px 0 8px 0;">Seu Cardápio Diário Personalizado:</p>
    ${mealsHtml}
    ${chaFitBlock}
    <div style="margin-top: 18px; padding: 14px; background: #F9F8F4; border: 1px solid #e7e5e4; border-radius: 8px;">
      <p style="font-size: 12px; color: #44403c; margin: 0 0 10px 0;">
        <strong>Perdeu o PDF ou quer fazer sua próxima reavaliação?</strong> Seus planos e avaliações ficam sempre salvos na sua Área do Cliente:
      </p>
      <a href="${escapeHtml(baseUrl)}/cliente" style="display: inline-block; background: #03422A; color: #ffffff; text-decoration: none; font-size: 12px; font-weight: bold; padding: 9px 16px; border-radius: 8px;">
        Abrir minha Área do Cliente
      </a>
    </div>
  `;
}

function cleanEnvValue(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getSmtpConfig(): {
  configured: boolean;
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
} {
  const rawHost = cleanEnvValue(process.env.SMTP_HOST) || 'smtp.hostinger.com';
  const host = rawHost.toLowerCase() === 'mtp.hostinger.com' ? 'smtp.hostinger.com' : rawHost;
  const portRaw = Number(cleanEnvValue(process.env.SMTP_PORT) || '465');
  const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 465;
  const user = cleanEnvValue(process.env.SMTP_USER);
  const pass = cleanEnvValue(process.env.SMTP_PASS);
  const from = cleanEnvValue(process.env.SMTP_FROM_EMAIL) || (user ? `EmagreSLIM <${user}>` : '');
  return {
    configured: Boolean(user && pass),
    host,
    port,
    user,
    pass,
    from
  };
}

function resolveEmailTemplate(templateKey: EmailTemplateKey): { subject: string; body: string } {
  const found = EMAIL_TEMPLATES[templateKey];
  if (found && found.subject && found.body) return found;
  if (templateKey === 'client_access_code') {
    return {
      subject: 'EmagreSLIM — Seu código de acesso seguro',
      body:
        'Olá {{memberName}}, use o código de 6 dígitos abaixo para acessar sua Área do Cliente EmagreSLIM (dietas, PDFs, reavaliações e painel de afiliado). Se você não solicitou este código, pode ignorar este e-mail.'
    };
  }
  return {
    subject: 'EmagreSLIM — Atualização do seu atendimento',
    body: 'Olá {{memberName}}, há uma nova atualização disponível na sua Área do Cliente EmagreSLIM.'
  };
}

function isSmtpConfigured(): boolean {
  return getSmtpConfig().configured;
}

function isEmailProviderConfigured(): boolean {
  return isSmtpConfigured() || Boolean(process.env.RESEND_API_KEY?.trim());
}

async function sendRealEmail(params: {
  to: string;
  subject: string;
  memberName: string;
  templateKey: EmailTemplateKey;
  assessmentNumber?: number;
  orderId?: string;
  extraHtml?: string;
}): Promise<{
  status: 'delivered' | 'failed' | 'unconfigured';
  provider?: 'smtp' | 'resend';
  errorDetail?: string;
}> {
  const tpl = resolveEmailTemplate(params.templateKey);
  const safeName = escapeHtml(params.memberName);
  const safeBody = escapeHtml(
    tpl.body
      .replace(/\{\{memberName\}\}/g, params.memberName)
      .replace(/\{\{assessmentNumber\}\}/g, String(params.assessmentNumber ?? 1))
      .replace(/\{\{orderId\}\}/g, params.orderId || '')
      .replace(/\{\{email\}\}/g, params.to)
  ).replace(/\n/g, '<br />');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #1c1917; max-width: 640px; margin: 0 auto; padding: 20px; background: #F9F8F4;">
      <div style="background: #ffffff; border: 1px solid #e7e5e4; border-radius: 12px; padding: 26px;">
        <p style="font-size: 14px; font-weight: bold; color: #03422A; margin: 0 0 8px 0;">EMAGRE<span style="color: #73AF04;">SLIM</span></p>
        <h1 style="font-size: 20px; margin: 0 0 14px 0; color: #1c1917;">Olá, ${safeName}!</h1>
        <p style="font-size: 14px; line-height: 1.6; color: #44403c; margin: 0 0 16px 0;">
          ${safeBody}
        </p>
        ${params.extraHtml || ''}
        <p style="font-size: 12px; color: #78716c; border-top: 1px solid #e7e5e4; padding-top: 16px; margin: 18px 0 0 0;">
          Mensagem automática enviada pelo canal oficial EmagreSLIM. Seus dados clínicos são protegidos e nunca são expostos no assunto do e-mail.
        </p>
      </div>
    </div>
  `;

  // 1. Prioridade: SMTP próprio (ex.: Hostinger suporte@emagreslim.com.br)
  const smtp = getSmtpConfig();
  if (smtp.configured) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: { user: smtp.user, pass: smtp.pass },
        connectionTimeout: 6000,
        greetingTimeout: 6000,
        socketTimeout: 8000
      });

      await transporter.sendMail({
        from: smtp.from,
        to: params.to,
        replyTo: smtp.user,
        subject: params.subject,
        html
      });
      return { status: 'delivered', provider: 'smtp' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido no SMTP';
      console.error('SMTP email send error:', msg);
      return { status: 'failed', provider: 'smtp', errorDetail: msg.slice(0, 140) };
    }
  }

  // 2. Alternativa: Resend API
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return { status: 'unconfigured' };

  const from = process.env.RESEND_FROM_EMAIL?.trim() || 'EmagreSLIM <onboarding@resend.dev>';

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html
      })
    });
    if (res.ok) {
      return { status: 'delivered', provider: 'resend' };
    }
    const errText = await res.text().catch(() => '');
    console.error('Resend API error:', res.status, errText);
    return {
      status: 'failed',
      provider: 'resend',
      errorDetail: `HTTP ${res.status}: ${errText.slice(0, 140)}`
    };
  } catch (err) {
    console.error('Resend network error:', err);
    return {
      status: 'failed',
      provider: 'resend',
      errorDetail: 'Erro de rede ao conectar à API do Resend'
    };
  }
}

export function signUnsubscribeToken(email: string): string {
  const norm = email.trim().toLowerCase();
  return crypto
    .createHmac('sha256', getTokenSecret())
    .update(`newsletter-optout:${norm}`)
    .digest('base64url');
}

export function verifyUnsubscribeToken(email: string, token: string): boolean {
  const norm = email.trim().toLowerCase();
  const cleanToken = String(token || '').trim();
  if (!norm || !norm.includes('@') || !cleanToken) return false;
  const expected = signUnsubscribeToken(norm);
  if (cleanToken.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(cleanToken), Buffer.from(expected));
  } catch {
    return false;
  }
}

function buildUnsubscribeUrl(baseUrl: string, email: string): string {
  const norm = email.trim().toLowerCase();
  const token = signUnsubscribeToken(norm);
  return `${baseUrl}/api/newsletter/unsubscribe?email=${encodeURIComponent(norm)}&token=${encodeURIComponent(token)}`;
}

function buildResubscribeUrl(baseUrl: string, email: string): string {
  const norm = email.trim().toLowerCase();
  const token = signUnsubscribeToken(norm);
  return `${baseUrl}/api/newsletter/resubscribe?email=${encodeURIComponent(norm)}&token=${encodeURIComponent(token)}`;
}

function sanitizeMarketingUrl(rawUrl: string | undefined, baseUrl: string): string | undefined {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/')) {
    return `${baseUrl}${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function collectNewsletterRecipients(
  state: StoreState,
  audience: MarketingAudience
): {
  recipients: Array<{ email: string; memberName: string; isPaid: boolean }>;
  skippedUnsubscribedCount: number;
} {
  const unsubSet = new Set(
    (state.unsubscribedEmails || []).map(e => String(e || '').trim().toLowerCase()).filter(Boolean)
  );
  const byEmail = new Map<
    string,
    { email: string; memberName: string; isPaid: boolean; isQuizIncomplete: boolean }
  >();

  const register = (
    rawEmail: unknown,
    rawName: unknown,
    isPaid: boolean,
    isQuizIncomplete = false
  ) => {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    const prev = byEmail.get(email);
    const name = String(rawName || '').trim() || prev?.memberName || 'Participante';
    const nextIsPaid = Boolean(prev?.isPaid || isPaid);
    // Só marca como quiz incompleto se o contato nunca concluiu avaliação grátis nem pagou
    const nextIncomplete = nextIsPaid
      ? false
      : prev
        ? prev.isQuizIncomplete && isQuizIncomplete
        : isQuizIncomplete;
    byEmail.set(email, {
      email,
      memberName: name,
      isPaid: nextIsPaid,
      isQuizIncomplete: nextIncomplete
    });
  };

  for (const lead of state.leads || []) {
    const isPaid = lead.stage === 'cliente_pago' || lead.stage === 'cliente_com_chafit';
    register(lead.email, lead.memberName, isPaid, lead.stage === 'quiz_em_andamento');
  }
  for (const draft of Object.values(state.drafts || {})) {
    register(draft.email, draft.memberName, draft.paymentStatus === 'approved', false);
  }
  for (const asm of state.assessments || []) {
    register(asm.email, asm.memberName, true, false);
  }
  for (const eml of state.emailOutbox || []) {
    if (eml.templateKey === 'free_mapping_summary') {
      register(eml.recipientEmail, eml.memberName, false, false);
    }
  }

  const recipients: Array<{ email: string; memberName: string; isPaid: boolean }> = [];
  let skippedUnsubscribedCount = 0;

  for (const contact of byEmail.values()) {
    if (audience === 'leads_only' && contact.isPaid) continue;
    if (audience === 'paid_only' && !contact.isPaid) continue;
    if (audience === 'quiz_incomplete' && (!contact.isQuizIncomplete || contact.isPaid)) continue;
    if (unsubSet.has(contact.email)) {
      skippedUnsubscribedCount += 1;
      continue;
    }
    recipients.push({
      email: contact.email,
      memberName: contact.memberName,
      isPaid: contact.isPaid
    });
  }

  return { recipients, skippedUnsubscribedCount };
}

function buildBrandedMarketingEmailHtml(params: {
  memberName: string;
  headline: string;
  eyebrow?: string;
  bodyText: string;
  coverImageUrl?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  unsubscribeUrl: string;
}): string {
  const firstName = params.memberName.trim().split(/\s+/)[0] || 'tudo bem';
  const personalizedBody = params.bodyText
    .replace(/\{\{\s*nome\s*\}\}/gi, firstName)
    .replace(/\{\{\s*memberName\s*\}\}/gi, params.memberName.trim() || firstName);
  const paragraphs = personalizedBody
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean);

  const paragraphsHtml = paragraphs
    .map(
      p =>
        `<p style="font-size: 14.5px; line-height: 1.65; color: #44403c; margin: 0 0 14px 0;">${escapeHtml(
          p
        ).replace(/\n/g, '<br />')}</p>`
    )
    .join('');

  const safeCover =
    params.coverImageUrl && /^https?:\/\//i.test(params.coverImageUrl)
      ? params.coverImageUrl
      : undefined;

  const coverHtml = safeCover
    ? `<div style="margin: 0 0 18px 0; border-radius: 10px; overflow: hidden; border: 1px solid #e7e5e4;"><img src="${escapeHtml(
        safeCover
      )}" alt="${escapeHtml(params.headline)}" style="width: 100%; max-height: 280px; object-fit: cover; display: block;" /></div>`
    : '';

  const ctaHtml =
    params.ctaLabel && params.ctaUrl
      ? `<div style="margin: 22px 0 6px 0;"><a href="${escapeHtml(
          params.ctaUrl
        )}" style="display: inline-block; background: #03422A; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 14px; padding: 12px 24px; border-radius: 10px;">${escapeHtml(
          params.ctaLabel
        )}</a></div>`
      : '';

  return `
    <div style="font-family: Arial, sans-serif; color: #1c1917; max-width: 640px; margin: 0 auto; padding: 20px; background: #F9F8F4;">
      <div style="background: #ffffff; border: 1px solid #e7e5e4; border-radius: 14px; padding: 28px;">
        <div style="border-bottom: 2px solid #73AF04; padding-bottom: 12px; margin-bottom: 18px;">
          <p style="font-size: 15px; font-weight: bold; color: #03422A; margin: 0;">EMAGRE<span style="color: #73AF04;">SLIM</span></p>
          ${
            params.eyebrow
              ? `<p style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.06em; color: #57534e; margin: 4px 0 0 0;">${escapeHtml(
                  params.eyebrow
                )}</p>`
              : ''
          }
        </div>
        ${coverHtml}
        <h1 style="font-size: 21px; line-height: 1.3; margin: 0 0 14px 0; color: #03422A;">${escapeHtml(
          params.headline
        )}</h1>
        ${paragraphsHtml}
        ${ctaHtml}
        <div style="border-top: 1px solid #e7e5e4; margin-top: 24px; padding-top: 14px; font-size: 11.5px; color: #78716c; line-height: 1.55;">
          <p style="margin: 0 0 6px 0;">
            Você recebeu este e-mail porque realizou uma avaliação ou cadastro na plataforma EmagreSLIM.
          </p>
          <p style="margin: 0;">
            Não deseja mais receber nossos conteúdos e novidades?
            <a href="${escapeHtml(
              params.unsubscribeUrl
            )}" style="color: #03422A; font-weight: bold; text-decoration: underline;">Cancelar recebimento</a>
          </p>
        </div>
      </div>
    </div>
  `;
}

async function sendBrandedNewsletterBatch(
  state: StoreState,
  baseUrl: string,
  params: {
    type: 'campaign' | 'blog_post';
    subject: string;
    headline: string;
    eyebrow?: string;
    bodyText: string;
    coverImageUrl?: string;
    ctaLabel?: string;
    ctaUrl?: string;
    audience: MarketingAudience;
    blogPostId?: string;
    blogSlug?: string;
    testEmail?: string;
  }
): Promise<{
  sentCount: number;
  failedCount: number;
  skippedUnsubscribedCount: number;
  mode: 'smtp' | 'resend' | 'simulated_no_provider';
  campaign?: MarketingCampaignRecord;
  errorDetail?: string;
}> {
  const safeCtaUrl = sanitizeMarketingUrl(params.ctaUrl, baseUrl);

  const isTest = Boolean(params.testEmail && params.testEmail.includes('@'));
  let recipients: Array<{ email: string; memberName: string }>;
  let skippedUnsubscribedCount = 0;

  if (isTest && params.testEmail) {
    recipients = [{ email: params.testEmail.trim().toLowerCase(), memberName: 'Equipe EmagreSLIM' }];
  } else {
    const collected = collectNewsletterRecipients(state, params.audience);
    recipients = collected.recipients;
    skippedUnsubscribedCount = collected.skippedUnsubscribedCount;
  }

  let sentCount = 0;
  let failedCount = 0;
  let lastError: string | undefined;
  const smtp = getSmtpConfig();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const mode: 'smtp' | 'resend' | 'simulated_no_provider' = smtp.configured
    ? 'smtp'
    : resendKey
      ? 'resend'
      : 'simulated_no_provider';

  if (recipients.length > 0) {
    if (mode === 'smtp') {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        pool: true,
        maxConnections: 2,
        maxMessages: 50,
        auth: { user: smtp.user, pass: smtp.pass },
        connectionTimeout: 7000,
        greetingTimeout: 7000,
        socketTimeout: 10000
      });
      try {
        for (const r of recipients) {
          const unsubUrl = buildUnsubscribeUrl(baseUrl, r.email);
          const firstName = r.memberName.trim().split(/\s+/)[0] || 'tudo bem';
          const personalizedSubject = params.subject
            .replace(/\{\{\s*nome\s*\}\}/gi, firstName)
            .replace(/\{\{\s*memberName\s*\}\}/gi, r.memberName);
          const html = buildBrandedMarketingEmailHtml({
            memberName: r.memberName,
            headline: params.headline.replace(/\{\{\s*nome\s*\}\}/gi, firstName),
            eyebrow: params.eyebrow,
            bodyText: params.bodyText,
            coverImageUrl: params.coverImageUrl,
            ctaLabel: params.ctaLabel,
            ctaUrl: safeCtaUrl,
            unsubscribeUrl: unsubUrl
          });
          try {
            await transporter.sendMail({
              from: smtp.from,
              to: r.email,
              replyTo: smtp.user,
              subject: personalizedSubject,
              html,
              headers: {
                'List-Unsubscribe': `<${unsubUrl}>`
              }
            });
            sentCount += 1;
          } catch (err) {
            failedCount += 1;
            lastError = err instanceof Error ? err.message.slice(0, 140) : 'Erro SMTP no envio';
            console.error('Newsletter SMTP send error:', r.email, lastError);
          }
        }
      } finally {
        transporter.close();
      }
    } else if (mode === 'resend' && resendKey) {
      const from = process.env.RESEND_FROM_EMAIL?.trim() || 'EmagreSLIM <onboarding@resend.dev>';
      for (const r of recipients) {
        const unsubUrl = buildUnsubscribeUrl(baseUrl, r.email);
        const firstName = r.memberName.trim().split(/\s+/)[0] || 'tudo bem';
        const personalizedSubject = params.subject
          .replace(/\{\{\s*nome\s*\}\}/gi, firstName)
          .replace(/\{\{\s*memberName\s*\}\}/gi, r.memberName);
        const html = buildBrandedMarketingEmailHtml({
          memberName: r.memberName,
          headline: params.headline.replace(/\{\{\s*nome\s*\}\}/gi, firstName),
          eyebrow: params.eyebrow,
          bodyText: params.bodyText,
          coverImageUrl: params.coverImageUrl,
          ctaLabel: params.ctaLabel,
          ctaUrl: safeCtaUrl,
          unsubscribeUrl: unsubUrl
        });
        try {
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendKey}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              from,
              to: [r.email],
              subject: personalizedSubject,
              html,
              headers: {
                'List-Unsubscribe': `<${unsubUrl}>`
              }
            })
          });
          if (res.ok) {
            sentCount += 1;
          } else {
            failedCount += 1;
            lastError = `Resend HTTP ${res.status}`;
          }
        } catch (err) {
          failedCount += 1;
          lastError = err instanceof Error ? err.message.slice(0, 140) : 'Erro Resend';
        }
      }
    } else {
      sentCount = recipients.length;
    }
  }

  let campaign: MarketingCampaignRecord | undefined;
  if (!isTest) {
    if (!state.marketingCampaigns) state.marketingCampaigns = [];
    campaign = {
      id: `CMP-${Date.now()}`,
      type: params.type,
      subject: params.subject,
      bodyText: params.bodyText.slice(0, 600),
      ctaLabel: params.ctaLabel,
      ctaUrl: safeCtaUrl,
      audience: params.audience,
      blogPostId: params.blogPostId,
      blogSlug: params.blogSlug,
      sentCount,
      failedCount,
      skippedUnsubscribedCount,
      createdAt: new Date().toISOString()
    };
    state.marketingCampaigns.unshift(campaign);
    state.marketingCampaigns = state.marketingCampaigns.slice(0, 80);
  }

  return {
    sentCount,
    failedCount,
    skippedUnsubscribedCount,
    mode,
    campaign,
    errorDetail: lastError
  };
}

function renderNewsletterPreferencePageHtml(params: {
  title: string;
  message: string;
  actionLabel?: string;
  actionUrl?: string;
  baseUrl: string;
}): string {
  const actionHtml =
    params.actionLabel && params.actionUrl
      ? `<p style="margin: 22px 0 0 0;"><a href="${escapeHtml(
          params.actionUrl
        )}" style="display:inline-block;padding:11px 20px;border-radius:10px;background:#03422A;color:#ffffff;text-decoration:none;font-weight:600;font-size:13px;">${escapeHtml(
          params.actionLabel
        )}</a></p>`
      : '';
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(params.title)} · EmagreSLIM</title>
</head>
<body style="margin:0;padding:32px 16px;background:#F9F8F4;font-family:system-ui,-apple-system,sans-serif;color:#1c1917;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:16px;padding:32px;text-align:center;">
    <p style="font-size:16px;font-weight:800;color:#03422A;margin:0 0 12px 0;">EMAGRE<span style="color:#73AF04;">SLIM</span></p>
    <h1 style="font-size:21px;margin:0 0 12px 0;color:#1c1917;">${escapeHtml(params.title)}</h1>
    <p style="font-size:14px;line-height:1.6;color:#57534e;margin:0;">${escapeHtml(params.message)}</p>
    ${actionHtml}
    <p style="margin:24px 0 0 0;font-size:12px;">
      <a href="${escapeHtml(params.baseUrl)}/" style="color:#03422A;text-decoration:underline;">Voltar para a plataforma EmagreSLIM</a>
    </p>
  </div>
</body>
</html>`;
}

async function enqueueIdempotentEmail(
  state: StoreState,
  params: {
    idempotencyKey: string;
    recipientEmail: string;
    memberName: string;
    templateKey: EmailTemplateKey;
    assessmentNumber?: number;
    orderId?: string;
    extraHtml?: string;
  }
): Promise<EmailOutboxItem | null> {
  const existing = state.emailOutbox.find(e => e.idempotencyKey === params.idempotencyKey);
  if (existing) {
    return null;
  }
  const tpl = resolveEmailTemplate(params.templateKey);
  const safeSubject = tpl.subject.replace(
    '{{assessmentNumber}}',
    String(params.assessmentNumber ?? 1)
  );
  const sendResult = await sendRealEmail({
    to: params.recipientEmail,
    subject: safeSubject,
    memberName: params.memberName,
    templateKey: params.templateKey,
    assessmentNumber: params.assessmentNumber,
    orderId: params.orderId,
    extraHtml: params.extraHtml
  });

  const providerLabel = sendResult.provider === 'smtp' ? 'SMTP Hostinger' : 'Resend';

  const item: EmailOutboxItem = {
    id: `EML-${Math.floor(1000 + Math.random() * 9000)}`,
    idempotencyKey: params.idempotencyKey,
    recipientEmail: params.recipientEmail,
    memberName: params.memberName,
    templateKey: params.templateKey,
    safeSubject,
    deliveryStatus:
      sendResult.status === 'delivered'
        ? 'delivered'
        : sendResult.status === 'failed'
          ? 'failed'
          : 'prepared',
    createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    auditNote:
      sendResult.status === 'delivered'
        ? `Enviado via ${providerLabel} · Sem dados clínicos no assunto`
        : sendResult.status === 'failed'
          ? `Falha ${providerLabel} (${sendResult.errorDetail || 'verificar credenciais'})`
          : 'Modo simulação (SMTP_USER/SMTP_PASS ou RESEND_API_KEY não configurados)'
  };
  state.emailOutbox.unshift(item);
  return item;
}

function recordSanitizedGtmEvent(
  state: StoreState,
  eventName: string,
  safeMeta: Record<string, unknown>
): GtmAuditEvent {
  const sanitized = {
    ...safeMeta,
    clinical_status: 'STRIPPED_BY_LGPD_POLICY',
    gtm_container: 'GTM-5THGKLB4'
  };
  const ev: GtmAuditEvent = {
    id: `GTM-${String(state.gtmEvents.length + 1).padStart(3, '0')}`,
    time: new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }),
    eventName,
    payload: JSON.stringify(sanitized),
    audit: 'OK — Conformidade LGPD/GTM-5THGKLB4 validada'
  };
  state.gtmEvents.unshift(ev);
  return ev;
}

function isMetaCapiConfigured(): boolean {
  return Boolean(
    process.env.META_PIXEL_ID?.trim() && process.env.META_CAPI_ACCESS_TOKEN?.trim()
  );
}

function isMetaCapiEnvironmentAllowed(): boolean {
  if (process.env.META_CAPI_TEST_EVENT_CODE?.trim()) return true;
  if (process.env.VERCEL_ENV) {
    return process.env.VERCEL_ENV === 'production';
  }
  return process.env.NODE_ENV === 'production';
}

function sanitizeEventSourceUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname}`;
  } catch {
    return undefined;
  }
}

function sha256Meta(value: string): string {
  return crypto.createHash('sha256').update(value.trim().toLowerCase()).digest('hex');
}

function normalizeBrazilPhoneForMeta(raw?: string): string | undefined {
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return undefined;
  const normalized = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  return sha256Meta(normalized);
}

function extractClientIp(req: express.Request): string | undefined {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  if (Array.isArray(fwd) && fwd[0]) {
    return fwd[0].split(',')[0].trim();
  }
  return req.ip || undefined;
}

function extractMetaTrackingFromBody(req: express.Request): {
  fbp?: string;
  fbc?: string;
  eventSourceUrl?: string;
  metaEventId?: string;
  clientIp?: string;
  clientUserAgent?: string;
} {
  const mt =
    typeof req.body?.metaTracking === 'object' && req.body.metaTracking !== null
      ? (req.body.metaTracking as Record<string, unknown>)
      : {};
  const fbp = typeof mt.fbp === 'string' && mt.fbp.trim() ? mt.fbp.trim().slice(0, 120) : undefined;
  const fbc = typeof mt.fbc === 'string' && mt.fbc.trim() ? mt.fbc.trim().slice(0, 200) : undefined;
  const eventSourceUrl =
    typeof mt.eventSourceUrl === 'string' && mt.eventSourceUrl.startsWith('http')
      ? sanitizeEventSourceUrl(mt.eventSourceUrl.slice(0, 500))
      : undefined;
  const metaEventId =
    typeof req.body?.metaEventId === 'string' && req.body.metaEventId.trim()
      ? req.body.metaEventId.trim().slice(0, 120)
      : undefined;
  const clientIp = extractClientIp(req);
  const ua = req.headers['user-agent'];
  const clientUserAgent = typeof ua === 'string' ? ua.slice(0, 300) : undefined;
  return { fbp, fbc, eventSourceUrl, metaEventId, clientIp, clientUserAgent };
}

async function sendMetaCapiEvent(
  state: StoreState,
  params: {
    eventName: 'Lead' | 'InitiateCheckout' | 'Purchase';
    eventId: string;
    email?: string;
    phone?: string;
    memberName?: string;
    fbp?: string;
    fbc?: string;
    clientIp?: string;
    clientUserAgent?: string;
    eventSourceUrl?: string;
    value?: number;
    contentName?: string;
    contentIds?: string[];
    orderId?: string;
  }
): Promise<void> {
  const pixelId = process.env.META_PIXEL_ID?.trim();
  const accessToken = process.env.META_CAPI_ACCESS_TOKEN?.trim();
  if (!pixelId || !accessToken) return;

  if (!isMetaCapiEnvironmentAllowed()) {
    state.gtmEvents.unshift({
      id: `CAPI-${String(state.gtmEvents.length + 1).padStart(3, '0')}`,
      time: new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }),
      eventName: `meta_capi_${params.eventName.toLowerCase()}`,
      payload: JSON.stringify({ event_name: params.eventName, event_id: params.eventId }),
      audit: 'Bloqueado — Ambiente não-produção (defina META_CAPI_TEST_EVENT_CODE para testar)'
    });
    return;
  }

  if (!state.sentConversionEvents) state.sentConversionEvents = {};
  if (state.sentConversionEvents[params.eventId]) {
    return;
  }

  const claimed = await claimConversionEventId({
    eventId: params.eventId,
    eventName: params.eventName,
    orderId: params.orderId
  });
  if (!claimed) {
    return;
  }

  const userData: Record<string, unknown> = {
    country: [sha256Meta('br')]
  };
  if (params.email && params.email.includes('@')) {
    const hashedEmail = sha256Meta(params.email);
    userData.em = [hashedEmail];
    userData.external_id = [hashedEmail];
  } else if (params.orderId) {
    userData.external_id = [sha256Meta(params.orderId)];
  }
  const hashedPhone = normalizeBrazilPhoneForMeta(params.phone);
  if (hashedPhone) {
    userData.ph = [hashedPhone];
  }
  const nameParts = params.memberName?.trim().split(/\s+/).filter(Boolean) || [];
  if (nameParts[0] && nameParts[0].length >= 2) {
    userData.fn = [sha256Meta(nameParts[0])];
  }
  if (nameParts.length >= 2) {
    const lastName = nameParts[nameParts.length - 1];
    if (lastName.length >= 2) {
      userData.ln = [sha256Meta(lastName)];
    }
  }
  if (params.clientIp) {
    userData.client_ip_address = params.clientIp;
  }
  if (params.clientUserAgent) {
    userData.client_user_agent = params.clientUserAgent;
  }
  if (params.fbp) {
    userData.fbp = params.fbp;
  }
  if (params.fbc) {
    userData.fbc = params.fbc;
  }

  // Envia apenas metadados comerciais limpos (nunca dados clínicos ou de saúde)
  const customData: Record<string, unknown> = {};
  if (typeof params.value === 'number' && Number.isFinite(params.value)) {
    customData.currency = 'BRL';
    customData.value = Number(params.value.toFixed(2));
  }
  if (params.contentName) {
    customData.content_name = params.contentName;
  }
  if (params.contentIds && params.contentIds.length > 0) {
    customData.content_ids = params.contentIds;
    customData.content_type = 'product';
  }
  if (params.orderId) {
    customData.order_id = params.orderId;
  }

  const cleanSourceUrl = sanitizeEventSourceUrl(params.eventSourceUrl);
  const testEventCode = process.env.META_CAPI_TEST_EVENT_CODE?.trim();
  const bodyPayload: Record<string, unknown> = {
    data: [
      {
        event_name: params.eventName,
        event_time: Math.floor(Date.now() / 1000),
        event_id: params.eventId,
        action_source: 'website',
        ...(cleanSourceUrl ? { event_source_url: cleanSourceUrl } : {}),
        user_data: userData,
        ...(Object.keys(customData).length > 0 ? { custom_data: customData } : {})
      }
    ],
    access_token: accessToken,
    ...(testEventCode ? { test_event_code: testEventCode } : {})
  };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pixelId)}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal
    });
    clearTimeout(timeout);

    const resJson = (await res.json().catch(() => ({}))) as {
      events_received?: number;
      error?: { message?: string; code?: number; error_subcode?: number };
    };

    if (!res.ok) {
      const errDetail = `HTTP ${res.status} (code=${resJson.error?.code ?? 'n/a'}, subcode=${resJson.error?.error_subcode ?? 'n/a'}): ${resJson.error?.message || 'verificar token/pixel/categoria'}`;
      console.error(`[Meta CAPI Error] event=${params.eventName} eventId=${params.eventId} -> ${errDetail}`);
      await updateConversionEventStatus({
        eventId: params.eventId,
        status: 'failed',
        httpStatus: res.status,
        errorMessage: errDetail
      });
      state.sentConversionEvents[params.eventId] = {
        eventName: params.eventName,
        status: 'failed',
        updatedAt: new Date().toISOString()
      };
    } else {
      await updateConversionEventStatus({
        eventId: params.eventId,
        status: 'sent',
        httpStatus: res.status
      });
      state.sentConversionEvents[params.eventId] = {
        eventName: params.eventName,
        status: 'sent',
        updatedAt: new Date().toISOString()
      };
    }

    const ev: GtmAuditEvent = {
      id: `CAPI-${String(state.gtmEvents.length + 1).padStart(3, '0')}`,
      time: new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }),
      eventName: `meta_capi_${params.eventName.toLowerCase()}`,
      payload: JSON.stringify({
        event_name: params.eventName,
        event_id: params.eventId,
        ...(typeof params.value === 'number' ? { value: params.value, currency: 'BRL' } : {}),
        ...(testEventCode ? { test_mode: true } : {}),
        pii_hashed_sha256: true,
        clinical_status: 'STRIPPED_BY_LGPD_POLICY'
      }),
      audit: res.ok
        ? `OK — Meta CAPI enviado (events_received: ${resJson.events_received ?? 1})`
        : `Falha Meta CAPI (HTTP ${res.status}: ${(resJson.error?.message || 'verificar token/pixel').slice(0, 120)})`
    };
    state.gtmEvents.unshift(ev);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'erro de rede';
    console.error(`[Meta CAPI Network Error] event=${params.eventName} eventId=${params.eventId} -> ${msg}`);
    await updateConversionEventStatus({
      eventId: params.eventId,
      status: 'failed',
      errorMessage: msg
    });
    const ev: GtmAuditEvent = {
      id: `CAPI-${String(state.gtmEvents.length + 1).padStart(3, '0')}`,
      time: new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }),
      eventName: `meta_capi_${params.eventName.toLowerCase()}`,
      payload: JSON.stringify({ event_name: params.eventName, event_id: params.eventId }),
      audit: `Falha Meta CAPI (${msg.slice(0, 120)})`
    };
    state.gtmEvents.unshift(ev);
  }
}

interface MercadoPagoPaymentObj {
  id?: number | string;
  status?: string;
  external_reference?: string;
  transaction_amount?: number;
  currency_id?: string;
}

function isApprovedMercadoPagoPaymentValid(
  payment: MercadoPagoPaymentObj,
  expectedOrderId?: string,
  expectedAmountBrl?: number
): boolean {
  if (payment.status !== 'approved') return false;
  if (expectedOrderId && payment.external_reference !== expectedOrderId) {
    return false;
  }
  if (payment.currency_id && payment.currency_id !== 'BRL') {
    return false;
  }
  if (
    typeof expectedAmountBrl === 'number' &&
    Number.isFinite(expectedAmountBrl) &&
    (typeof payment.transaction_amount !== 'number' ||
      payment.transaction_amount < expectedAmountBrl - 0.01)
  ) {
    return false;
  }
  return true;
}

let mpWebhookSecretWarned = false;

function verifyMercadoPagoWebhookSignature(
  req: express.Request,
  dataId: string
): { valid: boolean; reason?: string } {
  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim();
  if (!secret) {
    if (!mpWebhookSecretWarned) {
      mpWebhookSecretWarned = true;
      console.warn(
        '[Mercado Pago Webhook] MERCADOPAGO_WEBHOOK_SECRET não configurado; validação HMAC x-signature está em modo permissivo.'
      );
    }
    return { valid: true };
  }

  const xSignature = typeof req.headers['x-signature'] === 'string' ? req.headers['x-signature'] : '';
  const xRequestId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'] : '';
  if (!xSignature || !xRequestId) {
    return { valid: false, reason: 'Cabeçalhos x-signature ou x-request-id ausentes.' };
  }

  let ts = '';
  let v1 = '';
  for (const part of xSignature.split(',')) {
    const [rawKey, rawVal] = part.split('=');
    const key = rawKey?.trim();
    const val = rawVal?.trim();
    if (key === 'ts' && val) ts = val;
    if (key === 'v1' && val) v1 = val;
  }
  if (!ts || !v1) {
    return { valid: false, reason: 'Formato de x-signature inválido.' };
  }

  const tsNum = Number(ts);
  if (Number.isFinite(tsNum)) {
    const tsSeconds = tsNum > 1e12 ? Math.floor(tsNum / 1000) : tsNum;
    if (Math.abs(Math.floor(Date.now() / 1000) - tsSeconds) > 900) {
      return { valid: false, reason: 'Timestamp x-signature expirado.' };
    }
  }

  const manifest = `id:${dataId.toLowerCase()};request-id:${xRequestId};ts:${ts};`;
  const expectedHex = crypto.createHmac('sha256', secret).update(manifest).digest('hex');

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(v1, 'hex');
    if (expectedBuf.length !== providedBuf.length) {
      return { valid: false, reason: 'Assinatura HMAC inválida.' };
    }
    const ok = crypto.timingSafeEqual(expectedBuf, providedBuf);
    return ok ? { valid: true } : { valid: false, reason: 'Assinatura HMAC não confere.' };
  } catch {
    return { valid: false, reason: 'Assinatura HMAC malformada.' };
  }
}

async function fetchMercadoPagoPaymentStatus(params: {
  accessToken: string;
  paymentId?: string;
  orderId?: string;
  expectedAmountBrl?: number;
}): Promise<{ approved: boolean; mpPaymentId?: string; status?: string }> {
  try {
    if (params.paymentId) {
      const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(params.paymentId)}`, {
        headers: { Authorization: `Bearer ${params.accessToken}` }
      });
      if (res.ok) {
        const payment = (await res.json()) as MercadoPagoPaymentObj;
        // Exige correspondência estrita de external_reference (nunca aceita external_reference ausente)
        const refMatches = !params.orderId || payment.external_reference === params.orderId;
        if (refMatches) {
          const validApproved = isApprovedMercadoPagoPaymentValid(
            payment,
            params.orderId,
            params.expectedAmountBrl
          );
          return {
            approved: validApproved,
            mpPaymentId: payment.id ? String(payment.id) : params.paymentId,
            status: payment.status
          };
        }
      }
    }

    if (params.orderId) {
      const searchUrl = `https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(
        params.orderId
      )}&sort=date_created&criteria=desc`;
      const res = await fetch(searchUrl, {
        headers: { Authorization: `Bearer ${params.accessToken}` }
      });
      if (res.ok) {
        const data = (await res.json()) as {
          results?: MercadoPagoPaymentObj[];
        };
        const approvedPayment = data.results?.find(p =>
          isApprovedMercadoPagoPaymentValid(p, params.orderId, params.expectedAmountBrl)
        );
        if (approvedPayment) {
          return {
            approved: true,
            mpPaymentId: approvedPayment.id ? String(approvedPayment.id) : undefined,
            status: 'approved'
          };
        }
        const latest = data.results?.[0];
        if (latest) {
          return {
            approved: false,
            mpPaymentId: latest.id ? String(latest.id) : undefined,
            status: latest.status
          };
        }
      }
    }
  } catch (err) {
    console.error('Mercado Pago verify error:', err);
  }
  return { approved: false };
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '3mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'emagreslim-prod',
      mercadoPagoConfigured: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()),
      mpWebhookSecretConfigured: Boolean(process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim()),
      databaseConfigured: Boolean(getDatabaseUrl()),
      smtpConfigured: isSmtpConfigured(),
      resendConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
      emailConfigured: isEmailProviderConfigured(),
      metaCapiConfigured: isMetaCapiConfigured(),
      metaCapiProductionEnabled: isMetaCapiConfigured() && isMetaCapiEnvironmentAllowed()
    });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      mercadoPagoEnabled: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()),
      databaseConnected: Boolean(getDatabaseUrl()),
      emailEnabled: isEmailProviderConfigured(),
      gtmId: 'GTM-5THGKLB4'
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password || password !== getAdminPassword()) {
      res.status(401).json({ error: 'Senha administrativa inválida.' });
      return;
    }
    const token = signAdminToken();
    res.json({ ok: true, token });
  });

const STAGE_PRIORITY: Record<LeadStage, number> = {
  quiz_em_andamento: 0,
  lead_gratuito: 1,
  checkout_iniciado: 2,
  cliente_pago: 3,
  cliente_com_chafit: 4
};

function normalizeBrPhoneTail(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  const withoutCountry = digits.length >= 12 && digits.startsWith('55') ? digits.slice(2) : digits;
  return withoutCountry.slice(-11);
}

function hydrateDraftFormDataFromStore(state: StoreState, draft: OrderDraft): AssessmentInput {
  const emailNorm = draft.email.trim().toLowerCase();
  const phoneTail = normalizeBrPhoneTail(draft.formData?.whatsapp);

  const matchingLead = (state.leads || []).find(l => {
    if (emailNorm && l.email.trim().toLowerCase() === emailNorm) return true;
    if (phoneTail) {
      const lTail = normalizeBrPhoneTail(l.whatsapp);
      if (lTail && lTail.slice(-10) === phoneTail.slice(-10)) return true;
    }
    return false;
  });

  const matchingAsm = (state.assessments || []).find(a => {
    if (emailNorm && a.email.trim().toLowerCase() === emailNorm) return true;
    if (phoneTail) {
      const aTail = normalizeBrPhoneTail(a.input?.whatsapp);
      if (aTail && aTail.slice(-10) === phoneTail.slice(-10)) return true;
    }
    return false;
  });

  const base: AssessmentInput = {
    ...PRESET_SCENARIOS.preset_a_eligible.data,
    journeyType: 'new_profile',
    memberName: draft.memberName || matchingLead?.memberName || matchingAsm?.memberName || '',
    email: draft.email || matchingLead?.email || matchingAsm?.email || '',
    whatsapp: matchingLead?.whatsapp || matchingAsm?.input?.whatsapp || '',
    emailConfirmed: Boolean(draft.emailConfirmed || draft.email),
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
    firstWeekChange: '',
    ...(matchingAsm?.input
      ? {
          sex: matchingAsm.input.sex,
          age: matchingAsm.input.age,
          weightKg: matchingAsm.input.weightKg,
          heightCm: matchingAsm.input.heightCm,
          targetWeightKg: matchingAsm.input.targetWeightKg,
          freePrimaryBarrier: matchingAsm.input.freePrimaryBarrier,
          waterIntakeLiters: matchingAsm.input.waterIntakeLiters,
          exerciseMinutesPerWeek: matchingAsm.input.exerciseMinutesPerWeek,
          whatsapp: matchingAsm.input.whatsapp || ''
        }
      : {}),
    ...(matchingLead
      ? {
          sex: matchingLead.sex || undefined,
          age: matchingLead.age > 0 ? matchingLead.age : undefined,
          weightKg: matchingLead.weightKg > 0 ? matchingLead.weightKg : undefined,
          heightCm: matchingLead.heightCm > 0 ? matchingLead.heightCm : undefined,
          targetWeightKg: matchingLead.targetWeightKg > 0 ? matchingLead.targetWeightKg : undefined,
          freePrimaryBarrier: matchingLead.primaryBarrier || undefined,
          whatsapp: matchingLead.whatsapp || undefined
        }
      : {}),
    ...(draft.formData || {})
  };

  return {
    ...base,
    memberName: draft.formData?.memberName?.trim() || draft.memberName || base.memberName,
    email: draft.formData?.email?.trim() || draft.email || base.email,
    whatsapp:
      draft.formData?.whatsapp?.trim() ||
      matchingLead?.whatsapp?.trim() ||
      matchingAsm?.input?.whatsapp?.trim() ||
      '',
    emailConfirmed: Boolean(draft.emailConfirmed || base.email)
  };
}

function findPendingApprovedDraftForContact(
  state: StoreState,
  params: { email?: string; whatsapp?: string }
): OrderDraft | null {
  const emailNorm = (params.email || '').trim().toLowerCase();
  const phoneTail = normalizeBrPhoneTail(params.whatsapp);
  if (!emailNorm && !phoneTail) return null;

  const submittedOrderIds = new Set((state.assessments || []).map(a => a.orderId));
  const candidates = Object.values(state.drafts || {}).filter(d => {
    if (d.paymentStatus !== 'approved') return false;
    if (submittedOrderIds.has(d.orderId)) return false;
    const dEmail = (d.email || d.formData?.email || '').trim().toLowerCase();
    const dPhoneTail = normalizeBrPhoneTail(d.formData?.whatsapp);
    const emailMatch = Boolean(emailNorm && dEmail && dEmail === emailNorm);
    const phoneMatch = Boolean(
      phoneTail && dPhoneTail && dPhoneTail.slice(-10) === phoneTail.slice(-10)
    );
    return emailMatch || phoneMatch;
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  return candidates[0];
}

function upsertLeadRecord(
  list: LeadRecord[],
  incoming: {
    memberName: string;
    email: string;
    whatsapp?: string;
    sex?: 'feminino' | 'masculino';
    age?: number;
    weightKg?: number;
    heightCm?: number;
    targetWeightKg?: number;
    primaryBarrier?: string;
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
    timestamp?: string;
    preserveTimestamp?: boolean;
  }
): void {
  const emailNorm = incoming.email.trim().toLowerCase();
  const incomingPhoneTail = normalizeBrPhoneTail(incoming.whatsapp);
  if ((!emailNorm || !emailNorm.includes('@')) && !incomingPhoneTail) return;

  const incomingTs = incoming.timestamp && !Number.isNaN(Date.parse(incoming.timestamp))
    ? incoming.timestamp
    : undefined;
  const fallbackNowIso = incoming.preserveTimestamp ? incomingTs || '' : incomingTs || new Date().toISOString();
  let idx =
    emailNorm && emailNorm.includes('@')
      ? list.findIndex(item => item.email.trim().toLowerCase() === emailNorm)
      : -1;
  if (idx === -1 && incomingPhoneTail) {
    idx = list.findIndex(item => {
      const existingTail = normalizeBrPhoneTail(item.whatsapp);
      return Boolean(existingTail && existingTail.slice(-10) === incomingPhoneTail.slice(-10));
    });
  }

  if (idx >= 0) {
    const prev = list[idx];
    const nextStage =
      STAGE_PRIORITY[incoming.stage] >= STAGE_PRIORITY[prev.stage] ? incoming.stage : prev.stage;
    const nextFreeStep =
      typeof incoming.lastFreeStep === 'number'
        ? Math.max(incoming.lastFreeStep, prev.lastFreeStep || 0)
        : prev.lastFreeStep;
    const nextFreeLabel =
      typeof incoming.lastFreeStep === 'number' &&
      incoming.lastFreeStep >= (prev.lastFreeStep || 0) &&
      incoming.lastFreeStepLabel
        ? incoming.lastFreeStepLabel
        : prev.lastFreeStepLabel;

    let nextCreatedAt = prev.createdAt;
    let nextUpdatedAt = prev.updatedAt;
    if (incoming.preserveTimestamp) {
      if (incomingTs) {
        const incMs = Date.parse(incomingTs);
        const prevUpdMs = Date.parse(prev.updatedAt || '');
        const prevCrMs = Date.parse(prev.createdAt || '');
        if (!Number.isFinite(prevUpdMs) || incMs > prevUpdMs) {
          nextUpdatedAt = incomingTs;
        }
        if (!Number.isFinite(prevCrMs) || incMs < prevCrMs) {
          nextCreatedAt = incomingTs;
        }
      }
    } else {
      nextUpdatedAt = fallbackNowIso;
    }

    list[idx] = {
      ...prev,
      email: (incoming.email.trim().includes('@') ? incoming.email.trim() : '') || prev.email,
      memberName: incoming.memberName?.trim() || prev.memberName,
      whatsapp: incoming.whatsapp?.trim() || prev.whatsapp,
      sex: incoming.sex || prev.sex,
      age: incoming.age && incoming.age > 0 ? incoming.age : prev.age,
      weightKg: incoming.weightKg && incoming.weightKg > 0 ? incoming.weightKg : prev.weightKg,
      heightCm: incoming.heightCm && incoming.heightCm > 0 ? incoming.heightCm : prev.heightCm,
      targetWeightKg:
        incoming.targetWeightKg && incoming.targetWeightKg > 0
          ? incoming.targetWeightKg
          : prev.targetWeightKg,
      primaryBarrier: incoming.primaryBarrier || prev.primaryBarrier,
      stage: nextStage,
      orderId: incoming.orderId || prev.orderId,
      totalAmountBrl: incoming.totalAmountBrl ?? prev.totalAmountBrl,
      lastFreeStep: nextFreeStep,
      lastFreeStepLabel: nextFreeLabel,
      lastPaidStep: incoming.lastPaidStep ?? prev.lastPaidStep,
      lastPaidStepLabel: incoming.lastPaidStepLabel ?? prev.lastPaidStepLabel,
      paidTotalSteps: incoming.paidTotalSteps ?? prev.paidTotalSteps,
      paidQuestionnaireStatus: incoming.paidQuestionnaireStatus ?? prev.paidQuestionnaireStatus,
      resumePaidUrl: incoming.resumePaidUrl ?? prev.resumePaidUrl,
      paidAt: incoming.paidAt ?? prev.paidAt,
      paidReminderSentAt: incoming.paidReminderSentAt ?? prev.paidReminderSentAt,
      paidReminderChannel: incoming.paidReminderChannel ?? prev.paidReminderChannel,
      dietWhatsappSentAt: incoming.dietWhatsappSentAt ?? prev.dietWhatsappSentAt,
      assessmentId: incoming.assessmentId ?? prev.assessmentId,
      assessmentStatus: incoming.assessmentStatus ?? prev.assessmentStatus,
      isManualGrant: incoming.isManualGrant ?? prev.isManualGrant,
      isCourtesy: incoming.isCourtesy ?? prev.isCourtesy,
      createdAt: nextCreatedAt,
      updatedAt: nextUpdatedAt
    };
    return;
  }

  list.unshift({
    id: `LEAD-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    memberName: incoming.memberName?.trim() || 'Visitante',
    email: incoming.email.trim(),
    whatsapp: incoming.whatsapp?.trim() || '',
    sex: incoming.sex || 'feminino',
    age: incoming.age ?? 0,
    weightKg: incoming.weightKg ?? 0,
    heightCm: incoming.heightCm ?? 0,
    targetWeightKg: incoming.targetWeightKg ?? 0,
    primaryBarrier: incoming.primaryBarrier || '',
    stage: incoming.stage,
    orderId: incoming.orderId,
    totalAmountBrl: incoming.totalAmountBrl,
    lastFreeStep: incoming.lastFreeStep,
    lastFreeStepLabel: incoming.lastFreeStepLabel,
    lastPaidStep: incoming.lastPaidStep,
    lastPaidStepLabel: incoming.lastPaidStepLabel,
    paidTotalSteps: incoming.paidTotalSteps,
    paidQuestionnaireStatus: incoming.paidQuestionnaireStatus,
    resumePaidUrl: incoming.resumePaidUrl,
    paidAt: incoming.paidAt,
    paidReminderSentAt: incoming.paidReminderSentAt,
    paidReminderChannel: incoming.paidReminderChannel,
    dietWhatsappSentAt: incoming.dietWhatsappSentAt,
    assessmentId: incoming.assessmentId,
    assessmentStatus: incoming.assessmentStatus,
    isManualGrant: incoming.isManualGrant,
    isCourtesy: incoming.isCourtesy,
    createdAt: fallbackNowIso,
    updatedAt: fallbackNowIso
  });
}

const PAID_REMINDER_MIN_DELAY_MINUTES = 30;
const PAID_REMINDER_MAX_AUTO_AGE_MINUTES = 72 * 60;

function hasAssessmentSubmittedForDraft(state: StoreState, draft: OrderDraft): boolean {
  const emailNorm = (draft.email || '').trim().toLowerCase();
  const paidMs = Date.parse(draft.paidAt || draft.updatedAt || '');
  return (state.assessments || []).some(asm => {
    if (asm.orderId === draft.orderId) return true;
    if (emailNorm && asm.email.trim().toLowerCase() === emailNorm && Number.isFinite(paidMs)) {
      const subMs = Date.parse(asm.submittedAt || '');
      if (Number.isFinite(subMs) && subMs >= paidMs - 60_000) return true;
    }
    return false;
  });
}

function getMinutesSincePaid(paidAtIso?: string): number | null {
  if (!paidAtIso) return null;
  const ms = Date.parse(paidAtIso);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((Date.now() - ms) / 60_000));
}

function buildPaidReminderCopy(
  firstName: string,
  isCourtesy = false
): {
  subject: string;
  headline: string;
  bodyText: string;
  ctaLabel: string;
} {
  if (isCourtesy) {
    return {
      subject: `${firstName}, seu acesso especial ao Plano EmagreSLIM está liberado`,
      headline: 'Seu acesso especial foi liberado! Falta só responder o questionário',
      bodyText:
        'Olá {{nome}}, liberamos o seu acesso especial ao Plano Alimentar EmagreSLIM! Clique no link abaixo, preencha as perguntas e receba seu Plano alimentar individualizado.\n\nEmagreSLIM, você Slim.',
      ctaLabel: 'Preencher Perguntas e Receber meu Plano'
    };
  }
  return {
    subject: `${firstName}, seu pagamento foi confirmado — preencha suas respostas EmagreSLIM`,
    headline: 'Pagamento confirmado! Falta só responder o questionário',
    bodyText:
      'Olá {{nome}}, seu pagamento foi confirmado mas ainda não recebemos suas respostas para enviar seu plano individualizado. Clique no link abaixo, preencha as perguntas e receba seu Plano alimentar.\n\nEmagreSLIM, você Slim.',
    ctaLabel: 'Preencher Perguntas e Receber meu Plano'
  };
}

async function processDuePaidReminders(state: StoreState, baseUrl: string): Promise<number> {
  if (!baseUrl) return 0;
  const unsubSet = new Set(
    (state.unsubscribedEmails || []).map(e => String(e || '').trim().toLowerCase()).filter(Boolean)
  );
  let sentCount = 0;

  for (const draft of Object.values(state.drafts || {})) {
    // Trava 0: Nunca dispara e-mail automático de cobrança de respostas para liberações manuais / cortesias
    if (draft.isManualGrant || draft.orderId.startsWith('ORD-MAN-')) continue;
    // Trava 1: Somente pedidos com pagamento efetivamente aprovado
    if (draft.paymentStatus !== 'approved') continue;
    // Trava 2: Nunca envia se já existe avaliação entregue para este pedido ou após este pagamento
    if (hasAssessmentSubmittedForDraft(state, draft)) continue;
    // Trava 3: Nunca envia mais de uma vez automaticamente
    if (draft.paidReminderSentAt) continue;

    const emailNorm = (draft.email || '').trim().toLowerCase();
    if (!emailNorm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) continue;
    if (unsubSet.has(emailNorm)) continue;

    // Trava 4: Somente após 30 minutos do pagamento (e dentro de 72h para não disparar pedidos antigos)
    const elapsedMin = getMinutesSincePaid(draft.paidAt || draft.updatedAt);
    if (
      elapsedMin === null ||
      elapsedMin < PAID_REMINDER_MIN_DELAY_MINUTES ||
      elapsedMin > PAID_REMINDER_MAX_AUTO_AGE_MINUTES
    ) {
      continue;
    }

    // Trava 5: Lock atômico no banco para impedir duplicidade em requisições paralelas
    const claimed = await claimConversionEventId({
      eventId: `paid_reminder_30m:${draft.orderId}`,
      eventName: 'paid_reminder_30m',
      orderId: draft.orderId
    });
    if (!claimed) continue;

    const firstName = (draft.memberName || 'Olá').trim().split(/\s+/)[0] || 'Olá';
    const copy = buildPaidReminderCopy(firstName);
    const resumeUrl = buildPaidQuestionnaireUrl(baseUrl, draft.orderId);

    try {
      const blast = await sendBrandedNewsletterBatch(state, baseUrl, {
        type: 'campaign',
        subject: copy.subject,
        headline: copy.headline,
        eyebrow: `Pedido ${draft.orderId} confirmado`,
        bodyText: copy.bodyText,
        ctaLabel: copy.ctaLabel,
        ctaUrl: resumeUrl,
        audience: 'all',
        testEmail: emailNorm
      });
      draft.paidReminderSentAt = new Date().toISOString();
      draft.paidReminderChannel = 'auto_email';
      await updateConversionEventStatus({
        eventId: `paid_reminder_30m:${draft.orderId}`,
        status: blast.failedCount > 0 ? 'failed' : 'sent'
      });
      sentCount += 1;
    } catch (err) {
      console.error('Auto 30m paid reminder error:', draft.orderId, err);
    }
  }

  return sentCount;
}

function buildSyncedLeads(state: StoreState, baseUrl?: string): LeadRecord[] {
  const merged: LeadRecord[] = (state.leads || []).map(l => ({ ...l }));

  for (const draft of Object.values(state.drafts || {})) {
    const stage: LeadStage =
      draft.paymentStatus === 'approved'
        ? draft.includeChaFit21D
          ? 'cliente_com_chafit'
          : 'cliente_pago'
        : 'checkout_iniciado';
    const isPendingPaidQuestionnaire =
      draft.paymentStatus === 'approved' && !hasAssessmentSubmittedForDraft(state, draft);
    const totalPaidSteps =
      draft.paidTotalSteps || (draft.formData?.journeyType === 'reassessment' ? 11 : 18);

    const isManual = Boolean(draft.isManualGrant || draft.orderId.startsWith('ORD-MAN-'));
    const isCourtesy = Boolean(isManual && (draft.totalAmountBrl ?? 0) === 0);

    upsertLeadRecord(merged, {
      memberName: draft.memberName,
      email: draft.email,
      whatsapp: draft.formData?.whatsapp,
      sex: draft.formData?.sex,
      age: draft.formData?.age,
      weightKg: draft.formData?.weightKg,
      heightCm: draft.formData?.heightCm,
      targetWeightKg: draft.formData?.targetWeightKg,
      primaryBarrier: draft.formData?.freePrimaryBarrier,
      stage,
      orderId: draft.orderId,
      totalAmountBrl: draft.totalAmountBrl,
      lastPaidStep: isPendingPaidQuestionnaire ? draft.currentPaidStep || 1 : undefined,
      lastPaidStepLabel: isPendingPaidQuestionnaire
        ? draft.paidStepLabel || 'Aguardando início do questionário pago'
        : undefined,
      paidTotalSteps: isPendingPaidQuestionnaire ? totalPaidSteps : undefined,
      paidQuestionnaireStatus: isPendingPaidQuestionnaire ? 'pending_questionnaire' : undefined,
      resumePaidUrl:
        isPendingPaidQuestionnaire && baseUrl
          ? buildPaidQuestionnaireUrl(baseUrl, draft.orderId)
          : undefined,
      paidAt: draft.paymentStatus === 'approved' ? draft.paidAt || draft.updatedAt : undefined,
      paidReminderSentAt: draft.paidReminderSentAt,
      paidReminderChannel: draft.paidReminderChannel,
      isManualGrant: isManual,
      isCourtesy,
      timestamp: draft.updatedAt,
      preserveTimestamp: true
    });
  }

  for (const asm of state.assessments || []) {
    const stage: LeadStage = asm.includeChaFit21D ? 'cliente_com_chafit' : 'cliente_pago';
    const isManual = asm.orderId.startsWith('ORD-MAN-');
    const isCourtesy = Boolean(isManual && (asm.totalAmountBrl ?? 0) === 0);
    upsertLeadRecord(merged, {
      memberName: asm.memberName,
      email: asm.email,
      whatsapp: asm.input?.whatsapp,
      sex: asm.input?.sex,
      age: asm.input?.age,
      weightKg: asm.input?.weightKg,
      heightCm: asm.input?.heightCm,
      targetWeightKg: asm.input?.targetWeightKg,
      primaryBarrier: asm.input?.freePrimaryBarrier,
      stage,
      orderId: asm.orderId,
      totalAmountBrl: asm.totalAmountBrl ?? (asm.includeChaFit21D ? 95.8 : 67.9),
      paidQuestionnaireStatus: 'completed',
      assessmentId: asm.id,
      assessmentStatus: asm.status,
      dietWhatsappSentAt: asm.dietWhatsappSentAt,
      isManualGrant: isManual || undefined,
      isCourtesy: isCourtesy || undefined,
      timestamp: asm.submittedAt,
      preserveTimestamp: true
    });
  }

  for (const eml of state.emailOutbox || []) {
    if (eml.templateKey === 'free_mapping_summary') {
      upsertLeadRecord(merged, {
        memberName: eml.memberName,
        email: eml.recipientEmail,
        stage: 'lead_gratuito',
        timestamp:
          eml.createdAt && !Number.isNaN(Date.parse(eml.createdAt)) ? eml.createdAt : undefined,
        preserveTimestamp: true
      });
    }
  }

  // Garante que qualquer lead com pedido pago pendente mais recente exiba status pending_questionnaire + paidAt + link
  for (const item of merged) {
    const pendingDraft = findPendingApprovedDraftForContact(state, {
      email: item.email,
      whatsapp: item.whatsapp
    });
    if (pendingDraft && !hasAssessmentSubmittedForDraft(state, pendingDraft)) {
      const isManual = Boolean(
        pendingDraft.isManualGrant || pendingDraft.orderId.startsWith('ORD-MAN-')
      );
      item.orderId = pendingDraft.orderId;
      item.paidQuestionnaireStatus = 'pending_questionnaire';
      item.lastPaidStep = pendingDraft.currentPaidStep || 1;
      item.paidTotalSteps =
        pendingDraft.paidTotalSteps ||
        (pendingDraft.formData?.journeyType === 'reassessment' ? 11 : 18);
      item.lastPaidStepLabel =
        pendingDraft.paidStepLabel || 'Aguardando início do questionário pago';
      item.paidAt = pendingDraft.paidAt || pendingDraft.updatedAt;
      item.paidReminderSentAt = pendingDraft.paidReminderSentAt;
      item.paidReminderChannel = pendingDraft.paidReminderChannel;
      item.isManualGrant = isManual;
      item.isCourtesy = Boolean(isManual && (pendingDraft.totalAmountBrl ?? 0) === 0);
      if (baseUrl) {
        item.resumePaidUrl = buildPaidQuestionnaireUrl(baseUrl, pendingDraft.orderId);
      }
    }
  }

  return merged.sort((a, b) => {
    const msA = Date.parse(a.updatedAt || a.createdAt || '');
    const msB = Date.parse(b.updatedAt || b.createdAt || '');
    const safeA = Number.isFinite(msA) ? msA : 0;
    const safeB = Number.isFinite(msB) ? msB : 0;
    return safeB - safeA;
  });
}

  app.get('/api/admin/state', requireAdmin, async (req, res) => {
    const state = await loadStore();
    const baseUrl = resolvePublicBaseUrl(req);
    let dirty = false;
    if (refreshMaturedCommissions(state)) {
      dirty = true;
    }
    try {
      const remindersSent = await processDuePaidReminders(state, baseUrl);
      if (remindersSent > 0) dirty = true;
    } catch (err) {
      console.error('Background paid reminder check error:', err);
    }
    if (dirty) {
      await saveStore(state);
    }
    res.json({
      ...state,
      leads: buildSyncedLeads(state, baseUrl)
    });
  });

  app.post('/api/gtm-event', async (req, res) => {
    const eventName =
      typeof req.body?.eventName === 'string' ? req.body.eventName : 'ui_interaction';
    const meta = typeof req.body?.meta === 'object' && req.body.meta !== null ? req.body.meta : {};
    const state = await loadStore();
    const event = recordSanitizedGtmEvent(state, eventName, meta);
    await saveStore(state);
    res.json({ event });
  });

  app.post('/api/free-mapping', async (req, res) => {
    const parsed = FreeMappingSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || 'Dados inválidos no mapeamento.' });
      return;
    }
    const data = parsed.data;
    const sanity = evaluateDataSanityLock({
      memberName: data.memberName,
      whatsapp: data.whatsapp,
      age: data.age,
      heightCm: data.heightCm,
      weightKg: data.weightKg,
      targetWeightKg: data.targetWeightKg,
      waterIntakeLiters:
        typeof req.body?.waterIntakeLiters === 'number' ? req.body.waterIntakeLiters : undefined,
      exerciseMinutesPerWeek:
        typeof req.body?.exerciseMinutesPerWeek === 'number'
          ? req.body.exerciseMinutesPerWeek
          : undefined
    });
    if (sanity.blocked) {
      const state = await loadStore();
      recordSanitizedGtmEvent(state, 'unusual_data_blocked', {
        stage: 'free_mapping',
        reasons_count: sanity.reasons.length
      });
      await saveStore(state);
      res.status(422).json({
        error: sanity.message,
        reasons: sanity.reasons,
        unusualDataBlocked: true
      });
      return;
    }

    const state = await loadStore();
    if (!state.leads) state.leads = [];
    upsertLeadRecord(state.leads, {
      memberName: data.memberName,
      email: data.email,
      whatsapp: data.whatsapp || '',
      sex: data.sex,
      age: data.age,
      weightKg: data.weightKg,
      heightCm: data.heightCm,
      targetWeightKg: data.targetWeightKg ?? data.weightKg,
      primaryBarrier: data.freePrimaryBarrier,
      stage: 'lead_gratuito'
    });
    recordSanitizedGtmEvent(state, 'free_mapping_completed', {
      journey_type: data.journeyType,
      contact_channel: 'email_and_whatsapp',
      pii_omitted: true
    });
    const baseUrl = resolvePublicBaseUrl(req);
    const waterIntakeLiters =
      typeof req.body?.waterIntakeLiters === 'number' && Number.isFinite(req.body.waterIntakeLiters)
        ? req.body.waterIntakeLiters
        : 1.5;
    const exerciseMinutesPerWeek =
      typeof req.body?.exerciseMinutesPerWeek === 'number' &&
      Number.isFinite(req.body.exerciseMinutesPerWeek)
        ? req.body.exerciseMinutesPerWeek
        : 90;

    const isReturningConfirmation = req.body?.returningConfirmation === true;

    if (!isReturningConfirmation) {
      await enqueueIdempotentEmail(state, {
        idempotencyKey: `free_map:${data.email}:${Date.now()}`,
        recipientEmail: data.email,
        memberName: data.memberName,
        templateKey: 'free_mapping_summary',
        extraHtml: buildFreeMappingEmailHtml({
          weightKg: data.weightKg,
          targetWeightKg: data.targetWeightKg ?? data.weightKg,
          age: data.age,
          heightCm: data.heightCm,
          sex: data.sex,
          waterIntakeLiters,
          exerciseMinutesPerWeek,
          baseUrl
        })
      });

      const metaCtx = extractMetaTrackingFromBody(req);
      await sendMetaCapiEvent(state, {
        eventName: 'Lead',
        eventId: metaCtx.metaEventId || `lead_${Date.now()}`,
        email: data.email,
        phone: data.whatsapp,
        memberName: data.memberName,
        fbp: metaCtx.fbp,
        fbc: metaCtx.fbc,
        clientIp: metaCtx.clientIp,
        clientUserAgent: metaCtx.clientUserAgent,
        eventSourceUrl: metaCtx.eventSourceUrl || `${baseUrl}/`,
        contentName: 'Avaliacao Gratuita EmagreSLIM',
        contentIds: ['emagreslim-avaliacao-gratuita']
      });
    }

    await saveStore(state);
    res.json({ ok: true, returningConfirmation: isReturningConfirmation });
  });

  // =========================================================================
  // SINCRONIZAÇÃO DE PROGRESSO DO QUIZ GRÁTIS + DETECÇÃO AUTOMÁTICA DE PEDIDO PAGO
  // =========================================================================
  app.post('/api/free-mapping/progress', async (req, res) => {
    const body = req.body || {};
    const memberName =
      typeof body.memberName === 'string' ? body.memberName.trim().slice(0, 120) : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 160) : '';
    const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.trim().slice(0, 40) : '';
    const stepNumber = Math.min(14, Math.max(1, Math.round(Number(body.stepNumber) || 1)));
    const stepLabel =
      typeof body.stepLabel === 'string' ? body.stepLabel.trim().slice(0, 90) : `Etapa ${stepNumber}/14`;

    const hasValidEmail = Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    const phoneTail = normalizeBrPhoneTail(whatsapp);
    if (!hasValidEmail && !phoneTail) {
      res.status(400).json({ error: 'Informe um e-mail ou WhatsApp válido para salvar o progresso.' });
      return;
    }

    const state = await loadStore();
    if (!state.leads) state.leads = [];

    const forceNewFreeAssessment = Boolean(body.forceNewFreeAssessment);

    // 1. Prioridade máxima: verifica se essa pessoa JÁ PAGOU e tem questionário pago pendente!
    const pendingDraft = findPendingApprovedDraftForContact(state, {
      email: hasValidEmail ? email : undefined,
      whatsapp
    });

    if (pendingDraft) {
      const hydrated = hydrateDraftFormDataFromStore(state, pendingDraft);
      res.json({
        ok: true,
        pendingPaidOrder: {
          orderId: pendingDraft.orderId,
          email: pendingDraft.email,
          memberName: pendingDraft.memberName,
          resumeToken: signOrderResumeToken(pendingDraft.orderId),
          includeChaFit21D: Boolean(pendingDraft.includeChaFit21D),
          totalAmountBrl:
            typeof pendingDraft.totalAmountBrl === 'number'
              ? pendingDraft.totalAmountBrl
              : computeOrderTotalBrl(Boolean(pendingDraft.includeChaFit21D)),
          currentPaidStep: pendingDraft.currentPaidStep || 1,
          paidStepLabel: pendingDraft.paidStepLabel || '',
          formData: hydrated
        },
        existingFreeLead: null
      });
      return;
    }

    // 2. Na Etapa 3 (contato), se não pediu explicitamente uma nova avaliação, checa se já fez avaliação grátis antes
    if (stepNumber === 3 && !forceNewFreeAssessment) {
      const syncedLeads = buildSyncedLeads(state);
      const existingCompleted = syncedLeads.find(l => {
        const isCompletedPrior =
          l.stage !== 'quiz_em_andamento' && (l.weightKg > 0 || Boolean(l.primaryBarrier));
        if (!isCompletedPrior) return false;
        const emailMatches =
          hasValidEmail && l.email && l.email.trim().toLowerCase() === email;
        const leadPhoneTail = normalizeBrPhoneTail(l.whatsapp);
        const phoneMatches =
          Boolean(phoneTail && leadPhoneTail) &&
          (leadPhoneTail === phoneTail || leadPhoneTail.slice(-10) === phoneTail.slice(-10));
        return emailMatches || phoneMatches;
      });

      if (existingCompleted) {
        const latestAsm = (state.assessments || []).find(
          a => a.email.trim().toLowerCase() === existingCompleted.email.trim().toLowerCase()
        );
        res.json({
          ok: true,
          pendingPaidOrder: null,
          existingFreeLead: {
            leadId: existingCompleted.id,
            dateIso: existingCompleted.updatedAt || existingCompleted.createdAt,
            stage: existingCompleted.stage,
            profile: {
              memberName: existingCompleted.memberName || memberName || 'Participante',
              email: existingCompleted.email || (hasValidEmail ? email : ''),
              whatsapp: existingCompleted.whatsapp || whatsapp,
              sex: existingCompleted.sex === 'masculino' ? 'masculino' : 'feminino',
              age: existingCompleted.age > 0 ? existingCompleted.age : latestAsm?.input?.age || 34,
              heightCm:
                existingCompleted.heightCm > 0
                  ? existingCompleted.heightCm
                  : latestAsm?.input?.heightCm || 165,
              weightKg:
                existingCompleted.weightKg > 0
                  ? existingCompleted.weightKg
                  : latestAsm?.input?.weightKg || 75,
              targetWeightKg:
                existingCompleted.targetWeightKg > 0
                  ? existingCompleted.targetWeightKg
                  : latestAsm?.input?.targetWeightKg || 68,
              primaryBarrier:
                existingCompleted.primaryBarrier ||
                latestAsm?.input?.freePrimaryBarrier ||
                'fome_noturna_tarde',
              waterIntakeLiters: latestAsm?.input?.waterIntakeLiters ?? 1.5,
              exerciseMinutesPerWeek: latestAsm?.input?.exerciseMinutesPerWeek ?? 90
            }
          }
        });
        return;
      }
    }

    const partial =
      body.partialData && typeof body.partialData === 'object'
        ? (body.partialData as Record<string, unknown>)
        : {};

    upsertLeadRecord(state.leads, {
      memberName: memberName || 'Visitante',
      email: hasValidEmail ? email : '',
      whatsapp,
      sex:
        partial.sex === 'masculino'
          ? 'masculino'
          : partial.sex === 'feminino'
            ? 'feminino'
            : undefined,
      age: typeof partial.age === 'number' && partial.age >= 12 && partial.age <= 110 ? partial.age : undefined,
      weightKg:
        typeof partial.weightKg === 'number' && partial.weightKg >= 30 && partial.weightKg <= 300
          ? partial.weightKg
          : undefined,
      heightCm:
        typeof partial.heightCm === 'number' && partial.heightCm >= 120 && partial.heightCm <= 230
          ? partial.heightCm
          : undefined,
      targetWeightKg:
        typeof partial.targetWeightKg === 'number' &&
        partial.targetWeightKg >= 30 &&
        partial.targetWeightKg <= 300
          ? partial.targetWeightKg
          : undefined,
      primaryBarrier:
        typeof partial.freePrimaryBarrier === 'string'
          ? partial.freePrimaryBarrier.trim().slice(0, 120)
          : undefined,
      stage: 'quiz_em_andamento',
      lastFreeStep: stepNumber,
      lastFreeStepLabel: stepLabel
    });

    await saveStore(state);
    res.json({ ok: true, pendingPaidOrder: null, existingFreeLead: null });
  });

  // =========================================================================
  // BUSCA DE PERFIL JÁ CADASTRADO (E-MAIL OU CELULAR) PARA EVITAR DUPLICATAS
  // =========================================================================
  app.post('/api/free-mapping/lookup', async (req, res) => {
    const mode = req.body?.mode === 'phone' ? 'phone' : 'email';
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';

    if (mode === 'email') {
      if (!query || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(query)) {
        res.status(400).json({ error: 'Informe um e-mail válido para localizar seu cadastro.' });
        return;
      }
    } else {
      const phoneTail = normalizeBrPhoneTail(query);
      if (!phoneTail || phoneTail.length < 10) {
        res.status(400).json({ error: 'Informe seu celular/WhatsApp com DDD (mínimo 10 dígitos).' });
        return;
      }
    }

    const state = await loadStore();
    const syncedLeads = buildSyncedLeads(state);
    let matched: LeadRecord | undefined;

    if (mode === 'email') {
      const emailNorm = query.toLowerCase();
      matched = syncedLeads.find(l => l.email.trim().toLowerCase() === emailNorm);
    } else {
      const targetTail = normalizeBrPhoneTail(query);
      matched = syncedLeads.find(l => {
        const candidateTail = normalizeBrPhoneTail(l.whatsapp);
        return Boolean(candidateTail && (candidateTail === targetTail || candidateTail.slice(-10) === targetTail.slice(-10)));
      });
    }

    // Mesmo que não haja lead na lista, checa diretamente se há pedido pago pendente!
    const directPendingDraft = findPendingApprovedDraftForContact(state, {
      email: mode === 'email' ? query : matched?.email,
      whatsapp: mode === 'phone' ? query : matched?.whatsapp
    });

    if (!matched && !directPendingDraft) {
      res.json({ found: false });
      return;
    }

    const matchedEmailNorm = (matched?.email || directPendingDraft?.email || '').trim().toLowerCase();
    const latestAsm = (state.assessments || []).find(
      a => a.email.trim().toLowerCase() === matchedEmailNorm
    );
    const hasPaidPlan =
      Boolean(latestAsm) ||
      Boolean(directPendingDraft) ||
      matched?.stage === 'cliente_pago' ||
      matched?.stage === 'cliente_com_chafit';

    const pendingPaidOrder = directPendingDraft
      ? {
          orderId: directPendingDraft.orderId,
          resumeToken: signOrderResumeToken(directPendingDraft.orderId),
          includeChaFit21D: Boolean(directPendingDraft.includeChaFit21D),
          totalAmountBrl:
            typeof directPendingDraft.totalAmountBrl === 'number'
              ? directPendingDraft.totalAmountBrl
              : computeOrderTotalBrl(Boolean(directPendingDraft.includeChaFit21D)),
          currentPaidStep: directPendingDraft.currentPaidStep || 1,
          paidStepLabel: directPendingDraft.paidStepLabel || '',
          formData: hydrateDraftFormDataFromStore(state, directPendingDraft)
        }
      : null;

    res.json({
      found: true,
      pendingPaidOrder,
      profile: {
        memberName: matched?.memberName || directPendingDraft?.memberName || 'Membro EmagreSLIM',
        email: matched?.email || directPendingDraft?.email || '',
        whatsapp: matched?.whatsapp || directPendingDraft?.formData?.whatsapp || '',
        sex: (matched?.sex || directPendingDraft?.formData?.sex) === 'masculino' ? 'masculino' : 'feminino',
        age:
          (matched?.age && matched.age > 0 ? matched.age : 0) ||
          directPendingDraft?.formData?.age ||
          latestAsm?.input?.age ||
          34,
        heightCm:
          (matched?.heightCm && matched.heightCm > 0 ? matched.heightCm : 0) ||
          directPendingDraft?.formData?.heightCm ||
          latestAsm?.input?.heightCm ||
          165,
        weightKg:
          (matched?.weightKg && matched.weightKg > 0 ? matched.weightKg : 0) ||
          directPendingDraft?.formData?.weightKg ||
          latestAsm?.input?.weightKg ||
          75,
        targetWeightKg:
          (matched?.targetWeightKg && matched.targetWeightKg > 0 ? matched.targetWeightKg : 0) ||
          directPendingDraft?.formData?.targetWeightKg ||
          latestAsm?.input?.targetWeightKg ||
          68,
        primaryBarrier:
          matched?.primaryBarrier ||
          directPendingDraft?.formData?.freePrimaryBarrier ||
          latestAsm?.input?.freePrimaryBarrier ||
          'fome_noturna_tarde',
        waterIntakeLiters: latestAsm?.input?.waterIntakeLiters ?? 1.5,
        exerciseMinutesPerWeek: latestAsm?.input?.exerciseMinutesPerWeek ?? 90,
        hasPaidPlan,
        updatedAt: matched?.updatedAt || directPendingDraft?.updatedAt || new Date().toISOString()
      }
    });
  });

  app.post('/api/unusual-data-contact', async (req, res) => {
    const name = typeof req.body?.memberName === 'string' ? req.body.memberName.trim() : '';
    const whatsapp = typeof req.body?.whatsapp === 'string' ? req.body.whatsapp.trim() : '';
    const reasons = Array.isArray(req.body?.reasons) ? req.body.reasons : [];
    if (name.length < 2 || whatsapp.replace(/\D/g, '').length < 10) {
      res
        .status(400)
        .json({ error: 'Informe nome e WhatsApp com DDD para que nossa equipe confirme seus dados.' });
      return;
    }
    const state = await loadStore();
    recordSanitizedGtmEvent(state, 'unusual_data_contact_requested', {
      reasons_count: reasons.length,
      pii_omitted: true
    });
    await saveStore(state);
    res.json({
      ok: true,
      message:
        'Solicitação registrada. Nossa equipe entrará em contato para confirmar suas medidas antes de liberar qualquer recomendação.'
    });
  });

  app.post('/api/checkout', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const memberName =
      typeof req.body?.memberName === 'string' ? req.body.memberName.trim() : 'Membro';
    const includeChaFit21D = req.body?.includeChaFit21D === true;
    const rawCouponCode = typeof req.body?.couponCode === 'string' ? req.body.couponCode.trim() : '';
    const rawAffiliateCode =
      typeof req.body?.affiliateCode === 'string' ? req.body.affiliateCode.trim().toUpperCase().slice(0, 24) : '';
    const formData = req.body?.formData as AssessmentInput | undefined;

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Informe um endereço de e-mail válido antes do checkout.' });
      return;
    }

    const state = await loadStore();
    const baseTotalBrl = computeOrderTotalBrl(includeChaFit21D);
    let totalAmountBrl = baseTotalBrl;
    let appliedCouponCode: string | undefined;
    let discountAmountBrl = 0;

    if (rawCouponCode) {
      const validation = validateCouponCode(state, rawCouponCode, includeChaFit21D);
      if (!validation.valid) {
        res.status(400).json({ error: validation.reason || 'Cupom inválido ou expirado.' });
        return;
      }
      appliedCouponCode = validation.coupon!.code.toUpperCase();
      discountAmountBrl = validation.discountAmountBrl;
      totalAmountBrl = validation.finalTotalBrl;
    }

    const orderId = generateOrderId();
    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();

    const checkoutItems = buildDiscountedCheckoutItems(
      includeChaFit21D,
      discountAmountBrl,
      appliedCouponCode
    );

    const metaCtx = extractMetaTrackingFromBody(req);
    const checkoutContentIds = includeChaFit21D
      ? ['emagreslim-avaliacao-completa', 'emagreslim-chafit-21d']
      : ['emagreslim-avaliacao-completa'];

    if (mpToken) {
      const baseUrl = resolvePublicBaseUrl(req);
      try {
        const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${mpToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            items: checkoutItems,
            payer: {
              name: memberName,
              email
            },
            external_reference: orderId,
            back_urls: {
              success: `${baseUrl}/?mp_status=approved&order_id=${orderId}&resume_token=${encodeURIComponent(signOrderResumeToken(orderId))}`,
              pending: `${baseUrl}/?mp_status=pending&order_id=${orderId}&resume_token=${encodeURIComponent(signOrderResumeToken(orderId))}`,
              failure: `${baseUrl}/?mp_status=failure&order_id=${orderId}`
            },
            auto_return: 'approved',
            notification_url: `${baseUrl}/api/webhooks/mercadopago`,
            statement_descriptor: 'EMAGRESLIM'
          })
        });

        const mpData = (await mpRes.json()) as {
          id?: string;
          init_point?: string;
          sandbox_init_point?: string;
          message?: string;
        };

        if (!mpRes.ok || !mpData.init_point) {
          res.status(502).json({
            error: mpData.message || 'Erro ao iniciar checkout no Mercado Pago.'
          });
          return;
        }

        state.drafts[orderId] = {
          orderId,
          email,
          memberName,
          emailConfirmed: Boolean(formData?.emailConfirmed),
          paymentStatus: 'pending',
          includeChaFit21D,
          totalAmountBrl,
          couponCode: appliedCouponCode,
          discountAmountBrl: discountAmountBrl > 0 ? discountAmountBrl : undefined,
          affiliateCode: rawAffiliateCode || undefined,
          upsellPaymentStatus: 'none',
          mpPreferenceId: mpData.id,
          fbp: metaCtx.fbp,
          fbc: metaCtx.fbc,
          clientIp: metaCtx.clientIp,
          clientUserAgent: metaCtx.clientUserAgent,
          eventSourceUrl: metaCtx.eventSourceUrl || `${baseUrl}/`,
          metaPurchaseSent: false,
          metaUpsellSent: false,
          formData,
          updatedAt: new Date().toISOString()
        };

        recordSanitizedGtmEvent(state, 'begin_checkout', {
          order_id: orderId,
          gateway: 'mercadopago',
          amount_brl: totalAmountBrl,
          include_chafit_21d: includeChaFit21D,
          coupon_applied: Boolean(appliedCouponCode),
          has_affiliate: Boolean(rawAffiliateCode)
        });
        await sendMetaCapiEvent(state, {
          eventName: 'InitiateCheckout',
          eventId: metaCtx.metaEventId || `ic_${orderId}`,
          email,
          phone: formData?.whatsapp,
          memberName,
          fbp: metaCtx.fbp,
          fbc: metaCtx.fbc,
          clientIp: metaCtx.clientIp,
          clientUserAgent: metaCtx.clientUserAgent,
          eventSourceUrl: metaCtx.eventSourceUrl || `${baseUrl}/`,
          value: totalAmountBrl,
          contentName: includeChaFit21D
            ? 'Plano EmagreSLIM + Guia ChaFit 21D'
            : 'Plano EmagreSLIM Personalizado',
          contentIds: checkoutContentIds,
          orderId
        });
        await saveStore(state);

        res.json({
          mode: 'mercadopago',
          orderId,
          includeChaFit21D,
          totalAmountBrl,
          originalTotalBrl: baseTotalBrl,
          discountAmountBrl,
          couponCode: appliedCouponCode,
          checkoutUrl: mpData.init_point,
          sandboxUrl: mpData.sandbox_init_point
        });
        return;
      } catch (err) {
        console.error('Mercado Pago preference error:', err);
        res.status(502).json({ error: 'Falha de comunicação com o Mercado Pago.' });
        return;
      }
    }

    // Modo teste / preview quando MERCADOPAGO_ACCESS_TOKEN não está configurado — NUNCA dispara CAPI Purchase real
    const demoDraft: OrderDraft = {
      orderId,
      email,
      memberName,
      emailConfirmed: Boolean(formData?.emailConfirmed),
      paymentStatus: 'approved',
      includeChaFit21D,
      totalAmountBrl,
      couponCode: appliedCouponCode,
      discountAmountBrl: discountAmountBrl > 0 ? discountAmountBrl : undefined,
      affiliateCode: rawAffiliateCode || undefined,
      paidAt: new Date().toISOString(),
      upsellPaymentStatus: 'none',
      fbp: metaCtx.fbp,
      fbc: metaCtx.fbc,
      clientIp: metaCtx.clientIp,
      clientUserAgent: metaCtx.clientUserAgent,
      eventSourceUrl: metaCtx.eventSourceUrl,
      metaPurchaseSent: true,
      metaUpsellSent: false,
      formData,
      updatedAt: new Date().toISOString()
    };
    state.drafts[orderId] = demoDraft;
    onOrderApprovedSideEffects(state, demoDraft);

    recordSanitizedGtmEvent(state, 'paid_assessment_purchased', {
      order_id: orderId,
      gateway: 'demo_preview',
      amount_brl: totalAmountBrl,
      include_chafit_21d: includeChaFit21D,
      coupon_applied: Boolean(appliedCouponCode)
    });
    const demoBaseUrl = resolvePublicBaseUrl(req);
    await enqueueIdempotentEmail(state, {
      idempotencyKey: `purchase:${orderId}`,
      recipientEmail: email,
      memberName,
      templateKey: 'purchase_confirmed',
      assessmentNumber: 1,
      orderId,
      extraHtml: buildPurchaseConfirmedEmailHtml({
        orderId,
        totalAmountBrl,
        includeChaFit21D,
        resumeUrl: buildPaidQuestionnaireUrl(demoBaseUrl, orderId),
        portalUrl: `${demoBaseUrl}/cliente`
      })
    });

    await saveStore(state);
    res.json({
      mode: 'demo_approved',
      orderId,
      resumeToken: signOrderResumeToken(orderId),
      includeChaFit21D,
      totalAmountBrl,
      originalTotalBrl: baseTotalBrl,
      discountAmountBrl,
      couponCode: appliedCouponCode,
      emailConfirmed: true
    });
  });

  app.get('/api/checkout/verify', async (req, res) => {
    const orderId = typeof req.query.orderId === 'string' ? req.query.orderId.trim() : '';
    const paymentId = typeof req.query.paymentId === 'string' ? req.query.paymentId.trim() : '';

    if (!orderId) {
      res.status(400).json({ error: 'orderId obrigatório.' });
      return;
    }

    const state = await loadStore();

    // Se este pedido JÁ teve a avaliação enviada, retorna o registro pronto para abrir os entregáveis!
    const existingAssessment = (state.assessments || []).find(a => a.orderId === orderId);
    if (existingAssessment) {
      res.json({
        approved: true,
        alreadySubmitted: true,
        orderId,
        record: existingAssessment,
        email: existingAssessment.email,
        memberName: existingAssessment.memberName,
        emailConfirmed: true,
        includeChaFit21D: Boolean(existingAssessment.includeChaFit21D),
        totalAmountBrl: existingAssessment.totalAmountBrl ?? PLAN_PRICE_BRL,
        formData: existingAssessment.input
      });
      return;
    }

    const draft = state.drafts[orderId];
    if (!draft) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }

    const baseUrl = resolvePublicBaseUrl(req);
    const includeChaFit21D = Boolean(draft.includeChaFit21D);
    const totalAmountBrl =
      typeof draft.totalAmountBrl === 'number'
        ? draft.totalAmountBrl
        : computeOrderTotalBrl(includeChaFit21D);

    if (draft.paymentStatus === 'approved') {
      const hydrated = hydrateDraftFormDataFromStore(state, draft);
      if (draft.email && !draft.emailConfirmed) {
        draft.emailConfirmed = true;
        draft.formData = hydrated;
        await saveStore(state);
      }
      res.json({
        approved: true,
        alreadySubmitted: false,
        orderId,
        resumeToken: signOrderResumeToken(orderId),
        email: draft.email,
        memberName: draft.memberName,
        emailConfirmed: Boolean(draft.emailConfirmed || draft.email),
        includeChaFit21D,
        totalAmountBrl,
        currentPaidStep: draft.currentPaidStep || 1,
        paidStepLabel: draft.paidStepLabel || '',
        formData: hydrated
      });
      return;
    }

    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
    if (!mpToken) {
      res.json({ approved: false, status: draft.paymentStatus });
      return;
    }

    const check = await fetchMercadoPagoPaymentStatus({
      accessToken: mpToken,
      paymentId: paymentId || undefined,
      orderId,
      expectedAmountBrl: totalAmountBrl
    });

    if (check.approved) {
      draft.paymentStatus = 'approved';
      draft.emailConfirmed = Boolean(draft.emailConfirmed || draft.email);
      draft.mpPaymentId = check.mpPaymentId;
      draft.updatedAt = new Date().toISOString();
      const hydrated = hydrateDraftFormDataFromStore(state, draft);
      draft.formData = hydrated;
      onOrderApprovedSideEffects(state, draft);

      recordSanitizedGtmEvent(state, 'paid_assessment_purchased', {
        order_id: orderId,
        gateway: 'mercadopago',
        amount_brl: totalAmountBrl,
        include_chafit_21d: includeChaFit21D
      });
      await enqueueIdempotentEmail(state, {
        idempotencyKey: `purchase:${orderId}`,
        recipientEmail: draft.email,
        memberName: draft.memberName,
        templateKey: 'purchase_confirmed',
        assessmentNumber: 1,
        orderId,
        extraHtml: buildPurchaseConfirmedEmailHtml({
          orderId,
          totalAmountBrl,
          includeChaFit21D,
          resumeUrl: buildPaidQuestionnaireUrl(baseUrl, orderId),
          portalUrl: `${baseUrl}/cliente`
        })
      });
      if (!draft.metaPurchaseSent) {
        draft.metaPurchaseSent = true;
        await sendMetaCapiEvent(state, {
          eventName: 'Purchase',
          eventId: `purchase_${orderId}`,
          email: draft.email,
          phone: hydrated.whatsapp,
          memberName: draft.memberName,
          fbp: draft.fbp,
          fbc: draft.fbc,
          clientIp: draft.clientIp || extractClientIp(req),
          clientUserAgent:
            draft.clientUserAgent ||
            (typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined),
          eventSourceUrl: draft.eventSourceUrl || `${baseUrl}/`,
          value: totalAmountBrl,
          contentName: includeChaFit21D
            ? 'Plano EmagreSLIM + Guia ChaFit 21D'
            : 'Plano EmagreSLIM Personalizado',
          contentIds: includeChaFit21D
            ? ['emagreslim-avaliacao-completa', 'emagreslim-chafit-21d']
            : ['emagreslim-avaliacao-completa'],
          orderId
        });
      }
      await saveStore(state);

      res.json({
        approved: true,
        alreadySubmitted: false,
        orderId,
        resumeToken: signOrderResumeToken(orderId),
        email: draft.email,
        memberName: draft.memberName,
        emailConfirmed: Boolean(draft.emailConfirmed || draft.email),
        includeChaFit21D,
        totalAmountBrl,
        currentPaidStep: draft.currentPaidStep || 1,
        paidStepLabel: draft.paidStepLabel || '',
        formData: hydrated
      });
      return;
    }

    res.json({
      approved: false,
      status: check.status || draft.paymentStatus
    });
  });

  // =========================================================================
  // SINCRONIZAÇÃO DE PROGRESSO DO QUESTIONÁRIO PAGO (ETAPA POR ETAPA)
  // =========================================================================
  app.post('/api/orders/:orderId/progress', async (req, res) => {
    const orderId = String(req.params.orderId || '').trim();
    if (!orderId) {
      res.status(400).json({ error: 'orderId obrigatório.' });
      return;
    }

    const state = await loadStore();
    const draft = state.drafts[orderId];
    if (!draft) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }

    if (draft.paymentStatus !== 'approved') {
      res.status(403).json({ error: 'Aguardando confirmação do pagamento deste pedido.' });
      return;
    }

    const body = req.body || {};
    const resumeToken = typeof body.resumeToken === 'string' ? body.resumeToken.trim() : '';
    const incomingForm =
      body.formData && typeof body.formData === 'object'
        ? (body.formData as Partial<AssessmentInput>)
        : {};
    const incomingEmail =
      typeof incomingForm.email === 'string' ? incomingForm.email.trim().toLowerCase() : '';
    const draftEmailNorm = (draft.email || '').trim().toLowerCase();

    // Autoriza somente com resumeToken HMAC válido OU e-mail titular exatamente igual ao do pedido já cadastrado
    const tokenOk = verifyOrderResumeToken(orderId, resumeToken);
    const emailOk = Boolean(draftEmailNorm && incomingEmail && incomingEmail === draftEmailNorm);
    if (!tokenOk && !emailOk) {
      res.status(403).json({ error: 'Token de retomada inválido para este pedido.' });
      return;
    }

    const stepNumber = Math.min(25, Math.max(1, Math.round(Number(body.stepNumber) || 1)));
    const totalSteps = Math.min(25, Math.max(1, Math.round(Number(body.totalSteps) || 18)));
    const stepLabel =
      typeof body.stepLabel === 'string'
        ? body.stepLabel.trim().slice(0, 90)
        : `Etapa ${stepNumber}/${totalSteps}`;

    const mergedFormData: AssessmentInput = {
      ...hydrateDraftFormDataFromStore(state, draft),
      ...incomingForm,
      emailConfirmed: true
    };

    const nextName = mergedFormData.memberName?.trim() || draft.memberName;
    const nextEmail =
      mergedFormData.email?.trim() && mergedFormData.email.includes('@')
        ? mergedFormData.email.trim().toLowerCase()
        : draft.email;

    draft.memberName = nextName;
    draft.email = nextEmail;
    draft.emailConfirmed = true;
    draft.currentPaidStep = stepNumber;
    draft.paidTotalSteps = totalSteps;
    draft.paidStepLabel = stepLabel;
    draft.formData = {
      ...mergedFormData,
      memberName: nextName,
      email: nextEmail,
      emailConfirmed: true
    };
    draft.updatedAt = new Date().toISOString();

    if (!state.leads) state.leads = [];
    upsertLeadRecord(state.leads, {
      memberName: nextName,
      email: nextEmail,
      whatsapp: mergedFormData.whatsapp,
      sex: mergedFormData.sex,
      age: mergedFormData.age,
      weightKg: mergedFormData.weightKg,
      heightCm: mergedFormData.heightCm,
      targetWeightKg: mergedFormData.targetWeightKg,
      primaryBarrier: mergedFormData.freePrimaryBarrier,
      stage: draft.includeChaFit21D ? 'cliente_com_chafit' : 'cliente_pago',
      orderId,
      totalAmountBrl: draft.totalAmountBrl,
      lastPaidStep: stepNumber,
      lastPaidStepLabel: stepLabel,
      paidTotalSteps: totalSteps,
      paidQuestionnaireStatus: 'pending_questionnaire'
    });

    await saveStore(state);
    res.json({
      ok: true,
      orderId,
      currentPaidStep: stepNumber,
      paidStepLabel: stepLabel
    });
  });

  app.post('/api/checkout/upsell-chafit', async (req, res) => {
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const assessmentId =
      typeof req.body?.assessmentId === 'string' ? req.body.assessmentId.trim() : '';

    if (!orderId && !assessmentId) {
      res.status(400).json({ error: 'Pedido ou avaliação obrigatórios para adicionar o CháFit 21D.' });
      return;
    }

    const state = await loadStore();
    const assessment = assessmentId
      ? state.assessments.find(a => a.id === assessmentId)
      : state.assessments.find(a => a.orderId === orderId);
    const resolvedOrderId = assessment?.orderId || orderId;
    const draft = resolvedOrderId ? state.drafts[resolvedOrderId] : undefined;

    if (!assessment && (!draft || draft.paymentStatus !== 'approved')) {
      res.status(403).json({ error: 'Pedido principal ainda não aprovado para adicionar complemento.' });
      return;
    }

    if (assessment?.includeChaFit21D || draft?.includeChaFit21D) {
      res.json({
        mode: 'already_owned',
        orderId: resolvedOrderId,
        assessmentId: assessment?.id,
        includeChaFit21D: true,
        record: assessment || null
      });
      return;
    }

    const email = assessment?.email || draft?.email || '';
    const memberName = assessment?.memberName || draft?.memberName || 'Membro';
    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
    const upsellRef = `${resolvedOrderId}:CHAFIT`;
    const metaCtx = extractMetaTrackingFromBody(req);

    if (mpToken) {
      const baseUrl = resolvePublicBaseUrl(req);
      try {
        const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${mpToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            items: [
              {
                id: 'emagreslim-chafit-21d-upsell',
                title: 'CháFit 21D — Guia Digital de Chás e Hábitos para Sua Rotina (PDF)',
                quantity: 1,
                currency_id: 'BRL',
                unit_price: CHAFIT_PRICE_BRL
              }
            ],
            payer: {
              name: memberName,
              email
            },
            external_reference: upsellRef,
            back_urls: {
              success: `${baseUrl}/?mp_upsell_status=approved&order_id=${encodeURIComponent(
                resolvedOrderId
              )}&assessment_id=${encodeURIComponent(assessment?.id || '')}`,
              pending: `${baseUrl}/?mp_upsell_status=pending&order_id=${encodeURIComponent(
                resolvedOrderId
              )}&assessment_id=${encodeURIComponent(assessment?.id || '')}`,
              failure: `${baseUrl}/?mp_upsell_status=failure&order_id=${encodeURIComponent(
                resolvedOrderId
              )}&assessment_id=${encodeURIComponent(assessment?.id || '')}`
            },
            auto_return: 'approved',
            notification_url: `${baseUrl}/api/webhooks/mercadopago`,
            statement_descriptor: 'EMAGRESLIM'
          })
        });

        const mpData = (await mpRes.json()) as {
          id?: string;
          init_point?: string;
          message?: string;
        };

        if (!mpRes.ok || !mpData.init_point) {
          res.status(502).json({
            error: mpData.message || 'Erro ao iniciar pagamento complementar no Mercado Pago.'
          });
          return;
        }

        if (draft) {
          draft.upsellPaymentStatus = 'pending';
          draft.upsellMpPreferenceId = mpData.id;
          draft.fbp = draft.fbp || metaCtx.fbp;
          draft.fbc = draft.fbc || metaCtx.fbc;
          draft.clientIp = draft.clientIp || metaCtx.clientIp;
          draft.clientUserAgent = draft.clientUserAgent || metaCtx.clientUserAgent;
          draft.eventSourceUrl = draft.eventSourceUrl || metaCtx.eventSourceUrl || `${baseUrl}/`;
          draft.updatedAt = new Date().toISOString();
        } else {
          state.drafts[resolvedOrderId] = {
            orderId: resolvedOrderId,
            email,
            memberName,
            emailConfirmed: true,
            paymentStatus: 'approved',
            includeChaFit21D: false,
            totalAmountBrl: PLAN_PRICE_BRL,
            upsellPaymentStatus: 'pending',
            upsellMpPreferenceId: mpData.id,
            fbp: metaCtx.fbp,
            fbc: metaCtx.fbc,
            clientIp: metaCtx.clientIp,
            clientUserAgent: metaCtx.clientUserAgent,
            eventSourceUrl: metaCtx.eventSourceUrl || `${baseUrl}/`,
            updatedAt: new Date().toISOString()
          };
        }

        recordSanitizedGtmEvent(state, 'begin_upsell_chafit', {
          order_id: resolvedOrderId,
          amount_brl: CHAFIT_PRICE_BRL,
          gateway: 'mercadopago'
        });
        await sendMetaCapiEvent(state, {
          eventName: 'InitiateCheckout',
          eventId: metaCtx.metaEventId || `ic_upsell_${resolvedOrderId}`,
          email,
          phone: draft?.formData?.whatsapp || assessment?.input?.whatsapp,
          memberName,
          fbp: metaCtx.fbp || draft?.fbp,
          fbc: metaCtx.fbc || draft?.fbc,
          clientIp: metaCtx.clientIp || draft?.clientIp,
          clientUserAgent: metaCtx.clientUserAgent || draft?.clientUserAgent,
          eventSourceUrl: metaCtx.eventSourceUrl || draft?.eventSourceUrl || `${baseUrl}/`,
          value: CHAFIT_PRICE_BRL,
          contentName: 'Guia Digital ChaFit 21D',
          contentIds: ['emagreslim-chafit-21d'],
          orderId: upsellRef
        });
        await saveStore(state);

        res.json({
          mode: 'mercadopago',
          orderId: resolvedOrderId,
          assessmentId: assessment?.id,
          amountBrl: CHAFIT_PRICE_BRL,
          checkoutUrl: mpData.init_point
        });
        return;
      } catch (err) {
        console.error('Mercado Pago upsell preference error:', err);
        res.status(502).json({ error: 'Falha de comunicação com o Mercado Pago.' });
        return;
      }
    }

    // Modo preview/demo sem token MP
    if (draft) {
      draft.includeChaFit21D = true;
      draft.upsellPaymentStatus = 'approved';
      draft.totalAmountBrl = computeOrderTotalBrl(true);
      draft.updatedAt = new Date().toISOString();
    } else {
      state.drafts[resolvedOrderId] = {
        orderId: resolvedOrderId,
        email,
        memberName,
        emailConfirmed: true,
        paymentStatus: 'approved',
        includeChaFit21D: true,
        totalAmountBrl: computeOrderTotalBrl(true),
        upsellPaymentStatus: 'approved',
        updatedAt: new Date().toISOString()
      };
    }

    if (assessment) {
      assessment.includeChaFit21D = true;
      assessment.totalAmountBrl = computeOrderTotalBrl(true);
    }

    recordSanitizedGtmEvent(state, 'upsell_chafit_purchased', {
      order_id: resolvedOrderId,
      gateway: 'demo_preview',
      amount_brl: CHAFIT_PRICE_BRL
    });
    await saveStore(state);

    res.json({
      mode: 'demo_approved',
      orderId: resolvedOrderId,
      assessmentId: assessment?.id,
      includeChaFit21D: true,
      amountBrl: CHAFIT_PRICE_BRL,
      record: assessment || null
    });
  });

  app.get('/api/checkout/upsell-verify', async (req, res) => {
    const orderId = typeof req.query.orderId === 'string' ? req.query.orderId.trim() : '';
    const assessmentId =
      typeof req.query.assessmentId === 'string' ? req.query.assessmentId.trim() : '';
    const paymentId = typeof req.query.paymentId === 'string' ? req.query.paymentId.trim() : '';

    if (!orderId) {
      res.status(400).json({ error: 'orderId obrigatório.' });
      return;
    }

    const state = await loadStore();
    const draft = state.drafts[orderId];
    const assessment =
      (assessmentId ? state.assessments.find(a => a.id === assessmentId) : undefined) ||
      state.assessments.find(a => a.orderId === orderId);

    if (draft?.includeChaFit21D || assessment?.includeChaFit21D) {
      res.json({
        approved: true,
        orderId,
        includeChaFit21D: true,
        amountBrl: CHAFIT_PRICE_BRL,
        record: assessment || null
      });
      return;
    }

    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
    if (!mpToken) {
      res.json({ approved: false, status: draft?.upsellPaymentStatus || 'pending' });
      return;
    }

    const check = await fetchMercadoPagoPaymentStatus({
      accessToken: mpToken,
      paymentId: paymentId || undefined,
      orderId: `${orderId}:CHAFIT`,
      expectedAmountBrl: CHAFIT_PRICE_BRL
    });

    if (check.approved) {
      if (draft) {
        draft.includeChaFit21D = true;
        draft.upsellPaymentStatus = 'approved';
        draft.upsellMpPaymentId = check.mpPaymentId;
        draft.totalAmountBrl = computeOrderTotalBrl(true);
        draft.updatedAt = new Date().toISOString();
      }
      if (assessment) {
        assessment.includeChaFit21D = true;
        assessment.totalAmountBrl = computeOrderTotalBrl(true);
      }
      recordSanitizedGtmEvent(state, 'upsell_chafit_purchased', {
        order_id: orderId,
        gateway: 'mercadopago',
        amount_brl: CHAFIT_PRICE_BRL
      });
      if (!draft?.metaUpsellSent) {
        if (draft) draft.metaUpsellSent = true;
        await sendMetaCapiEvent(state, {
          eventName: 'Purchase',
          eventId: `upsell_chafit_${orderId}`,
          email: draft?.email || assessment?.email,
          phone: draft?.formData?.whatsapp || assessment?.input?.whatsapp,
          memberName: draft?.memberName || assessment?.memberName,
          fbp: draft?.fbp,
          fbc: draft?.fbc,
          clientIp: draft?.clientIp || extractClientIp(req),
          clientUserAgent:
            draft?.clientUserAgent ||
            (typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined),
          eventSourceUrl: draft?.eventSourceUrl || `${resolvePublicBaseUrl(req)}/`,
          value: CHAFIT_PRICE_BRL,
          contentName: 'Guia Digital ChaFit 21D',
          contentIds: ['emagreslim-chafit-21d'],
          orderId: `${orderId}:CHAFIT`
        });
      }
      await saveStore(state);

      res.json({
        approved: true,
        orderId,
        includeChaFit21D: true,
        amountBrl: CHAFIT_PRICE_BRL,
        record: assessment || null
      });
      return;
    }

    res.json({
      approved: false,
      status: check.status || draft?.upsellPaymentStatus || 'pending'
    });
  });

  app.get('/api/ebooks/chafit-21d/access', async (req, res) => {
    const orderId = typeof req.query.orderId === 'string' ? req.query.orderId.trim() : '';
    const assessmentId =
      typeof req.query.assessmentId === 'string' ? req.query.assessmentId.trim() : '';

    if (!orderId && !assessmentId) {
      res.status(403).json({
        allowed: false,
        error: 'Acesso restrito a clientes que adquiriram o guia CháFit 21D.'
      });
      return;
    }

    const state = await loadStore();
    const draft = orderId ? state.drafts[orderId] : undefined;
    const assessment =
      (assessmentId ? state.assessments.find(a => a.id === assessmentId) : undefined) ||
      (orderId ? state.assessments.find(a => a.orderId === orderId) : undefined);

    const hasDraftEntitlement =
      Boolean(draft) &&
      draft!.paymentStatus === 'approved' &&
      Boolean(draft!.includeChaFit21D);
    const hasAssessmentEntitlement = Boolean(assessment?.includeChaFit21D);

    if (!hasDraftEntitlement && !hasAssessmentEntitlement) {
      res.status(403).json({
        allowed: false,
        error: 'O guia CháFit 21D ainda não foi liberado para este pedido.'
      });
      return;
    }

    recordSanitizedGtmEvent(state, 'chafit_ebook_downloaded', {
      order_id: orderId || assessment?.orderId || 'unknown'
    });
    await saveStore(state);

    res.json({
      allowed: true,
      downloadUrl: CHAFIT_DOWNLOAD_URL,
      fileName: CHAFIT_FILE_NAME
    });
  });

  app.post('/api/webhooks/mercadopago', async (req, res) => {
    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
    const rawTopic = String(req.body?.type || req.body?.topic || req.query.topic || req.query.type || 'payment').toLowerCase();
    const resourceId =
      (req.body?.data?.id && String(req.body.data.id)) ||
      (typeof req.query['data.id'] === 'string' ? req.query['data.id'] : '') ||
      (typeof req.query.id === 'string' ? req.query.id : '');

    if (!mpToken || !resourceId) {
      res.status(200).json({ received: true });
      return;
    }

    // Validação HMAC x-signature (quando MERCADOPAGO_WEBHOOK_SECRET está configurado)
    const sigCheck = verifyMercadoPagoWebhookSignature(req, resourceId);
    if (!sigCheck.valid) {
      console.warn(`[Mercado Pago Webhook] Assinatura rejeitada: ${sigCheck.reason}`);
      res.status(401).json({ error: 'Assinatura do webhook inválida.' });
      return;
    }

    const processPaymentEvent = async (payment: MercadoPagoPaymentObj) => {
      const extRef = payment.external_reference;
      if (!extRef) return;

      // Cancelamento automático de comissão em caso de reembolso ou chargeback no Mercado Pago
      if (payment.status === 'refunded' || payment.status === 'charged_back') {
        const baseOrderId = extRef.endsWith(':CHAFIT') ? extRef.slice(0, -':CHAFIT'.length) : extRef;
        const state = await loadStore();
        const reason =
          payment.status === 'charged_back'
            ? 'Contestação (chargeback) confirmada pelo Mercado Pago'
            : 'Reembolso confirmado pelo Mercado Pago';
        const cancelled = cancelCommissionForOrder(state, baseOrderId, reason);
        const draftRef = state.drafts[baseOrderId];
        if (draftRef && !extRef.endsWith(':CHAFIT')) {
          draftRef.paymentStatus = 'rejected';
          draftRef.updatedAt = new Date().toISOString();
        }
        const openRefund = (state.refundRequests || []).find(
          r => r.orderId === baseOrderId && r.status === 'requested'
        );
        if (openRefund) {
          openRefund.status = 'approved_refunded';
          openRefund.processedAt = new Date().toISOString();
          openRefund.adminNote = reason;
        }
        if (cancelled || draftRef || openRefund) {
          recordSanitizedGtmEvent(state, 'order_refunded_webhook', {
            order_id: baseOrderId,
            mp_status: payment.status,
            commission_cancelled: cancelled
          });
          await saveStore(state);
        }
        return;
      }

      if (payment.status !== 'approved') return;

      const state = await loadStore();
      const paymentIdStr = payment.id ? String(payment.id) : resourceId;

      if (extRef.endsWith(':CHAFIT')) {
        if (!isApprovedMercadoPagoPaymentValid(payment, extRef, CHAFIT_PRICE_BRL)) {
          console.warn(`[Mercado Pago Webhook] Pagamento upsell divergente para ${extRef}`);
          return;
        }
        const baseOrderId = extRef.slice(0, -':CHAFIT'.length);
        const draft = state.drafts[baseOrderId];
        const assessment = state.assessments.find(a => a.orderId === baseOrderId);
        const alreadyUnlocked =
          draft?.upsellPaymentStatus === 'approved' || Boolean(assessment?.includeChaFit21D);

        if (!alreadyUnlocked) {
          if (draft) {
            draft.includeChaFit21D = true;
            draft.upsellPaymentStatus = 'approved';
            draft.upsellMpPaymentId = paymentIdStr;
            draft.totalAmountBrl = computeOrderTotalBrl(true);
            draft.updatedAt = new Date().toISOString();
          }
          if (assessment) {
            assessment.includeChaFit21D = true;
            assessment.totalAmountBrl = computeOrderTotalBrl(true);
          }
          recordSanitizedGtmEvent(state, 'upsell_chafit_purchased', {
            order_id: baseOrderId,
            gateway: 'mercadopago_webhook',
            amount_brl: CHAFIT_PRICE_BRL
          });
          if (!draft?.metaUpsellSent) {
            if (draft) draft.metaUpsellSent = true;
            await sendMetaCapiEvent(state, {
              eventName: 'Purchase',
              eventId: `upsell_chafit_${baseOrderId}`,
              email: draft?.email || assessment?.email,
              phone: draft?.formData?.whatsapp || assessment?.input?.whatsapp,
              memberName: draft?.memberName || assessment?.memberName,
              fbp: draft?.fbp,
              fbc: draft?.fbc,
              clientIp: draft?.clientIp,
              clientUserAgent: draft?.clientUserAgent,
              eventSourceUrl: draft?.eventSourceUrl,
              value: CHAFIT_PRICE_BRL,
              contentName: 'Guia Digital ChaFit 21D',
              contentIds: ['emagreslim-chafit-21d'],
              orderId: `${baseOrderId}:CHAFIT`
            });
          }
          await saveStore(state);
        }
        return;
      }

      const draft = state.drafts[extRef];
      if (!draft) return;

      const includeChaFit21D = Boolean(draft.includeChaFit21D);
      const totalAmountBrl =
        typeof draft.totalAmountBrl === 'number'
          ? draft.totalAmountBrl
          : computeOrderTotalBrl(includeChaFit21D);

      if (!isApprovedMercadoPagoPaymentValid(payment, extRef, totalAmountBrl)) {
        console.warn(`[Mercado Pago Webhook] Valor/moeda/referência divergentes para pedido ${extRef}`);
        return;
      }

      if (draft.paymentStatus !== 'approved') {
        const webhookBaseUrl = resolvePublicBaseUrl(req);
        draft.paymentStatus = 'approved';
        draft.emailConfirmed = Boolean(draft.emailConfirmed || draft.email);
        draft.mpPaymentId = paymentIdStr;
        draft.formData = hydrateDraftFormDataFromStore(state, draft);
        draft.updatedAt = new Date().toISOString();
        onOrderApprovedSideEffects(state, draft);

        recordSanitizedGtmEvent(state, 'paid_assessment_purchased', {
          order_id: extRef,
          gateway: 'mercadopago_webhook',
          amount_brl: totalAmountBrl,
          include_chafit_21d: includeChaFit21D
        });
        await enqueueIdempotentEmail(state, {
          idempotencyKey: `purchase:${extRef}`,
          recipientEmail: draft.email,
          memberName: draft.memberName,
          templateKey: 'purchase_confirmed',
          assessmentNumber: 1,
          orderId: extRef,
          extraHtml: buildPurchaseConfirmedEmailHtml({
            orderId: extRef,
            totalAmountBrl,
            includeChaFit21D,
            resumeUrl: buildPaidQuestionnaireUrl(webhookBaseUrl, extRef),
            portalUrl: `${webhookBaseUrl}/cliente`
          })
        });
        if (!draft.metaPurchaseSent) {
          draft.metaPurchaseSent = true;
          await sendMetaCapiEvent(state, {
            eventName: 'Purchase',
            eventId: `purchase_${extRef}`,
            email: draft.email,
            phone: draft.formData?.whatsapp,
            memberName: draft.memberName,
            fbp: draft.fbp,
            fbc: draft.fbc,
            clientIp: draft.clientIp,
            clientUserAgent: draft.clientUserAgent,
            eventSourceUrl: draft.eventSourceUrl,
            value: totalAmountBrl,
            contentName: includeChaFit21D
              ? 'Plano EmagreSLIM + Guia ChaFit 21D'
              : 'Plano EmagreSLIM Personalizado',
            contentIds: includeChaFit21D
              ? ['emagreslim-avaliacao-completa', 'emagreslim-chafit-21d']
              : ['emagreslim-avaliacao-completa'],
            orderId: extRef
          });
        }
        await saveStore(state);
      }
    };

    try {
      if (rawTopic.includes('merchant_order')) {
        const moRes = await fetch(
          `https://api.mercadopago.com/merchant_orders/${encodeURIComponent(resourceId)}`,
          { headers: { Authorization: `Bearer ${mpToken}` } }
        );
        if (!moRes.ok) {
          if (moRes.status >= 500) {
            res.status(500).json({ error: 'Falha transitória ao consultar merchant_order.' });
            return;
          }
          res.status(200).json({ received: true });
          return;
        }
        const moData = (await moRes.json()) as {
          external_reference?: string;
          payments?: Array<{
            id?: number | string;
            status?: string;
            transaction_amount?: number;
            currency_id?: string;
          }>;
        };
        const relevantPayments = (moData.payments || []).filter(
          p => p.status === 'approved' || p.status === 'refunded' || p.status === 'charged_back'
        );
        for (const p of relevantPayments) {
          await processPaymentEvent({
            id: p.id,
            status: p.status,
            external_reference: moData.external_reference,
            transaction_amount: p.transaction_amount,
            currency_id: p.currency_id
          });
        }
      } else {
        const mpRes = await fetch(
          `https://api.mercadopago.com/v1/payments/${encodeURIComponent(resourceId)}`,
          { headers: { Authorization: `Bearer ${mpToken}` } }
        );
        if (!mpRes.ok) {
          if (mpRes.status >= 500) {
            res.status(500).json({ error: 'Falha transitória ao consultar pagamento.' });
            return;
          }
          res.status(200).json({ received: true });
          return;
        }
        const payment = (await mpRes.json()) as MercadoPagoPaymentObj;
        await processPaymentEvent(payment);
      }
    } catch (err) {
      console.error('Mercado Pago webhook processing error:', err);
      // Retorna 500 para permitir retry automático pelo Mercado Pago em falhas transitórias
      res.status(500).json({ error: 'Erro interno ao processar webhook.' });
      return;
    }

    res.status(200).json({ received: true });
  });

  app.post('/api/verify-email', async (req, res) => {
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'E-mail inválido para confirmação de titularidade.' });
      return;
    }
    const state = await loadStore();
    if (orderId) {
      const prev = state.drafts[orderId];
      if (prev) {
        state.drafts[orderId] = {
          ...prev,
          email,
          emailConfirmed: true,
          updatedAt: new Date().toISOString()
        };
      } else if (!process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()) {
        state.drafts[orderId] = {
          orderId,
          email,
          memberName: 'Membro',
          emailConfirmed: true,
          paymentStatus: 'pending',
          includeChaFit21D: false,
          totalAmountBrl: PLAN_PRICE_BRL,
          upsellPaymentStatus: 'none',
          updatedAt: new Date().toISOString()
        };
      }
    }
    await saveStore(state);
    res.json({ ok: true, emailConfirmed: true });
  });

  app.get('/api/orders/:orderId/assessment', async (req, res) => {
    const state = await loadStore();
    const record = state.assessments.find(a => a.orderId === req.params.orderId);
    if (!record) {
      res.status(404).json({ error: 'Avaliação deste pedido não encontrada.' });
      return;
    }
    res.json({ record });
  });

  app.post('/api/assessments/submit', async (req, res) => {
    const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
    const rawOrderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const orderId =
      rawOrderId || (mpToken ? '' : `ORD-2026-${Math.floor(1000 + Math.random() * 8999)}`);

    if (!orderId) {
      res.status(402).json({
        error: 'Pedido de pagamento não identificado. Finalize o pagamento antes de enviar a avaliação.'
      });
      return;
    }

    const parsed = PaidAssessmentInputSchema.safeParse(req.body?.input);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues.map(i => i.message).join(' · ')
      });
      return;
    }

    const input = parsed.data;
    const sanity = evaluateDataSanityLock({
      memberName: input.memberName,
      whatsapp: input.whatsapp,
      age: input.age,
      heightCm: input.heightCm,
      weightKg: input.weightKg,
      targetWeightKg: input.targetWeightKg,
      waterIntakeLiters: input.waterIntakeLiters,
      exerciseMinutesPerWeek: input.exerciseMinutesPerWeek,
      previousWeightKg: input.reassessmentFeedback?.previousWeightKg
    });

    const state = await loadStore();

    // Idempotência: 1 pedido pago = exatamente 1 avaliação (evita duplicatas em clique duplo ou reuso de orderId)
    const existingForOrder = state.assessments.find(a => a.orderId === orderId);
    if (existingForOrder) {
      const submittedMs = Date.parse(existingForOrder.submittedAt);
      const isRecentDoubleClick = Number.isFinite(submittedMs) && Date.now() - submittedMs < 90_000;
      if (isRecentDoubleClick) {
        res.json({ record: existingForOrder, alreadySubmitted: true });
        return;
      }
      res.status(409).json({
        error: 'Este pedido já foi utilizado para gerar uma avaliação. Para uma nova avaliação, inicie um novo pedido.'
      });
      return;
    }

    // Em produção (Mercado Pago ativo), exige rascunho existente com pagamento aprovado
    if (mpToken) {
      const draft = state.drafts[orderId];
      if (!draft || draft.paymentStatus !== 'approved') {
        res.status(402).json({
          error: 'Pagamento deste pedido ainda não foi confirmado pelo Mercado Pago.'
        });
        return;
      }
    }

    const evaluation = runEmagreSlimEngineV06(input);
    if (sanity.blocked && !evaluation.emergencyRedirect) {
      evaluation.eligibilityStatus = 'awaiting_review';
      evaluation.requiresReview = true;
      evaluation.prescriptionBlocked = true;
      evaluation.prescription = null;
      evaluation.blockedMessage = UNUSUAL_DATA_LOCK_MESSAGE;
      evaluation.triggers = [
        {
          group: 'Conferência de Dados Incomuns',
          reason: sanity.reasons.join(' · ')
        },
        ...evaluation.triggers
      ];
    }

    const sameMemberAssessments = state.assessments.filter(
      a => a.email.toLowerCase() === input.email.toLowerCase()
    );
    const assessmentNumber = sameMemberAssessments.length + 1;
    const newId = `ASM-2026-0${Math.floor(144 + Math.random() * 850)}`;
    const now = new Date();
    const due = new Date(now.getTime() + 24 * 3600 * 1000);

    const status = evaluation.emergencyRedirect
      ? 'emergency_redirect'
      : evaluation.requiresReview
        ? 'awaiting_review'
        : 'completed';

    const draftForOrder = state.drafts[orderId];
    const includeChaFit21D = Boolean(draftForOrder?.includeChaFit21D);
    const totalAmountBrl =
      typeof draftForOrder?.totalAmountBrl === 'number'
        ? draftForOrder.totalAmountBrl
        : computeOrderTotalBrl(includeChaFit21D);

    const record: AssessmentRecord = {
      id: newId,
      orderId,
      assessmentNumber,
      memberName: input.memberName,
      email: input.email,
      status,
      submittedAt: now.toISOString(),
      slaDueAt: due.toISOString(),
      input,
      engineResult: evaluation,
      clarifications: [],
      checkins: [],
      panConfirmedByMember: false,
      memberPanFeedback: '',
      includeChaFit21D,
      totalAmountBrl,
      ...(sanity.blocked ? { unusualDataFlags: sanity.reasons } : {})
    };

    state.assessments.unshift(record);
    ensureAffiliateProfile(state, input.email, input.memberName);

    recordSanitizedGtmEvent(state, 'paid_assessment_submitted', {
      assessment_id: newId,
      assessment_number: assessmentNumber,
      include_chafit_21d: includeChaFit21D,
      unusual_data_retained: sanity.blocked
    });

    if (evaluation.requiresReview && !evaluation.emergencyRedirect) {
      await enqueueIdempotentEmail(state, {
        idempotencyKey: `${newId}:awaiting_review_24h`,
        recipientEmail: input.email,
        memberName: input.memberName,
        templateKey: 'awaiting_review_24h',
        assessmentNumber
      });
    } else if (!evaluation.emergencyRedirect) {
      const baseUrl = resolvePublicBaseUrl(req);
      await enqueueIdempotentEmail(state, {
        idempotencyKey: `${newId}:plan_delivered`,
        recipientEmail: input.email,
        memberName: input.memberName,
        templateKey: 'plan_delivered',
        assessmentNumber,
        extraHtml: buildPlanDeliveredEmailHtml(record, baseUrl)
      });
    }

    await saveStore(state);
    res.json({ record, unusualDataRetained: sanity.blocked });
  });

  app.delete('/api/admin/assessments/:id', requireAdmin, async (req, res) => {
    const state = await loadStore();
    const targetIdx = state.assessments.findIndex(a => a.id === req.params.id);
    if (targetIdx === -1) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }

    const [removed] = state.assessments.splice(targetIdx, 1);

    // Reordena a numeração (#1, #2...) das avaliações restantes do mesmo e-mail em ordem cronológica
    const sameEmailRemaining = state.assessments
      .filter(a => a.email.trim().toLowerCase() === removed.email.trim().toLowerCase())
      .sort((a, b) => Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
    sameEmailRemaining.forEach((item, idx) => {
      item.assessmentNumber = idx + 1;
    });

    await saveStore(state);
    res.json({
      ok: true,
      removedId: removed.id,
      state: { ...state, leads: buildSyncedLeads(state) }
    });
  });

  app.post('/api/admin/assessments/:id/cancel-diet', requireAdmin, async (req, res) => {
    const state = await loadStore();
    const target = state.assessments.find(a => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }

    target.status = 'awaiting_review';
    target.dietWhatsappSentAt = undefined;
    target.editedByAdminAt = new Date().toISOString();
    target.engineResult = {
      ...target.engineResult,
      eligibilityStatus: 'awaiting_review',
      requiresReview: true,
      prescriptionBlocked: true,
      prescription: null,
      blockedMessage:
        'Dieta anterior cancelada pela equipe clínica para correção de respostas (ex.: alergias, intolerâncias ou preferências). Uma nova dieta será liberada assim que a revisão for salva.'
    };

    await saveStore(state);
    res.json({
      ok: true,
      record: target,
      state: {
        ...state,
        leads: buildSyncedLeads(state, resolvePublicBaseUrl(req))
      }
    });
  });

  app.put('/api/admin/assessments/:id', requireAdmin, async (req, res) => {
    const state = await loadStore();
    const target = state.assessments.find(a => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }

    const body = req.body || {};
    const validMealCount =
      typeof body.preferredMealCount === 'number' &&
      [3, 4, 5, 6].includes(Math.round(body.preferredMealCount))
        ? (Math.round(body.preferredMealCount) as 3 | 4 | 5 | 6)
        : undefined;
    const validDietPref =
      body.dietaryPreference === 'onivoro' ||
      body.dietaryPreference === 'vegetariano' ||
      body.dietaryPreference === 'vegano'
        ? body.dietaryPreference
        : undefined;
    const validHungerPeak =
      body.hungerPeakTime === 'manha' ||
      body.hungerPeakTime === 'almoco' ||
      body.hungerPeakTime === 'tarde_noite' ||
      body.hungerPeakTime === 'madrugada_pos_turno'
        ? body.hungerPeakTime
        : undefined;
    const validConditions = Array.isArray(body.healthConditions)
      ? body.healthConditions
          .filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
          .map((c: string) => c.trim())
      : undefined;

    const nextInput: AssessmentInput = {
      ...target.input,
      ...(typeof body.memberName === 'string' && body.memberName.trim().length >= 2
        ? { memberName: body.memberName.trim() }
        : {}),
      ...(typeof body.email === 'string' && body.email.includes('@')
        ? { email: body.email.trim() }
        : {}),
      ...(typeof body.whatsapp === 'string' ? { whatsapp: body.whatsapp.trim() } : {}),
      ...(body.sex === 'feminino' || body.sex === 'masculino' ? { sex: body.sex } : {}),
      ...(typeof body.age === 'number' && Number.isFinite(body.age) ? { age: Math.round(body.age) } : {}),
      ...(typeof body.weightKg === 'number' && Number.isFinite(body.weightKg)
        ? { weightKg: Number(body.weightKg.toFixed(1)) }
        : {}),
      ...(typeof body.heightCm === 'number' && Number.isFinite(body.heightCm)
        ? { heightCm: Math.round(body.heightCm) }
        : {}),
      ...(typeof body.targetWeightKg === 'number' && Number.isFinite(body.targetWeightKg)
        ? { targetWeightKg: Number(body.targetWeightKg.toFixed(1)) }
        : {}),
      ...(typeof body.exerciseMinutesPerWeek === 'number' &&
      Number.isFinite(body.exerciseMinutesPerWeek)
        ? { exerciseMinutesPerWeek: Math.max(0, Math.round(body.exerciseMinutesPerWeek)) }
        : {}),
      ...(typeof body.waterIntakeLiters === 'number' && Number.isFinite(body.waterIntakeLiters)
        ? { waterIntakeLiters: Number(Math.max(0.2, body.waterIntakeLiters).toFixed(2)) }
        : {}),
      ...(typeof body.medications === 'string' ? { medications: body.medications.trim() } : {}),
      ...(typeof body.allergies === 'string' ? { allergies: body.allergies.trim() } : {}),
      ...(typeof body.intolerances === 'string' ? { intolerances: body.intolerances.trim() } : {}),
      ...(validDietPref ? { dietaryPreference: validDietPref } : {}),
      ...(validMealCount ? { preferredMealCount: validMealCount } : {}),
      ...(validHungerPeak ? { hungerPeakTime: validHungerPeak } : {}),
      ...(validConditions && validConditions.length > 0
        ? { healthConditions: validConditions }
        : {}),
      ...(typeof body.pregnantOrBreastfeeding === 'boolean'
        ? { pregnantOrBreastfeeding: body.pregnantOrBreastfeeding }
        : {}),
      ...(typeof body.bariatricHistory === 'boolean'
        ? { bariatricHistory: body.bariatricHistory }
        : {}),
      ...(typeof body.fluidRestriction === 'boolean'
        ? { fluidRestriction: body.fluidRestriction }
        : {}),
      ...(typeof body.hasFridge === 'boolean' ? { hasFridge: body.hasFridge } : {}),
      ...(typeof body.hasMicrowave === 'boolean' ? { hasMicrowave: body.hasMicrowave } : {}),
      ...(typeof body.budgetPriority === 'boolean' ? { budgetPriority: body.budgetPriority } : {}),
      ...(typeof body.keepFoods === 'string' ? { keepFoods: body.keepFoods.trim() } : {}),
      ...(typeof body.avoidFoods === 'string' ? { avoidFoods: body.avoidFoods.trim() } : {})
    };

    const sanity = evaluateDataSanityLock({
      memberName: nextInput.memberName,
      whatsapp: nextInput.whatsapp,
      age: nextInput.age,
      heightCm: nextInput.heightCm,
      weightKg: nextInput.weightKg,
      targetWeightKg: nextInput.targetWeightKg,
      waterIntakeLiters: nextInput.waterIntakeLiters,
      exerciseMinutesPerWeek: nextInput.exerciseMinutesPerWeek,
      previousWeightKg: nextInput.reassessmentFeedback?.previousWeightKg
    });

    const evaluation = runEmagreSlimEngineV06(nextInput);
    if (sanity.blocked && !evaluation.emergencyRedirect) {
      evaluation.eligibilityStatus = 'awaiting_review';
      evaluation.requiresReview = true;
      evaluation.prescriptionBlocked = true;
      evaluation.prescription = null;
      evaluation.blockedMessage = UNUSUAL_DATA_LOCK_MESSAGE;
      evaluation.triggers = [
        {
          group: 'Conferência de Dados Incomuns',
          reason: sanity.reasons.join(' · ')
        },
        ...evaluation.triggers
      ];
    }

    target.memberName = nextInput.memberName;
    target.email = nextInput.email;
    target.input = nextInput;
    target.engineResult = evaluation;
    target.unusualDataFlags = sanity.blocked ? sanity.reasons : undefined;
    target.editedByAdminAt = new Date().toISOString();
    // Limpa marcação de WhatsApp anterior porque a dieta foi recalculada (nova versão pronta para enviar!)
    target.dietWhatsappSentAt = undefined;

    const releaseIfEligible = body.releaseIfEligible !== false;
    const resendPlanEmail = body.resendPlanEmail !== false;
    if (evaluation.emergencyRedirect) {
      target.status = 'emergency_redirect';
    } else if (evaluation.requiresReview || !releaseIfEligible) {
      target.status = 'awaiting_review';
    } else {
      target.status = 'completed';
    }

    const baseUrl = resolvePublicBaseUrl(req);
    if (target.status === 'completed' && resendPlanEmail) {
      await enqueueIdempotentEmail(state, {
        idempotencyKey: `${target.id}:plan_delivered_after_edit:${Date.now()}`,
        recipientEmail: target.email,
        memberName: target.memberName,
        templateKey: 'plan_delivered',
        assessmentNumber: target.assessmentNumber,
        extraHtml: buildPlanDeliveredEmailHtml(target, baseUrl)
      });
    }

    await saveStore(state);
    res.json({
      ok: true,
      record: target,
      state: {
        ...state,
        leads: buildSyncedLeads(state, baseUrl)
      }
    });
  });

  app.post('/api/assessments/:id/clarify', requireAdmin, async (req, res) => {
    const parsed = ClarificationInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Pergunta inválida.' });
      return;
    }

    const state = await loadStore();
    const target = state.assessments.find(a => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }

    const clarification = {
      id: `CLR-${Date.now()}`,
      question: parsed.data.question,
      sentAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    };
    target.clarifications.push(clarification);
    target.status = 'awaiting_member_clarification';

    await enqueueIdempotentEmail(state, {
      idempotencyKey: `${target.id}:clarification:${clarification.id}`,
      recipientEmail: target.email,
      memberName: target.memberName,
      templateKey: 'clarification_request',
      assessmentNumber: target.assessmentNumber
    });

    await saveStore(state);
    res.json({ record: target, state });
  });

  app.post('/api/assessments/:id/approve', requireAdmin, async (req, res) => {
    const parsed = ManualApprovalInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || 'Dados de aprovação inválidos.' });
      return;
    }

    const state = await loadStore();
    const target = state.assessments.find(a => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }

    if (target.engineResult.emergencyRedirect) {
      res.status(409).json({
        error:
          'Bloqueio clínico: caso marcado como urgência médica não pode ser liberado pelo fluxo nutricional.'
      });
      return;
    }

    const {
      reviewedByCrn,
      targetKcal,
      proteinG,
      waterTargetMl,
      manualPlanText,
      nutritionistClinicalNote
    } = parsed.data;
    const weight = Number(target.input.weightKg || 75);

    target.status = 'completed';
    target.engineResult = {
      ...target.engineResult,
      eligibilityStatus: 'manual_approved_released',
      requiresReview: false,
      prescriptionBlocked: false,
      reviewedBy: 'Nutricionista Responsável EmagreSLIM',
      reviewedByCrn,
      reviewedAt: new Date().toLocaleString('pt-BR'),
      nutritionistClinicalNote,
      prescription: {
        scientificReferences: [
          `Avaliação Clínica Individualizada — Equipe Clínica EmagreSLIM (${reviewedByCrn})`,
          'Composição & Medidas Caseiras: TACO 4ª ed. (NEPA/Unicamp) + IBGE POF 2008-2009'
        ],
        equationUsed: `Prescrição Clínica Individualizada (${reviewedByCrn})`,
        targetKcal,
        macros: {
          proteinG,
          proteinPerKg: Number((proteinG / weight).toFixed(1)),
          carbsG: Math.max(0, Math.round((targetKcal - proteinG * 4 - targetKcal * 0.27) / 4)),
          fatG: Math.round((targetKcal * 0.27) / 9)
        },
        waterTargetMl,
        waterNote: 'Volume hídrico validado individualmente após análise clínica.',
        manualPlanText,
        substitutions: [
          {
            group: 'Orientações de Substituição Validada',
            original: 'Trocas equivalentes validadas em revisão individual pelo nutricionista.',
            equivalents: [
              'Mantenha porções e horários pactuados para controle glicêmico e saciedade.',
              'Dúvidas sobre substituições específicas: responda diretamente ao e-mail de entrega.'
            ]
          }
        ]
      }
    };

    const baseUrl = resolvePublicBaseUrl(req);
    await enqueueIdempotentEmail(state, {
      idempotencyKey: `${target.id}:plan_delivered_manual`,
      recipientEmail: target.email,
      memberName: target.memberName,
      templateKey: 'plan_delivered',
      assessmentNumber: target.assessmentNumber,
      extraHtml: buildPlanDeliveredEmailHtml(target, baseUrl)
    });

    await saveStore(state);
    res.json({ record: target, state });
  });

  app.post('/api/assessments/:id/pan-confirm', async (req, res) => {
    const state = await loadStore();
    const target = state.assessments.find(a => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }
    target.panConfirmedByMember = true;
    target.memberPanFeedback =
      typeof req.body?.feedback === 'string' ? req.body.feedback.trim() : '';
    await saveStore(state);
    res.json({ record: target });
  });

  app.post('/api/assessments/:id/checkins', async (req, res) => {
    const parsed = CheckinInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Check-in inválido.' });
      return;
    }
    const state = await loadStore();
    const target = state.assessments.find(a => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Avaliação não encontrada.' });
      return;
    }
    target.checkins.unshift({
      id: `CHK-${Date.now()}`,
      date: new Date().toLocaleDateString('pt-BR'),
      weightKg: parsed.data.weightKg,
      hungerScore: parsed.data.hungerScore,
      adherenceNote: parsed.data.adherenceNote
    });
    await saveStore(state);
    res.json({ record: target });
  });

  app.post('/api/reset-demo', requireAdmin, async (_req, res) => {
    const fresh = createInitialState();
    await saveStore(fresh);
    res.json(fresh);
  });

  // =========================================================================
  // ÁREA DO CLIENTE — Autenticação por Código de 6 dígitos (OTP por e-mail)
  // =========================================================================
  app.post('/api/admin/test-smtp', requireAdmin, async (req, res) => {
    const smtp = getSmtpConfig();
    const maskEmail = (email: string) => {
      const parts = email.split('@');
      if (parts.length !== 2) return email ? `${email.slice(0, 2)}***` : '(vazio)';
      const local = parts[0];
      const visible = local.length <= 3 ? local.slice(0, 1) : local.slice(0, 3);
      return `${visible}***@${parts[1]}`;
    };

    const diagnostics = {
      configured: smtp.configured,
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      userMasked: maskEmail(smtp.user),
      from: smtp.from || '(vazio)',
      passLength: smtp.pass.length
    };

    if (!smtp.configured) {
      res.json({
        ok: false,
        diagnostics,
        error: 'SMTP_USER ou SMTP_PASS não configurados no ambiente da Vercel (Production).'
      });
      return;
    }

    const testTo = typeof req.body?.to === 'string' && req.body.to.includes('@') ? req.body.to.trim() : '';

    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: { user: smtp.user, pass: smtp.pass },
        connectionTimeout: 6000,
        greetingTimeout: 6000,
        socketTimeout: 8000
      });

      await transporter.verify();

      if (testTo) {
        await transporter.sendMail({
          from: smtp.from,
          to: testTo,
          replyTo: smtp.user,
          subject: 'EmagreSLIM — Teste de Conexão SMTP Confirmado',
          html: `<p style="font-family: Arial, sans-serif;">Conexão SMTP Hostinger validada com sucesso a partir da Vercel (${escapeHtml(smtp.host)}:${smtp.port}).</p>`
        });
      }

      res.json({
        ok: true,
        diagnostics,
        message: testTo
          ? `Conexão SMTP OK e e-mail de teste enviado para ${testTo}!`
          : 'Autenticação SMTP Hostinger validada com sucesso!'
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido no SMTP';
      res.json({
        ok: false,
        diagnostics,
        error: msg
      });
    }
  });

  app.post('/api/client/request-code', async (req, res) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const emailNorm = rawEmail.toLowerCase();
      if (!emailNorm || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
        res.status(400).json({ error: 'Informe um e-mail válido para receber seu código de acesso.' });
        return;
      }

      const state = await loadStore();
      if (!state.clientOtpCodes) state.clientOtpCodes = {};

      const syncedLeads = buildSyncedLeads(state);
      const matchedLead = syncedLeads.find(l => l.email.trim().toLowerCase() === emailNorm);
      const matchedAssessment = state.assessments.find(a => a.email.trim().toLowerCase() === emailNorm);
      const matchedDraft = Object.values(state.drafts || {}).find(
        d => d.email.trim().toLowerCase() === emailNorm
      );
      const matchedAffiliate = state.affiliates?.[emailNorm];

      const hasAccount = Boolean(matchedLead || matchedAssessment || matchedDraft || matchedAffiliate);
      const genericMsg =
        'Se este e-mail possuir avaliação, plano ou cadastro de parceiro no EmagreSLIM, enviamos um código de 6 dígitos para sua caixa de entrada.';

      if (!hasAccount) {
        res.json({ ok: true, message: genericMsg });
        return;
      }

      const existingOtp = state.clientOtpCodes[emailNorm];
      if (existingOtp && Date.now() - existingOtp.sentAt < 30_000) {
        res.status(429).json({
          error: 'Aguarde 30 segundos antes de solicitar um novo código.'
        });
        return;
      }

      const code = String(crypto.randomInt(100000, 1000000));
      state.clientOtpCodes[emailNorm] = {
        codeHash: hashClientOtp(emailNorm, code),
        expiresAt: Date.now() + 15 * 60 * 1000,
        attempts: 0,
        sentAt: Date.now()
      };

      const memberName =
        matchedAssessment?.memberName ||
        matchedDraft?.memberName ||
        matchedLead?.memberName ||
        matchedAffiliate?.memberName ||
        'Membro';

      const otpHtml = `
        <div style="margin: 20px 0; padding: 20px; background: #F9F8F4; border: 1px solid #d6d3d1; border-radius: 10px; text-align: center;">
          <p style="font-size: 12px; color: #57534e; margin: 0 0 8px 0; text-transform: uppercase; letter-spacing: 1px;">
            Código de Acesso (válido por 15 minutos)
          </p>
          <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #03422A; margin: 0; font-family: monospace;">
            ${escapeHtml(code)}
          </p>
        </div>
      `;

      const outboxItem = await enqueueIdempotentEmail(state, {
        idempotencyKey: `client_otp:${emailNorm}:${Date.now()}`,
        recipientEmail: emailNorm,
        memberName,
        templateKey: 'client_access_code',
        extraHtml: otpHtml
      });

      await saveStore(state);

      if (outboxItem && outboxItem.deliveryStatus === 'failed') {
        res.status(503).json({
          error:
            'Nosso servidor de e-mail está temporariamente indisponível para entregar o código. Tente novamente em instantes ou fale com o suporte.'
        });
        return;
      }

      const isDevNoEmail = !isEmailProviderConfigured() && process.env.NODE_ENV !== 'production';
      res.json({
        ok: true,
        message: genericMsg,
        ...(isDevNoEmail ? { devPreviewCode: code } : {})
      });
    } catch (err) {
      console.error('Error in /api/client/request-code:', err);
      res.status(500).json({
        error: 'Não foi possível gerar seu código de acesso agora. Tente novamente em instantes.'
      });
    }
  });

  app.post('/api/client/verify-code', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const emailNorm = rawEmail.toLowerCase();
    const code = typeof req.body?.code === 'string' ? req.body.code.replace(/\D/g, '').trim() : '';

    if (!emailNorm || code.length !== 6) {
      res.status(400).json({ error: 'Informe seu e-mail e o código de 6 dígitos recebido.' });
      return;
    }

    const state = await loadStore();
    const record = state.clientOtpCodes?.[emailNorm];
    if (!record) {
      res.status(401).json({ error: 'Código inválido ou expirado. Solicite um novo código.' });
      return;
    }

    if (Date.now() > record.expiresAt) {
      delete state.clientOtpCodes![emailNorm];
      await saveStore(state);
      res.status(401).json({ error: 'Código expirado. Solicite um novo código por e-mail.' });
      return;
    }

    if (record.attempts >= 5) {
      delete state.clientOtpCodes![emailNorm];
      await saveStore(state);
      res
        .status(429)
        .json({ error: 'Muitas tentativas incorretas. Solicite um novo código por e-mail.' });
      return;
    }

    const candidateHash = hashClientOtp(emailNorm, code);
    const valid =
      candidateHash.length === record.codeHash.length &&
      crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(record.codeHash));

    if (!valid) {
      record.attempts += 1;
      await saveStore(state);
      res.status(401).json({ error: 'Código incorreto. Verifique o número enviado para seu e-mail.' });
      return;
    }

    delete state.clientOtpCodes![emailNorm];
    await saveStore(state);

    const token = signClientToken(emailNorm);
    res.json({ ok: true, token, email: emailNorm });
  });

  app.get('/api/client/portal', async (req, res) => {
    const verifiedEmail = verifyClientToken(extractBearerToken(req));
    if (!verifiedEmail) {
      res.status(401).json({ error: 'Sessão expirada. Entre novamente com seu e-mail na Área do Cliente.' });
      return;
    }

    const state = await loadStore();
    let storeDirty = refreshMaturedCommissions(state);

    const syncedLeads = buildSyncedLeads(state);
    const latestLead = syncedLeads.find(l => l.email.trim().toLowerCase() === verifiedEmail) || null;
    const assessments = (state.assessments || [])
      .filter(a => a.email.trim().toLowerCase() === verifiedEmail)
      .sort((a, b) => b.assessmentNumber - a.assessmentNumber);

    const submittedOrderIds = new Set(assessments.map(a => a.orderId));
    const approvedDrafts = Object.values(state.drafts || {}).filter(
      d => d.email.trim().toLowerCase() === verifiedEmail && d.paymentStatus === 'approved'
    );
    const pendingDrafts = approvedDrafts
      .filter(d => !submittedOrderIds.has(d.orderId))
      .map(d => ({
        orderId: d.orderId,
        resumeToken: signOrderResumeToken(d.orderId),
        includeChaFit21D: Boolean(d.includeChaFit21D),
        totalAmountBrl: d.totalAmountBrl ?? PLAN_PRICE_BRL,
        currentPaidStep: d.currentPaidStep || 1,
        paidStepLabel: d.paidStepLabel || '',
        updatedAt: d.updatedAt,
        formData: hydrateDraftFormDataFromStore(state, d)
      }));

    const hasChaFit21D =
      assessments.some(a => Boolean(a.includeChaFit21D)) ||
      approvedDrafts.some(d => Boolean(d.includeChaFit21D));

    const existingAffiliate = state.affiliates?.[verifiedEmail];
    const memberName =
      assessments[0]?.memberName ||
      pendingDrafts[0]?.formData?.memberName ||
      latestLead?.memberName ||
      existingAffiliate?.memberName ||
      'Membro EmagreSLIM';

    const hasApprovedPurchase = assessments.length > 0 || approvedDrafts.length > 0;
    let affiliatePayload: {
      profile: AffiliateProfile;
      referralLink: string;
      balances: {
        pendingHoldBrl: number;
        availableBrl: number;
        requestedBrl: number;
        paidBrl: number;
        cancelledBrl: number;
      };
      commissions: AffiliateCommission[];
      payoutRequests: AffiliatePayoutRequest[];
    } | null = null;

    if (hasApprovedPurchase || Boolean(existingAffiliate)) {
      const existed = Boolean(existingAffiliate);
      const profile = ensureAffiliateProfile(state, verifiedEmail, memberName);
      if (!existed) storeDirty = true;

      const commissions = (state.commissions || []).filter(
        c => c.affiliateEmail.trim().toLowerCase() === verifiedEmail
      );
      const payoutRequests = (state.payoutRequests || []).filter(
        p => p.affiliateEmail.trim().toLowerCase() === verifiedEmail
      );
      const sumBy = (status: AffiliateCommission['status']) =>
        Number(
          commissions
            .filter(c => c.status === status)
            .reduce((acc, item) => acc + item.commissionBrl, 0)
            .toFixed(2)
        );

      affiliatePayload = {
        profile,
        referralLink: `${resolvePublicBaseUrl(req)}/?ref=${profile.referralCode}`,
        balances: {
          pendingHoldBrl: sumBy('pending_hold'),
          availableBrl: sumBy('available'),
          requestedBrl: sumBy('requested'),
          paidBrl: sumBy('paid'),
          cancelledBrl: sumBy('cancelled_refund')
        },
        commissions,
        payoutRequests
      };
    }

    // Garantia de 7 dias (CDC): pedidos aprovados nos últimos 7 dias sem reembolso ativo
    const refundRequests = (state.refundRequests || []).filter(
      r => r.email.trim().toLowerCase() === verifiedEmail
    );
    const activeRefundOrders = new Set(
      refundRequests.filter(r => r.status !== 'rejected').map(r => r.orderId)
    );
    const orderMap = new Map<
      string,
      { orderId: string; assessmentId?: string; purchasedAt: string; amountBrl: number }
    >();
    for (const d of approvedDrafts) {
      orderMap.set(d.orderId, {
        orderId: d.orderId,
        purchasedAt: d.paidAt || d.updatedAt,
        amountBrl: d.totalAmountBrl ?? computeOrderTotalBrl(Boolean(d.includeChaFit21D))
      });
    }
    for (const a of assessments) {
      if (!orderMap.has(a.orderId)) {
        orderMap.set(a.orderId, {
          orderId: a.orderId,
          assessmentId: a.id,
          purchasedAt: a.submittedAt,
          amountBrl: a.totalAmountBrl ?? computeOrderTotalBrl(Boolean(a.includeChaFit21D))
        });
      } else {
        orderMap.get(a.orderId)!.assessmentId = a.id;
      }
    }

    const nowMs = Date.now();
    const eligibleRefundOrders = Array.from(orderMap.values())
      .map(item => {
        const boughtMs = Date.parse(item.purchasedAt);
        const expiresMs = Number.isFinite(boughtMs)
          ? boughtMs + REFUND_GUARANTEE_DAYS * 86400 * 1000
          : 0;
        const daysLeft = Math.max(0, Math.ceil((expiresMs - nowMs) / 86400_000));
        return {
          ...item,
          expiresAt: expiresMs ? new Date(expiresMs).toISOString() : '',
          daysLeft,
          withinWindow: expiresMs > nowMs,
          alreadyRequested: activeRefundOrders.has(item.orderId)
        };
      })
      .filter(item => item.amountBrl > 0 && item.withinWindow && !item.alreadyRequested);

    if (storeDirty) {
      await saveStore(state);
    }

    res.json({
      email: verifiedEmail,
      memberName,
      latestLead,
      assessments,
      pendingDrafts,
      hasChaFit21D,
      affiliate: affiliatePayload,
      refundRequests,
      eligibleRefundOrders
    });
  });

  // =========================================================================
  // AFILIADOS (50% COMISSÃO · 10 DIAS CARÊNCIA · SAQUE PIX SEM VALOR MÍNIMO)
  // =========================================================================
  app.post('/api/client/affiliate/payout-info', async (req, res) => {
    const verifiedEmail = verifyClientToken(extractBearerToken(req));
    if (!verifiedEmail) {
      res.status(401).json({ error: 'Sessão expirada. Entre novamente na Área do Cliente.' });
      return;
    }

    const pixKeyType = req.body?.pixKeyType as PixKeyType;
    const pixKey = typeof req.body?.pixKey === 'string' ? req.body.pixKey.trim() : '';
    const holderName = typeof req.body?.holderName === 'string' ? req.body.holderName.trim() : '';
    const holderCpf = typeof req.body?.holderCpf === 'string' ? req.body.holderCpf.trim() : '';

    if (!['cpf', 'email', 'telefone', 'aleatoria'].includes(pixKeyType)) {
      res.status(400).json({ error: 'Selecione um tipo de chave PIX válido.' });
      return;
    }
    if (pixKey.length < 4 || holderName.length < 3 || holderCpf.replace(/\D/g, '').length < 11) {
      res.status(400).json({
        error: 'Preencha corretamente a chave PIX, o nome completo do titular e o CPF (11 dígitos).'
      });
      return;
    }

    const state = await loadStore();
    const hasPurchase =
      (state.assessments || []).some(a => a.email.trim().toLowerCase() === verifiedEmail) ||
      Object.values(state.drafts || {}).some(
        d => d.email.trim().toLowerCase() === verifiedEmail && d.paymentStatus === 'approved'
      );

    if (!hasPurchase) {
      res.status(403).json({
        error: 'O painel de afiliados é liberado automaticamente após a aquisição do Plano EmagreSLIM.'
      });
      return;
    }

    const profile = ensureAffiliateProfile(state, verifiedEmail, holderName);
    profile.pixKeyType = pixKeyType;
    profile.pixKey = pixKey;
    profile.holderName = holderName;
    profile.holderCpf = holderCpf;
    profile.updatedAt = new Date().toISOString();

    await saveStore(state);
    res.json({ ok: true, profile });
  });

  app.post('/api/client/affiliate/withdraw', async (req, res) => {
    const verifiedEmail = verifyClientToken(extractBearerToken(req));
    if (!verifiedEmail) {
      res.status(401).json({ error: 'Sessão expirada. Entre novamente na Área do Cliente.' });
      return;
    }

    const state = await loadStore();
    refreshMaturedCommissions(state);

    const profile = state.affiliates?.[verifiedEmail];
    if (!profile) {
      res.status(403).json({ error: 'Perfil de afiliado não encontrado para esta conta.' });
      return;
    }

    if (!profile.pixKeyType || !profile.pixKey || !profile.holderName || !profile.holderCpf) {
      res.status(400).json({
        error: 'Cadastre seus dados de recebimento (chave PIX, titular e CPF) antes de solicitar o saque.'
      });
      return;
    }

    const availableCommissions = (state.commissions || []).filter(
      c => c.affiliateEmail.trim().toLowerCase() === verifiedEmail && c.status === 'available'
    );
    const totalBrl = Number(
      availableCommissions.reduce((acc, c) => acc + c.commissionBrl, 0).toFixed(2)
    );

    // Sem valor mínimo: qualquer saldo disponível > R$ 0,00 pode ser sacado
    if (availableCommissions.length === 0 || totalBrl <= 0) {
      res.status(400).json({
        error: 'Você ainda não possui comissões liberadas (após carência de 10 dias) para saque.'
      });
      return;
    }

    const payout: AffiliatePayoutRequest = {
      id: `PAY-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
      affiliateEmail: verifiedEmail,
      affiliateName: profile.memberName,
      referralCode: profile.referralCode,
      amountBrl: totalBrl,
      commissionIds: availableCommissions.map(c => c.id),
      pixKeyType: profile.pixKeyType,
      pixKey: profile.pixKey,
      holderName: profile.holderName,
      holderCpf: profile.holderCpf,
      status: 'requested',
      requestedAt: new Date().toISOString()
    };

    for (const c of availableCommissions) {
      c.status = 'requested';
      c.payoutRequestId = payout.id;
    }

    if (!state.payoutRequests) state.payoutRequests = [];
    state.payoutRequests.unshift(payout);

    await saveStore(state);
    res.json({ ok: true, payout });
  });

  // =========================================================================
  // GARANTIA DE 7 DIAS (CDC) — SOLICITAÇÃO DE REEMBOLSO PELO CLIENTE
  // =========================================================================
  app.post('/api/client/refund-request', async (req, res) => {
    const verifiedEmail = verifyClientToken(extractBearerToken(req));
    if (!verifiedEmail) {
      res.status(401).json({ error: 'Sessão expirada. Entre novamente na Área do Cliente.' });
      return;
    }

    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!orderId || reason.length < 5) {
      res.status(400).json({
        error: 'Informe o pedido e um breve motivo (mínimo 5 caracteres) para registrar sua solicitação.'
      });
      return;
    }

    const state = await loadStore();
    const draft = state.drafts?.[orderId];
    const assessment = (state.assessments || []).find(a => a.orderId === orderId);

    const ownerEmail = (draft?.email || assessment?.email || '').trim().toLowerCase();
    if (!ownerEmail || ownerEmail !== verifiedEmail) {
      res.status(403).json({ error: 'Pedido não pertence à conta autenticada.' });
      return;
    }

    const purchasedAtStr = draft?.paidAt || draft?.updatedAt || assessment?.submittedAt || '';
    const boughtMs = Date.parse(purchasedAtStr);
    if (!Number.isFinite(boughtMs) || Date.now() - boughtMs > REFUND_GUARANTEE_DAYS * 86400 * 1000) {
      res.status(400).json({
        error: 'O prazo legal de garantia de 7 dias corridos para este pedido já foi encerrado.'
      });
      return;
    }

    if (!state.refundRequests) state.refundRequests = [];
    const existing = state.refundRequests.find(
      r => r.orderId === orderId && r.status !== 'rejected'
    );
    if (existing) {
      res.status(409).json({ error: 'Já existe uma solicitação de reembolso registrada para este pedido.' });
      return;
    }

    const amountBrl =
      draft?.totalAmountBrl ??
      assessment?.totalAmountBrl ??
      computeOrderTotalBrl(Boolean(draft?.includeChaFit21D || assessment?.includeChaFit21D));

    const refundRecord: RefundRequestRecord = {
      id: `REF-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
      orderId,
      assessmentId: assessment?.id,
      memberName: assessment?.memberName || draft?.memberName || 'Cliente',
      email: verifiedEmail,
      amountBrl,
      reason: reason.slice(0, 400),
      status: 'requested',
      requestedAt: new Date().toISOString()
    };

    state.refundRequests.unshift(refundRecord);
    // Cancela imediatamente a comissão de afiliado vinculada ao pedido reembolsado
    cancelCommissionForOrder(
      state,
      orderId,
      'Solicitação de reembolso dentro da garantia legal de 7 dias (CDC)'
    );

    recordSanitizedGtmEvent(state, 'refund_requested_7d', {
      order_id: orderId,
      amount_brl: amountBrl
    });

    await saveStore(state);
    res.json({ ok: true, refundRequest: refundRecord });
  });

  // =========================================================================
  // BLOG EMAGRESLIM — PÚBLICO E CMS ADMIN
  // =========================================================================
  app.get('/api/blog', async (_req, res) => {
    const state = await loadStore();
    const posts = (state.blogPosts || [])
      .filter(p => p.status === 'published')
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
    res.json({ posts });
  });

  app.get('/api/blog/:slug', async (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const state = await loadStore();
    const post = (state.blogPosts || []).find(
      p => p.slug.toLowerCase() === slug && p.status === 'published'
    );
    if (!post) {
      res.status(404).json({ error: 'Artigo não encontrado.' });
      return;
    }
    res.json({ post });
  });

  app.get('/api/admin/blog', requireAdmin, async (_req, res) => {
    const state = await loadStore();
    const posts = [...(state.blogPosts || [])].sort((a, b) =>
      (b.updatedAt || b.publishedAt || '').localeCompare(a.updatedAt || a.publishedAt || '')
    );
    res.json({ posts });
  });

  app.post('/api/admin/blog', requireAdmin, async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const category =
      typeof req.body?.category === 'string' && req.body.category.trim()
        ? req.body.category.trim().slice(0, 48)
        : 'Nutrição na Prática';
    const excerpt = typeof req.body?.excerpt === 'string' ? req.body.excerpt.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const authorName =
      typeof req.body?.authorName === 'string' && req.body.authorName.trim()
        ? req.body.authorName.trim().slice(0, 60)
        : 'Equipe Clínica EmagreSLIM';
    const status: 'published' | 'draft' = req.body?.status === 'draft' ? 'draft' : 'published';
    const rawCover =
      typeof req.body?.coverImageUrl === 'string' ? req.body.coverImageUrl.trim() : '';

    if (title.length < 3 || content.length < 20) {
      res.status(400).json({
        error: 'Informe um título (mínimo 3 caracteres) e o conteúdo do artigo (mínimo 20 caracteres).'
      });
      return;
    }

    let coverImageUrl: string | undefined;
    if (rawCover) {
      const isSafeUrl =
        rawCover.startsWith('https://') ||
        rawCover.startsWith('http://') ||
        rawCover.startsWith('/') ||
        /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(rawCover);
      if (!isSafeUrl) {
        res.status(400).json({
          error: 'Formato de imagem inválido. Envie JPG, PNG ou WebP, ou uma URL HTTPS válida.'
        });
        return;
      }
      if (rawCover.length > 650_000) {
        res.status(400).json({
          error: 'A imagem de capa excede o limite recomendado. Tente uma imagem menor.'
        });
        return;
      }
      coverImageUrl = rawCover;
    }

    const state = await loadStore();
    if (!state.blogPosts) state.blogPosts = [];
    const nowIso = new Date().toISOString();
    const resolvedExcerpt =
      excerpt || content.replace(/\s+/g, ' ').slice(0, 175) + (content.length > 175 ? '...' : '');

    if (id) {
      const idx = state.blogPosts.findIndex(p => p.id === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Artigo não encontrado para edição.' });
        return;
      }
      const prev = state.blogPosts[idx];
      const updated: BlogPost = {
        ...prev,
        title,
        category,
        excerpt: resolvedExcerpt,
        content,
        coverImageUrl,
        authorName,
        status,
        updatedAt: nowIso
      };
      state.blogPosts[idx] = updated;

      let newsletterSummary:
        | { sentCount: number; failedCount: number; skippedUnsubscribedCount: number; mode: string }
        | undefined;
      if (status === 'published' && req.body?.sendToSubscribers === true) {
        const baseUrl = resolvePublicBaseUrl(req);
        const blast = await sendBrandedNewsletterBatch(state, baseUrl, {
          type: 'blog_post',
          subject: `Novo no Blog EmagreSLIM: ${updated.title}`,
          headline: updated.title,
          eyebrow: `Blog EmagreSLIM · ${updated.category}`,
          bodyText: `Olá {{nome}},\n\nAcabamos de publicar um novo conteúdo prático no Blog EmagreSLIM para ajudar na sua rotina:\n\n${updated.excerpt}`,
          coverImageUrl: updated.coverImageUrl,
          ctaLabel: 'Ler artigo completo no Blog',
          ctaUrl: `/blog/${encodeURIComponent(updated.slug)}`,
          audience: 'all',
          blogPostId: updated.id,
          blogSlug: updated.slug
        });
        updated.newsletterSentAt = new Date().toISOString();
        newsletterSummary = {
          sentCount: blast.sentCount,
          failedCount: blast.failedCount,
          skippedUnsubscribedCount: blast.skippedUnsubscribedCount,
          mode: blast.mode
        };
      }

      await saveStore(state);
      res.json({
        ok: true,
        post: updated,
        blogPosts: state.blogPosts,
        marketingCampaigns: state.marketingCampaigns || [],
        newsletterSummary
      });
      return;
    }

    let slug = slugifyBlogTitle(title);
    if (state.blogPosts.some(p => p.slug === slug)) {
      slug = `${slug}-${Math.floor(100 + Math.random() * 899)}`;
    }

    const created: BlogPost = {
      id: `POST-${Date.now()}`,
      slug,
      title,
      category,
      excerpt: resolvedExcerpt,
      content,
      coverImageUrl,
      authorName,
      status,
      publishedAt: nowIso,
      updatedAt: nowIso
    };
    state.blogPosts.unshift(created);

    let newsletterSummary:
      | { sentCount: number; failedCount: number; skippedUnsubscribedCount: number; mode: string }
      | undefined;
    if (status === 'published' && req.body?.sendToSubscribers === true) {
      const baseUrl = resolvePublicBaseUrl(req);
      const blast = await sendBrandedNewsletterBatch(state, baseUrl, {
        type: 'blog_post',
        subject: `Novo no Blog EmagreSLIM: ${created.title}`,
        headline: created.title,
        eyebrow: `Blog EmagreSLIM · ${created.category}`,
        bodyText: `Olá {{nome}},\n\nAcabamos de publicar um novo artigo no Blog EmagreSLIM para te apoiar no emagrecimento saudável:\n\n${created.excerpt}`,
        coverImageUrl: created.coverImageUrl,
        ctaLabel: 'Ler artigo completo no Blog',
        ctaUrl: `/blog/${encodeURIComponent(created.slug)}`,
        audience: 'all',
        blogPostId: created.id,
        blogSlug: created.slug
      });
      created.newsletterSentAt = new Date().toISOString();
      newsletterSummary = {
        sentCount: blast.sentCount,
        failedCount: blast.failedCount,
        skippedUnsubscribedCount: blast.skippedUnsubscribedCount,
        mode: blast.mode
      };
    }

    await saveStore(state);
    res.json({
      ok: true,
      post: created,
      blogPosts: state.blogPosts,
      marketingCampaigns: state.marketingCampaigns || [],
      newsletterSummary
    });
  });

  app.post('/api/admin/blog/:id/notify', requireAdmin, async (req, res) => {
    try {
      const postId = String(req.params.id || '').trim();
      const state = await loadStore();
      const post = (state.blogPosts || []).find(p => p.id === postId);
      if (!post) {
        res.status(404).json({ error: 'Artigo não encontrado.' });
        return;
      }
      if (post.status !== 'published') {
        res.status(400).json({ error: 'Publique o artigo antes de disparar por e-mail.' });
        return;
      }
      const audienceRaw = String(req.body?.audience || 'all');
      const audience: MarketingAudience =
        audienceRaw === 'leads_only' ||
        audienceRaw === 'paid_only' ||
        audienceRaw === 'quiz_incomplete'
          ? audienceRaw
          : 'all';
      const baseUrl = resolvePublicBaseUrl(req);
      const blast = await sendBrandedNewsletterBatch(state, baseUrl, {
        type: 'blog_post',
        subject: `Novo no Blog EmagreSLIM: ${post.title}`,
        headline: post.title,
        eyebrow: `Blog EmagreSLIM · ${post.category}`,
        bodyText: `Olá {{nome}},\n\nSeparamos um conteúdo novo do Blog EmagreSLIM para você:\n\n${post.excerpt}`,
        coverImageUrl: post.coverImageUrl,
        ctaLabel: 'Ler artigo completo no Blog',
        ctaUrl: `/blog/${encodeURIComponent(post.slug)}`,
        audience,
        blogPostId: post.id,
        blogSlug: post.slug
      });
      post.newsletterSentAt = new Date().toISOString();
      await saveStore(state);
      res.json({
        ok: true,
        sentCount: blast.sentCount,
        failedCount: blast.failedCount,
        skippedUnsubscribedCount: blast.skippedUnsubscribedCount,
        mode: blast.mode,
        campaign: blast.campaign,
        blogPosts: state.blogPosts,
        marketingCampaigns: state.marketingCampaigns || []
      });
    } catch (err) {
      console.error('Blog notify error:', err);
      res.status(500).json({ error: 'Erro interno ao disparar artigo por e-mail.' });
    }
  });

  app.delete('/api/admin/blog/:id', requireAdmin, async (req, res) => {
    const state = await loadStore();
    const prevLen = (state.blogPosts || []).length;
    state.blogPosts = (state.blogPosts || []).filter(p => p.id !== req.params.id);
    if (state.blogPosts.length === prevLen) {
      res.status(404).json({ error: 'Artigo não encontrado.' });
      return;
    }
    await saveStore(state);
    res.json({ ok: true, blogPosts: state.blogPosts });
  });

  // =========================================================================
  // E-MAIL MARKETING, NEWSLETTER E CANCELAMENTO EM 1 CLIQUE (LGPD)
  // =========================================================================
  app.get('/api/newsletter/unsubscribe', async (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const token = String(req.query.token || '').trim();
    const baseUrl = resolvePublicBaseUrl(req);

    if (!verifyUnsubscribeToken(email, token)) {
      res.status(400).type('html').send(
        renderNewsletterPreferencePageHtml({
          title: 'Link de cancelamento inválido',
          message:
            'Não foi possível validar sua solicitação. Use o link "Cancelar recebimento" no rodapé de um e-mail oficial do EmagreSLIM.',
          baseUrl
        })
      );
      return;
    }

    const state = await loadStore();
    if (!state.unsubscribedEmails) state.unsubscribedEmails = [];
    if (!state.unsubscribedEmails.includes(email)) {
      state.unsubscribedEmails.push(email);
      await saveStore(state);
    }

    res.status(200).type('html').send(
      renderNewsletterPreferencePageHtml({
        title: 'Recebimento cancelado com sucesso',
        message: `O e-mail ${email} foi removido da nossa lista de campanhas e avisos do Blog EmagreSLIM. Seus acessos à Área do Cliente e PDFs contratados continuam funcionando normalmente.`,
        actionLabel: 'Mudei de ideia — voltar a receber e-mails',
        actionUrl: buildResubscribeUrl(baseUrl, email),
        baseUrl
      })
    );
  });

  app.get('/api/newsletter/resubscribe', async (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const token = String(req.query.token || '').trim();
    const baseUrl = resolvePublicBaseUrl(req);

    if (!verifyUnsubscribeToken(email, token)) {
      res.status(400).type('html').send(
        renderNewsletterPreferencePageHtml({
          title: 'Link inválido',
          message: 'Não foi possível validar sua solicitação de reativação.',
          baseUrl
        })
      );
      return;
    }

    const state = await loadStore();
    state.unsubscribedEmails = (state.unsubscribedEmails || []).filter(
      e => e.trim().toLowerCase() !== email
    );
    await saveStore(state);

    res.status(200).type('html').send(
      renderNewsletterPreferencePageHtml({
        title: 'Inscrição reativada!',
        message: `O e-mail ${email} voltou a receber novidades, dicas nutricionais e novos artigos do Blog EmagreSLIM.`,
        baseUrl
      })
    );
  });

  app.post('/api/admin/marketing/send', requireAdmin, async (req, res) => {
    try {
      const body = req.body || {};
      const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
      const bodyText = typeof body.bodyText === 'string' ? body.bodyText.trim() : '';
      const ctaLabel = typeof body.ctaLabel === 'string' ? body.ctaLabel.trim().slice(0, 60) : '';
      const ctaUrl = typeof body.ctaUrl === 'string' ? body.ctaUrl.trim() : '';
      const testEmail = typeof body.testEmail === 'string' ? body.testEmail.trim().toLowerCase() : '';
      const audienceRaw = String(body.audience || 'all');
      const audience: MarketingAudience =
        audienceRaw === 'leads_only' ||
        audienceRaw === 'paid_only' ||
        audienceRaw === 'quiz_incomplete'
          ? audienceRaw
          : 'all';

      if (subject.length < 3) {
        res.status(400).json({ error: 'Informe um assunto com pelo menos 3 caracteres.' });
        return;
      }
      if (bodyText.length < 10) {
        res.status(400).json({ error: 'Escreva a mensagem do e-mail (mínimo 10 caracteres).' });
        return;
      }
      if (testEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
        res.status(400).json({ error: 'Informe um e-mail de teste válido.' });
        return;
      }

      const state = await loadStore();
      const baseUrl = resolvePublicBaseUrl(req);
      const result = await sendBrandedNewsletterBatch(state, baseUrl, {
        type: 'campaign',
        subject,
        headline: subject,
        eyebrow: 'EmagreSLIM · Nutrição na Prática',
        bodyText,
        ctaLabel: ctaLabel || undefined,
        ctaUrl: ctaUrl || undefined,
        audience,
        testEmail: testEmail || undefined
      });

      if (!testEmail) {
        await saveStore(state);
      }

      res.json({
        ok: true,
        isTest: Boolean(testEmail),
        sentCount: result.sentCount,
        failedCount: result.failedCount,
        skippedUnsubscribedCount: result.skippedUnsubscribedCount,
        mode: result.mode,
        errorDetail: result.errorDetail,
        campaign: result.campaign,
        marketingCampaigns: state.marketingCampaigns || [],
        unsubscribedEmails: state.unsubscribedEmails || []
      });
    } catch (err) {
      console.error('Admin marketing send error:', err);
      res.status(500).json({ error: 'Erro interno ao enviar campanha de e-mail.' });
    }
  });

  // =========================================================================
  // CUPONS DE DESCONTO — VALIDAÇÃO PÚBLICA E CRUD ADMIN
  // =========================================================================
  app.post('/api/coupons/validate', async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const includeChaFit21D = req.body?.includeChaFit21D === true;
    const state = await loadStore();
    const result = validateCouponCode(state, code, includeChaFit21D);
    if (!result.valid || !result.coupon) {
      res.status(200).json({
        valid: false,
        baseTotalBrl: result.baseTotalBrl,
        discountAmountBrl: 0,
        finalTotalBrl: result.baseTotalBrl,
        error: result.reason || 'Cupom inválido.'
      });
      return;
    }

    res.json({
      valid: true,
      code: result.coupon.code,
      discountType: result.coupon.discountType,
      discountValue: result.coupon.discountValue,
      description: result.coupon.description || '',
      baseTotalBrl: result.baseTotalBrl,
      discountAmountBrl: result.discountAmountBrl,
      finalTotalBrl: result.finalTotalBrl
    });
  });

  app.post('/api/admin/coupons', requireAdmin, async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const code =
      typeof req.body?.code === 'string'
        ? req.body.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
        : '';
    const discountType: 'percent' | 'fixed' = req.body?.discountType === 'fixed' ? 'fixed' : 'percent';
    const discountValue = Number(req.body?.discountValue);
    const active = req.body?.active !== false;
    const maxUses =
      req.body?.maxUses !== undefined && req.body?.maxUses !== '' && req.body?.maxUses !== null
        ? Math.max(1, Math.round(Number(req.body.maxUses)))
        : undefined;
    const expiresAt =
      typeof req.body?.expiresAt === 'string' && req.body.expiresAt.trim()
        ? req.body.expiresAt.trim()
        : undefined;
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 140) : '';

    if (code.length < 3 || code.length > 24) {
      res.status(400).json({ error: 'O código do cupom deve ter entre 3 e 24 caracteres (letras/números).' });
      return;
    }
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      res.status(400).json({ error: 'Informe um valor de desconto válido.' });
      return;
    }
    if (discountType === 'percent' && discountValue > 90) {
      res.status(400).json({ error: 'Desconto percentual máximo permitido é 90%.' });
      return;
    }
    if (discountType === 'fixed' && discountValue > 90) {
      res.status(400).json({ error: 'Desconto fixo máximo permitido é R$ 90,00.' });
      return;
    }

    const state = await loadStore();
    if (!state.coupons) state.coupons = [];

    if (id) {
      const idx = state.coupons.findIndex(c => c.id === id);
      if (idx < 0) {
        res.status(404).json({ error: 'Cupom não encontrado.' });
        return;
      }
      const duplicate = state.coupons.find(c => c.id !== id && c.code.toUpperCase() === code);
      if (duplicate) {
        res.status(409).json({ error: 'Já existe outro cupom com este código.' });
        return;
      }
      const updated: CouponRecord = {
        ...state.coupons[idx],
        code,
        discountType,
        discountValue: Number(discountValue.toFixed(2)),
        active,
        maxUses,
        expiresAt,
        description
      };
      state.coupons[idx] = updated;
      await saveStore(state);
      res.json({ ok: true, coupon: updated, coupons: state.coupons });
      return;
    }

    if (state.coupons.some(c => c.code.toUpperCase() === code)) {
      res.status(409).json({ error: 'Já existe um cupom com este código.' });
      return;
    }

    const created: CouponRecord = {
      id: `CPN-${Date.now()}`,
      code,
      discountType,
      discountValue: Number(discountValue.toFixed(2)),
      active,
      maxUses,
      usesCount: 0,
      expiresAt,
      description,
      createdAt: new Date().toISOString()
    };
    state.coupons.unshift(created);
    await saveStore(state);
    res.json({ ok: true, coupon: created, coupons: state.coupons });
  });

  app.delete('/api/admin/coupons/:id', requireAdmin, async (req, res) => {
    const state = await loadStore();
    const prevLen = (state.coupons || []).length;
    state.coupons = (state.coupons || []).filter(c => c.id !== req.params.id);
    if (state.coupons.length === prevLen) {
      res.status(404).json({ error: 'Cupom não encontrado.' });
      return;
    }
    await saveStore(state);
    res.json({ ok: true, coupons: state.coupons });
  });

  // =========================================================================
  // ADMIN — GESTÃO DE SAQUES PIX E REEMBOLSOS (GARANTIA 7 DIAS)
  // =========================================================================
  app.post('/api/admin/payouts/:id/status', requireAdmin, async (req, res) => {
    const nextStatus = req.body?.status === 'paid' ? 'paid' : req.body?.status === 'rejected' ? 'rejected' : null;
    const adminNote = typeof req.body?.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 240) : '';
    if (!nextStatus) {
      res.status(400).json({ error: 'Status inválido. Use "paid" ou "rejected".' });
      return;
    }

    const state = await loadStore();
    const payout = (state.payoutRequests || []).find(p => p.id === req.params.id);
    if (!payout) {
      res.status(404).json({ error: 'Solicitação de saque não encontrada.' });
      return;
    }
    if (payout.status !== 'requested') {
      res.status(409).json({ error: 'Esta solicitação de saque já foi processada.' });
      return;
    }

    payout.status = nextStatus;
    payout.processedAt = new Date().toISOString();
    if (adminNote) payout.adminNote = adminNote;

    const idSet = new Set(payout.commissionIds);
    for (const c of state.commissions || []) {
      if (idSet.has(c.id) && c.status !== 'cancelled_refund') {
        if (nextStatus === 'paid') {
          c.status = 'paid';
        } else {
          c.status = 'available';
          c.payoutRequestId = undefined;
        }
      }
    }

    await saveStore(state);
    res.json({
      ok: true,
      payout,
      state: { ...state, leads: buildSyncedLeads(state) }
    });
  });

  app.post('/api/admin/refunds/:id/status', requireAdmin, async (req, res) => {
    const nextStatus =
      req.body?.status === 'approved_refunded'
        ? 'approved_refunded'
        : req.body?.status === 'rejected'
          ? 'rejected'
          : null;
    const adminNote = typeof req.body?.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 240) : '';
    if (!nextStatus) {
      res.status(400).json({ error: 'Status inválido. Use "approved_refunded" ou "rejected".' });
      return;
    }

    const state = await loadStore();
    const refund = (state.refundRequests || []).find(r => r.id === req.params.id);
    if (!refund) {
      res.status(404).json({ error: 'Solicitação de reembolso não encontrada.' });
      return;
    }

    refund.status = nextStatus;
    refund.processedAt = new Date().toISOString();
    if (adminNote) refund.adminNote = adminNote;

    if (nextStatus === 'approved_refunded') {
      cancelCommissionForOrder(state, refund.orderId, 'Reembolso aprovado pela equipe EmagreSLIM');
      const draft = state.drafts?.[refund.orderId];
      if (draft) {
        draft.paymentStatus = 'rejected';
        draft.updatedAt = new Date().toISOString();
      }
    }

    await saveStore(state);
    res.json({
      ok: true,
      refund,
      state: { ...state, leads: buildSyncedLeads(state) }
    });
  });

  // =========================================================================
  // ADMIN — CADASTRO MANUAL / LIBERAÇÃO CORTESIA (SEM PASSAR PELO MERCADO PAGO)
  // =========================================================================
  app.post('/api/admin/manual-client', requireAdmin, async (req, res) => {
    const body = req.body || {};
    const memberName = typeof body.memberName === 'string' ? body.memberName.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.trim() : '';
    const includeChaFit21D = Boolean(body.includeChaFit21D);
    const isCourtesy = body.isCourtesy !== false;
    const enableAffiliate = body.enableAffiliate !== false;
    const manualGrantNote =
      typeof body.manualGrantNote === 'string' ? body.manualGrantNote.trim().slice(0, 240) : '';
    const customCommissionPct =
      typeof body.commissionPercent === 'number' && Number.isFinite(body.commissionPercent)
        ? Math.min(90, Math.max(1, Math.round(body.commissionPercent)))
        : undefined;

    if (memberName.length < 2) {
      res.status(400).json({ error: 'Informe o nome completo do cliente.' });
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
      return;
    }

    const totalAmountBrl = isCourtesy
      ? 0
      : typeof body.paidAmountBrl === 'number' &&
          Number.isFinite(body.paidAmountBrl) &&
          body.paidAmountBrl >= 0
        ? Number(body.paidAmountBrl.toFixed(2))
        : computeOrderTotalBrl(includeChaFit21D);

    const state = await loadStore();
    if (!state.drafts) state.drafts = {};
    if (!state.leads) state.leads = [];

    const existingLead = state.leads.find(l => l.email.trim().toLowerCase() === email);
    const nowIso = new Date().toISOString();
    const orderId = `ORD-MAN-${Date.now().toString().slice(-6)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const mergedFormData: AssessmentInput = {
      ...PRESET_SCENARIOS.preset_a_eligible.data,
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
      firstWeekChange: '',
      ...(existingLead
        ? {
            sex: existingLead.sex,
            age: existingLead.age || 34,
            weightKg: existingLead.weightKg || 78,
            heightCm: existingLead.heightCm || 165,
            targetWeightKg: existingLead.targetWeightKg || 68,
            freePrimaryBarrier: existingLead.primaryBarrier || '',
            whatsapp: whatsapp || existingLead.whatsapp || ''
          }
        : {}),
      ...(body.formData && typeof body.formData === 'object' ? body.formData : {}),
      memberName,
      email,
      whatsapp: whatsapp || body.formData?.whatsapp || existingLead?.whatsapp || '',
      emailConfirmed: true
    };

    const draft: OrderDraft = {
      orderId,
      email,
      memberName,
      emailConfirmed: true,
      paymentStatus: 'approved',
      includeChaFit21D,
      totalAmountBrl,
      paidAt: nowIso,
      isManualGrant: true,
      manualGrantNote:
        manualGrantNote || (isCourtesy ? 'Liberação Cortesia / Parceria (Admin)' : 'Pago Manual (Admin)'),
      formData: mergedFormData,
      updatedAt: nowIso
    };
    state.drafts[orderId] = draft;

    upsertLeadRecord(state.leads, {
      memberName,
      email,
      whatsapp: mergedFormData.whatsapp,
      sex: mergedFormData.sex,
      age: mergedFormData.age,
      weightKg: mergedFormData.weightKg,
      heightCm: mergedFormData.heightCm,
      targetWeightKg: mergedFormData.targetWeightKg,
      primaryBarrier: mergedFormData.freePrimaryBarrier || existingLead?.primaryBarrier || '',
      stage: includeChaFit21D ? 'cliente_com_chafit' : 'cliente_pago',
      orderId,
      totalAmountBrl
    });

    if (enableAffiliate) {
      ensureAffiliateProfile(state, email, memberName, {
        whatsapp: mergedFormData.whatsapp,
        commissionRate: customCommissionPct ? customCommissionPct / 100 : undefined
      });
    }

    const manualBaseUrl = resolvePublicBaseUrl(req);
    await enqueueIdempotentEmail(state, {
      idempotencyKey: `purchase:${orderId}`,
      recipientEmail: email,
      memberName,
      templateKey: 'purchase_confirmed',
      assessmentNumber: 1,
      orderId,
      extraHtml: buildPurchaseConfirmedEmailHtml({
        orderId,
        totalAmountBrl,
        includeChaFit21D,
        resumeUrl: buildPaidQuestionnaireUrl(manualBaseUrl, orderId),
        portalUrl: `${manualBaseUrl}/cliente`
      })
    });

    await saveStore(state);
    res.json({
      ok: true,
      orderId,
      resumeToken: signOrderResumeToken(orderId),
      resumePaidUrl: buildPaidQuestionnaireUrl(manualBaseUrl, orderId),
      draft,
      state: { ...state, leads: buildSyncedLeads(state, manualBaseUrl) }
    });
  });

  // =========================================================================
  // ADMIN — GERAR LINK DE PAGAMENTO VINCULADO AO LEAD (WHATSAPP FOLLOW-UP)
  // =========================================================================
  const handleAdminLeadPaymentLink = async (
    req: express.Request,
    res: express.Response,
    explicitLeadId?: string
  ) => {
    try {
      const body = req.body || {};
      const leadId = String(explicitLeadId || body.leadId || '').trim();
      const state = await loadStore();
      if (!state.drafts) state.drafts = {};
      if (!state.leads) state.leads = [];

      const syncedLeads = buildSyncedLeads(state);
      const bodyEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const lead =
        (leadId ? syncedLeads.find(l => l.id === leadId) : undefined) ||
        (bodyEmail ? syncedLeads.find(l => l.email.trim().toLowerCase() === bodyEmail) : undefined);

      const email = (lead?.email || bodyEmail || '').trim().toLowerCase();
      const memberName = (
        lead?.memberName ||
        (typeof body.memberName === 'string' ? body.memberName.trim() : '') ||
        'Cliente EmagreSLIM'
      ).trim();
      const whatsapp = (
        lead?.whatsapp ||
        (typeof body.whatsapp === 'string' ? body.whatsapp.trim() : '')
      ).trim();

      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Lead sem e-mail válido para gerar link de pagamento.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const orderId = `ORD-WA-${Date.now().toString().slice(-6)}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;
      const totalAmountBrl = computeOrderTotalBrl(false);

      const linkedFormData: AssessmentInput = {
        ...PRESET_SCENARIOS.preset_a_eligible.data,
        journeyType: 'new_profile',
        memberName,
        email,
        whatsapp,
        emailConfirmed: true,
        sex: lead?.sex || (body.sex === 'masculino' ? 'masculino' : 'feminino'),
        age: lead?.age && lead.age > 0 ? lead.age : Number(body.age) > 0 ? Number(body.age) : 34,
        weightKg:
          lead?.weightKg && lead.weightKg > 0
            ? lead.weightKg
            : Number(body.weightKg) > 0
              ? Number(body.weightKg)
              : 78,
        heightCm:
          lead?.heightCm && lead.heightCm > 0
            ? lead.heightCm
            : Number(body.heightCm) > 0
              ? Number(body.heightCm)
              : 165,
        targetWeightKg:
          lead?.targetWeightKg && lead.targetWeightKg > 0
            ? lead.targetWeightKg
            : Number(body.targetWeightKg) > 0
              ? Number(body.targetWeightKg)
              : 68,
        freePrimaryBarrier:
          lead?.primaryBarrier ||
          (typeof body.primaryBarrier === 'string' ? body.primaryBarrier : ''),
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

      const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
      const baseUrl = resolvePublicBaseUrl(req);
      const checkoutItems = buildDiscountedCheckoutItems(false, 0, undefined);

      if (mpToken) {
        try {
          const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${mpToken}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              items: checkoutItems,
              payer: {
                name: memberName,
                email
              },
              external_reference: orderId,
              back_urls: {
                success: `${baseUrl}/?mp_status=approved&order_id=${orderId}&resume_token=${encodeURIComponent(signOrderResumeToken(orderId))}`,
                pending: `${baseUrl}/?mp_status=pending&order_id=${orderId}&resume_token=${encodeURIComponent(signOrderResumeToken(orderId))}`,
                failure: `${baseUrl}/?mp_status=failure&order_id=${orderId}`
              },
              auto_return: 'approved',
              notification_url: `${baseUrl}/api/webhooks/mercadopago`,
              statement_descriptor: 'EMAGRESLIM'
            })
          });

          const mpRawText = await mpRes.text();
          let mpData: { id?: string; init_point?: string; message?: string } = {};
          try {
            mpData = mpRawText ? (JSON.parse(mpRawText) as typeof mpData) : {};
          } catch {
            mpData = { message: `Resposta inesperada do Mercado Pago (HTTP ${mpRes.status}).` };
          }

          if (!mpRes.ok || !mpData.init_point) {
            res.status(502).json({
              error:
                mpData.message ||
                `Erro ao gerar link de pagamento no Mercado Pago (HTTP ${mpRes.status}).`
            });
            return;
          }

          state.drafts[orderId] = {
            orderId,
            email,
            memberName,
            emailConfirmed: true,
            paymentStatus: 'pending',
            includeChaFit21D: false,
            totalAmountBrl,
            upsellPaymentStatus: 'none',
            mpPreferenceId: mpData.id,
            eventSourceUrl: `${baseUrl}/`,
            metaPurchaseSent: false,
            metaUpsellSent: false,
            formData: linkedFormData,
            updatedAt: nowIso
          };

          upsertLeadRecord(state.leads, {
            memberName,
            email,
            whatsapp,
            sex: linkedFormData.sex,
            age: linkedFormData.age,
            weightKg: linkedFormData.weightKg,
            heightCm: linkedFormData.heightCm,
            targetWeightKg: linkedFormData.targetWeightKg,
            primaryBarrier: linkedFormData.freePrimaryBarrier,
            stage:
              lead?.stage === 'cliente_pago' || lead?.stage === 'cliente_com_chafit'
                ? lead.stage
                : 'checkout_iniciado',
            orderId,
            totalAmountBrl
          });

          await saveStore(state);
          res.json({
            ok: true,
            mode: 'mercadopago',
            orderId,
            paymentUrl: mpData.init_point,
            totalAmountBrl
          });
          return;
        } catch (err) {
          console.error('Admin lead payment-link MP error:', err);
          res.status(502).json({ error: 'Falha de comunicação com o Mercado Pago ao gerar link.' });
          return;
        }
      }

      // Modo preview/local (sem MERCADOPAGO_ACCESS_TOKEN)
      state.drafts[orderId] = {
        orderId,
        email,
        memberName,
        emailConfirmed: true,
        paymentStatus: 'approved',
        includeChaFit21D: false,
        totalAmountBrl,
        paidAt: nowIso,
        upsellPaymentStatus: 'none',
        metaPurchaseSent: true,
        metaUpsellSent: false,
        formData: linkedFormData,
        updatedAt: nowIso
      };
      await saveStore(state);

      res.json({
        ok: true,
        mode: 'demo_preview',
        orderId,
        paymentUrl: buildPaidQuestionnaireUrl(baseUrl, orderId),
        totalAmountBrl
      });
    } catch (err) {
      console.error('Admin lead payment-link unexpected error:', err);
      res.status(500).json({ error: 'Erro interno ao gerar link de pagamento vinculado.' });
    }
  };

  app.post('/api/admin/lead-payment-link', requireAdmin, async (req, res) => {
    await handleAdminLeadPaymentLink(req, res);
  });

  app.post('/api/admin/leads/:leadId/payment-link', requireAdmin, async (req, res) => {
    await handleAdminLeadPaymentLink(req, res, String(req.params.leadId || ''));
  });

  // =========================================================================
  // ADMIN — ENVIO DE E-MAIL DE RESGATE / RETOMADA (1 CLIQUE POR LEAD)
  // =========================================================================
  app.post('/api/admin/leads/send-recovery-email', requireAdmin, async (req, res) => {
    try {
      const body = req.body || {};
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const memberName =
        typeof body.memberName === 'string' && body.memberName.trim()
          ? body.memberName.trim()
          : 'Participante';
      const mode = body.mode === 'paid_resume' ? 'paid_resume' : 'free_dropoff';
      const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
      const stoppedStep = Number(body.stoppedStep) || 0;
      const stoppedLabel =
        typeof body.stoppedLabel === 'string' ? body.stoppedLabel.trim().slice(0, 90) : '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Este cadastro não possui um e-mail válido.' });
        return;
      }

      const state = await loadStore();
      const baseUrl = resolvePublicBaseUrl(req);
      const firstName = memberName.split(/\s+/)[0] || 'Olá';

      if (mode === 'paid_resume') {
        const draft = orderId ? state.drafts[orderId] : undefined;
        const targetOrderId = draft?.orderId || orderId;
        const forceOverride = Boolean(body.forceOverride);

        if (!targetOrderId || !draft || draft.paymentStatus !== 'approved') {
          res.status(400).json({ error: 'Trava ativada: pedido pago não encontrado ou ainda pendente.' });
          return;
        }
        // Trava 1: Cliente já preencheu o questionário e já tem avaliação registrada
        if (hasAssessmentSubmittedForDraft(state, draft)) {
          res.status(409).json({
            error:
              'Trava ativada: este cliente já concluiu o questionário completo! Não é necessário enviar lembrete.'
          });
          return;
        }
        const isManual = Boolean(draft.isManualGrant || draft.orderId.startsWith('ORD-MAN-'));
        const isCourtesy = Boolean(isManual && (draft.totalAmountBrl ?? 0) === 0);

        // Trava 2: Regra dos 30 minutos após confirmação do pagamento (apenas para compras automáticas)
        const elapsedMin = getMinutesSincePaid(draft.paidAt || draft.updatedAt);
        if (
          !isManual &&
          elapsedMin !== null &&
          elapsedMin < PAID_REMINDER_MIN_DELAY_MINUTES &&
          !forceOverride
        ) {
          const remaining = PAID_REMINDER_MIN_DELAY_MINUTES - elapsedMin;
          res.status(400).json({
            error: `Trava de 30 minutos: pagamento confirmado há ${elapsedMin} min. Aguarde mais ${remaining} min antes de cobrar as respostas.`
          });
          return;
        }
        // Trava 3: Evita disparo duplicado acidental
        if (draft.paidReminderSentAt && !forceOverride) {
          res.status(409).json({
            error:
              'Trava de duplicidade: já foi enviado um lembrete para este pedido. Clique novamente apenas se realmente quiser reenviar.'
          });
          return;
        }

        const resumeUrl = buildPaidQuestionnaireUrl(baseUrl, targetOrderId);
        const copy = buildPaidReminderCopy(firstName, isCourtesy);
        const blast = await sendBrandedNewsletterBatch(state, baseUrl, {
          type: 'campaign',
          subject: copy.subject,
          headline: copy.headline,
          eyebrow: isCourtesy
            ? `Acesso especial liberado (${targetOrderId})`
            : `Pedido ${targetOrderId} confirmado`,
          bodyText: copy.bodyText,
          ctaLabel: copy.ctaLabel,
          ctaUrl: resumeUrl,
          audience: 'all',
          testEmail: email
        });
        draft.paidReminderSentAt = new Date().toISOString();
        draft.paidReminderChannel = 'email';
        await saveStore(state);
        res.json({
          ok: true,
          mode: blast.mode,
          sentTo: email,
          paidReminderSentAt: draft.paidReminderSentAt,
          leads: buildSyncedLeads(state, baseUrl)
        });
        return;
      }

      const freeStepNote =
        stoppedStep > 0
          ? `Vimos que você começou sua avaliação nutricional gratuita (etapa ${stoppedStep}/14${stoppedLabel ? ` · ${stoppedLabel}` : ''}) e acabou precisando pausar.`
          : 'Vimos que você iniciou sua avaliação nutricional gratuita no EmagreSLIM e ainda não liberou seu resultado.';

      const blast = await sendBrandedNewsletterBatch(state, baseUrl, {
        type: 'campaign',
        subject: `${firstName}, termine sua avaliação grátis e baixe seu PDF + projeção`,
        headline: 'Sua projeção de emagrecimento está a 1 minuto de distância',
        eyebrow: 'Avaliação Nutricional Gratuita · EmagreSLIM',
        bodyText: `Olá {{nome}},\n\n${freeStepNote}\n\nFinalize rapidinho para receber gratuitamente:\n• Sua estimativa calórica e meta ideal de água\n• Gráfico personalizado da sua projeção de perda de peso\n• PDF gratuito com a leitura do seu principal bloqueio metabólico`,
        ctaLabel: 'Concluir minha Avaliação Grátis',
        ctaUrl: '/',
        audience: 'all',
        testEmail: email
      });
      await saveStore(state);
      res.json({ ok: true, mode: blast.mode, sentTo: email });
    } catch (err) {
      console.error('Admin lead recovery email error:', err);
      res.status(500).json({ error: 'Erro ao disparar e-mail de retomada.' });
    }
  });

  // =========================================================================
  // ADMIN — REGISTRAR ENVIO DE WHATSAPP (TRAVA CONTRA DUPLICIDADE E ERRO DE ETAPA)
  // =========================================================================
  app.post('/api/admin/leads/mark-whatsapp-sent', requireAdmin, async (req, res) => {
    try {
      const body = req.body || {};
      const action = body.action === 'diet_delivery' ? 'diet_delivery' : 'paid_reminder';
      const forceOverride = Boolean(body.forceOverride);
      const state = await loadStore();
      const baseUrl = resolvePublicBaseUrl(req);
      const nowIso = new Date().toISOString();

      if (action === 'diet_delivery') {
        const assessmentId = typeof body.assessmentId === 'string' ? body.assessmentId.trim() : '';
        const asm = (state.assessments || []).find(a => a.id === assessmentId);
        if (!asm) {
          res.status(404).json({ error: 'Trava ativada: prontuário/dieta não encontrado.' });
          return;
        }
        if (
          asm.status !== 'completed' ||
          asm.engineResult.prescriptionBlocked ||
          !asm.engineResult.prescription
        ) {
          res.status(400).json({
            error:
              'Trava clínica ativada: esta dieta ainda aguarda aprovação na Fila Clínica e não pode ser enviada.'
          });
          return;
        }
        asm.dietWhatsappSentAt = nowIso;
        await saveStore(state);
        res.json({
          ok: true,
          dietWhatsappSentAt: nowIso,
          leads: buildSyncedLeads(state, baseUrl),
          assessments: state.assessments
        });
        return;
      }

      // action === 'paid_reminder'
      const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
      const draft = orderId ? state.drafts[orderId] : undefined;
      if (!draft || draft.paymentStatus !== 'approved') {
        res.status(400).json({ error: 'Trava ativada: pedido pago não encontrado ou pendente.' });
        return;
      }
      if (hasAssessmentSubmittedForDraft(state, draft)) {
        res.status(409).json({
          error:
            'Trava ativada: este cliente já concluiu o questionário completo! Envie a dieta em vez do lembrete.'
        });
        return;
      }
      const isManual = Boolean(draft.isManualGrant || draft.orderId.startsWith('ORD-MAN-'));
      const elapsedMin = getMinutesSincePaid(draft.paidAt || draft.updatedAt);
      if (
        !isManual &&
        elapsedMin !== null &&
        elapsedMin < PAID_REMINDER_MIN_DELAY_MINUTES &&
        !forceOverride
      ) {
        const remaining = PAID_REMINDER_MIN_DELAY_MINUTES - elapsedMin;
        res.status(400).json({
          error: `Trava de 30 minutos: pagamento confirmado há ${elapsedMin} min. Aguarde mais ${remaining} min.`
        });
        return;
      }

      draft.paidReminderSentAt = nowIso;
      draft.paidReminderChannel = 'whatsapp';
      await saveStore(state);
      res.json({
        ok: true,
        paidReminderSentAt: nowIso,
        leads: buildSyncedLeads(state, baseUrl)
      });
    } catch (err) {
      console.error('Mark WhatsApp sent error:', err);
      res.status(500).json({ error: 'Erro ao registrar envio de WhatsApp.' });
    }
  });

  // =========================================================================
  // ADMIN — CANCELAR LIBERAÇÃO MANUAL / CORTESIA AINDA NÃO CONCLUÍDA
  // =========================================================================
  app.post('/api/admin/manual-grant/cancel', requireAdmin, async (req, res) => {
    try {
      const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
      if (!orderId) {
        res.status(400).json({ error: 'Informe o código da liberação manual (orderId).' });
        return;
      }
      const state = await loadStore();
      const baseUrl = resolvePublicBaseUrl(req);
      const draft = state.drafts?.[orderId];
      if (!draft) {
        res.status(404).json({ error: 'Liberação manual não encontrada.' });
        return;
      }
      if (!draft.isManualGrant && !draft.orderId.startsWith('ORD-MAN-')) {
        res.status(400).json({
          error: 'Trava de segurança: apenas liberações manuais/cortesias podem ser canceladas por aqui.'
        });
        return;
      }
      if (hasAssessmentSubmittedForDraft(state, draft)) {
        res.status(409).json({
          error: 'Esta liberação já possui uma avaliação concluída e não pode ser cancelada.'
        });
        return;
      }

      const draftEmail = (draft.email || '').trim().toLowerCase();
      delete state.drafts[orderId];

      for (const lead of state.leads || []) {
        const matchesOrder = lead.orderId === orderId;
        const matchesEmail = draftEmail && lead.email.trim().toLowerCase() === draftEmail;
        if (matchesOrder || (matchesEmail && lead.paidQuestionnaireStatus === 'pending_questionnaire')) {
          lead.stage = lead.weightKg > 0 || lead.primaryBarrier ? 'lead_gratuito' : 'quiz_em_andamento';
          delete lead.orderId;
          delete lead.totalAmountBrl;
          delete lead.paidQuestionnaireStatus;
          delete lead.lastPaidStep;
          delete lead.lastPaidStepLabel;
          delete lead.paidTotalSteps;
          delete lead.resumePaidUrl;
          delete lead.paidAt;
          delete lead.paidReminderSentAt;
          delete lead.paidReminderChannel;
          delete lead.isManualGrant;
          delete lead.isCourtesy;
        }
      }

      await saveStore(state);
      res.json({
        ok: true,
        state: {
          ...state,
          leads: buildSyncedLeads(state, baseUrl)
        }
      });
    } catch (err) {
      console.error('Cancel manual grant error:', err);
      res.status(500).json({ error: 'Erro ao cancelar liberação manual.' });
    }
  });

  // Endpoint seguro opcional para Vercel Cron disparar lembretes de 30 min mesmo sem admin logado
  app.get('/api/cron/paid-reminders', async (req, res) => {
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    if (cronSecret) {
      const auth = String(req.headers.authorization || '');
      if (auth !== `Bearer ${cronSecret}`) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
    }
    try {
      const state = await loadStore();
      const baseUrl = resolvePublicBaseUrl(req);
      const sentCount = await processDuePaidReminders(state, baseUrl);
      if (sentCount > 0) {
        await saveStore(state);
      }
      res.json({ ok: true, sentCount });
    } catch (err) {
      console.error('Cron paid-reminders error:', err);
      res.status(500).json({ error: 'Erro ao processar lembretes de 30 minutos.' });
    }
  });

  // =========================================================================
  // ADMIN — CADASTRAR AFILIADO MANUALMENTE E EDITAR % DE COMISSÃO
  // =========================================================================
  app.post('/api/admin/affiliates', requireAdmin, async (req, res) => {
    const body = req.body || {};
    const memberName = typeof body.memberName === 'string' ? body.memberName.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.trim() : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 240) : '';
    const customReferralCode =
      typeof body.customReferralCode === 'string' ? body.customReferralCode.trim() : '';
    const commissionPercent = Number(body.commissionPercent ?? 50);

    if (memberName.length < 2) {
      res.status(400).json({ error: 'Informe o nome completo do afiliado/parceiro.' });
      return;
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
      return;
    }
    if (!Number.isFinite(commissionPercent) || commissionPercent < 1 || commissionPercent > 90) {
      res.status(400).json({ error: 'A comissão deve ficar entre 1% e 90%.' });
      return;
    }

    const state = await loadStore();
    if (!state.affiliates) state.affiliates = {};

    if (customReferralCode) {
      const cleanCode = customReferralCode
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .toUpperCase()
        .slice(0, 24);
      if (cleanCode.length < 4) {
        res.status(400).json({ error: 'O código personalizado deve ter pelo menos 4 caracteres.' });
        return;
      }
      const conflict = Object.values(state.affiliates).find(
        a => a.referralCode.toUpperCase() === cleanCode && a.email.toLowerCase() !== email
      );
      if (conflict) {
        res.status(409).json({ error: `O código "${cleanCode}" já está em uso por outro afiliado.` });
        return;
      }
    }

    const profile = ensureAffiliateProfile(state, email, memberName, {
      whatsapp,
      commissionRate: commissionPercent / 100,
      customReferralCode,
      addedManually: true,
      notes
    });

    // Se já existia e o admin informou um novo código personalizado válido, atualiza
    if (customReferralCode) {
      const cleanCode = customReferralCode
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .toUpperCase()
        .slice(0, 24);
      if (cleanCode.length >= 4) {
        profile.referralCode = cleanCode;
        profile.updatedAt = new Date().toISOString();
      }
    }

    await saveStore(state);
    res.json({
      ok: true,
      affiliate: profile,
      referralLink: `${resolvePublicBaseUrl(req)}/?ref=${profile.referralCode}`,
      state: { ...state, leads: buildSyncedLeads(state) }
    });
  });

  app.put('/api/admin/affiliates/:email/rate', requireAdmin, async (req, res) => {
    const emailNorm = decodeURIComponent(req.params.email || '').trim().toLowerCase();
    const commissionPercent = Number(req.body?.commissionPercent);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 240) : undefined;

    if (!Number.isFinite(commissionPercent) || commissionPercent < 1 || commissionPercent > 90) {
      res.status(400).json({ error: 'Informe uma comissão válida entre 1% e 90%.' });
      return;
    }

    const state = await loadStore();
    const profile = state.affiliates?.[emailNorm];
    if (!profile) {
      res.status(404).json({ error: 'Afiliado não encontrado.' });
      return;
    }

    profile.commissionRate = Number((commissionPercent / 100).toFixed(4));
    if (typeof notes === 'string') {
      profile.notes = notes || undefined;
    }
    profile.updatedAt = new Date().toISOString();

    await saveStore(state);
    res.json({
      ok: true,
      affiliate: profile,
      state: { ...state, leads: buildSyncedLeads(state) }
    });
  });

  return app;
}
