import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Eye,
  Mail,
  Megaphone,
  Send,
  Sparkles,
  Users,
  X
} from 'lucide-react';
import { EMAIL_TEMPLATES } from '../shared/catalog';
import type {
  EmailOutboxItem,
  EmailTemplateKey,
  GtmAuditEvent,
  LeadRecord,
  MarketingAudience,
  MarketingCampaignRecord
} from '../shared/types';

interface SmtpTestResult {
  ok: boolean;
  message?: string;
  error?: string;
  diagnostics?: {
    configured: boolean;
    host: string;
    port: number;
    secure: boolean;
    userMasked: string;
    from: string;
    passLength: number;
  };
}

interface EmailGtmAuditViewProps {
  emailOutbox: EmailOutboxItem[];
  gtmEvents: GtmAuditEvent[];
  adminToken?: string;
  leads?: LeadRecord[];
  marketingCampaigns?: MarketingCampaignRecord[];
  unsubscribedEmails?: string[];
  onCampaignsUpdated?: (
    campaigns: MarketingCampaignRecord[],
    unsubscribedEmails?: string[]
  ) => void;
}

const MARKETING_PRESETS: Array<{
  label: string;
  audience: MarketingAudience;
  subject: string;
  bodyText: string;
  ctaLabel: string;
  ctaUrl: string;
}> = [
  {
    label: 'Convite para Leads (Avaliação Grátis)',
    audience: 'leads_only',
    subject: '{{nome}}, seu próximo passo no EmagreSLIM está pronto',
    bodyText:
      'Olá {{nome}},\n\nVi que você fez a nossa avaliação gratuita no EmagreSLIM e já conhece o seu ponto de partida calórico e hídrico.\n\nNo Plano Completo EmagreSLIM você recebe sua dieta sob medida com alimentos do dia a dia, lista de substituições equivalentes e a folha resumida de 1 página para colar na geladeira.\n\nClique no botão abaixo para desbloquear seu plano alimentar personalizado agora mesmo.',
    ctaLabel: 'Quero meu Plano Alimentar Completo',
    ctaUrl: '/'
  },
  {
    label: 'Dica Semanal de Nutrição',
    audience: 'all',
    subject: '{{nome}}, o segredo simples para evitar beliscos no fim da tarde',
    bodyText:
      'Olá {{nome}},\n\nMuita gente acredita que a fome no fim da tarde é falta de disciplina — mas quase sempre é apenas um intervalo longo demais sem proteína e fibra entre o almoço e o jantar.\n\nExperimente antecipar um lanche prático cerca de 2h30 antes do horário em que sua fome aperta e dividir sua meta de água ao longo dos 4 períodos do dia.\n\nConfira mais conteúdos práticos no nosso Blog EmagreSLIM.',
    ctaLabel: 'Acessar Blog EmagreSLIM',
    ctaUrl: '/blog'
  },
  {
    label: 'Resgate: Pararam no Quiz Grátis',
    audience: 'quiz_incomplete',
    subject: '{{nome}}, faltou pouquinho para liberar seu PDF gratuito EmagreSLIM',
    bodyText:
      'Olá {{nome}},\n\nVi que você começou sua avaliação nutricional gratuita no EmagreSLIM, mas não chegou até o final.\n\nEm menos de 60 segundos você conclui as últimas perguntas e já recebe gratuitamente:\n- Sua meta diária de calorias e hidratação\n- Seu gráfico real de projeção de emagrecimento até o peso-meta\n- Seu relatório personalizado em PDF para baixar na hora\n\nClique no botão abaixo para retomar e desbloquear o seu resultado gratuito.',
    ctaLabel: 'Finalizar minha Avaliação Grátis',
    ctaUrl: '/'
  },
  {
    label: 'Lembrete de Reavaliação (Clientes)',
    audience: 'paid_only',
    subject: '{{nome}}, hora de ajustar sua dieta para continuar evoluindo',
    bodyText:
      'Olá {{nome}},\n\nÀ medida que o seu peso e a sua rotina mudam, o seu corpo precisa de novos ajustes calóricos e de porções para não travar os resultados.\n\nAcesse sua Área do Cliente para iniciar sua reavaliação personalizada e receber seu novo ciclo alimentar calibrado.',
    ctaLabel: 'Acessar minha Área do Cliente',
    ctaUrl: '/cliente'
  }
];

const AUDIENCE_LABELS: Record<MarketingAudience, string> = {
  all: 'Todos os contatos (Leads + Clientes)',
  leads_only: 'Apenas quem fez Avaliação Grátis (Leads)',
  quiz_incomplete: 'Pararam no Quiz Grátis (Abandono)',
  paid_only: 'Apenas Clientes Pagos'
};

export const EmailGtmAuditView: React.FC<EmailGtmAuditViewProps> = ({
  emailOutbox,
  gtmEvents,
  adminToken,
  leads = [],
  marketingCampaigns = [],
  unsubscribedEmails = [],
  onCampaignsUpdated
}) => {
  const [previewTemplateKey, setPreviewTemplateKey] = useState<EmailTemplateKey | null>(null);
  const [testEmailTo, setTestEmailTo] = useState('');
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpResult, setSmtpResult] = useState<SmtpTestResult | null>(null);

  // Estado da Central de E-mail Marketing
  const [campaignAudience, setCampaignAudience] = useState<MarketingAudience>('all');
  const [campaignSubject, setCampaignSubject] = useState('');
  const [campaignBody, setCampaignBody] = useState('');
  const [campaignCtaLabel, setCampaignCtaLabel] = useState('Acessar plataforma EmagreSLIM');
  const [campaignCtaUrl, setCampaignCtaUrl] = useState('/');
  const [campaignTestEmail, setCampaignTestEmail] = useState('');
  const [campaignSending, setCampaignSending] = useState(false);
  const [confirmBlastOpen, setConfirmBlastOpen] = useState(false);
  const [campaignFeedback, setCampaignFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const previewTemplate = previewTemplateKey ? EMAIL_TEMPLATES[previewTemplateKey] : null;

  const audienceStats = useMemo(() => {
    const unsubSet = new Set(unsubscribedEmails.map(e => e.trim().toLowerCase()).filter(Boolean));
    const unique = new Map<string, { isPaid: boolean; completedFree: boolean; quizIncomplete: boolean }>();
    for (const lead of leads) {
      const email = String(lead.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) continue;
      const isPaid = lead.stage === 'cliente_pago' || lead.stage === 'cliente_com_chafit';
      const isIncomplete = lead.stage === 'quiz_em_andamento';
      const isCompletedFree = lead.stage === 'lead_gratuito' || lead.stage === 'checkout_iniciado';
      const prev = unique.get(email);
      unique.set(email, {
        isPaid: Boolean(prev?.isPaid || isPaid),
        completedFree: Boolean(prev?.completedFree || isCompletedFree),
        quizIncomplete: Boolean(prev?.quizIncomplete || isIncomplete)
      });
    }

    let allActive = 0;
    let leadsActive = 0;
    let quizIncompleteActive = 0;
    let paidActive = 0;
    let unsubscribedMatched = 0;

    for (const [email, flags] of unique.entries()) {
      if (unsubSet.has(email)) {
        unsubscribedMatched += 1;
        continue;
      }
      allActive += 1;
      if (flags.isPaid) {
        paidActive += 1;
      } else {
        leadsActive += 1;
        if (flags.quizIncomplete && !flags.completedFree) {
          quizIncompleteActive += 1;
        }
      }
    }

    return {
      allActive,
      leadsActive,
      quizIncompleteActive,
      paidActive,
      unsubscribedCount: Math.max(unsubscribedMatched, unsubSet.size)
    };
  }, [leads, unsubscribedEmails]);

  const selectedRecipientCount =
    campaignAudience === 'all'
      ? audienceStats.allActive
      : campaignAudience === 'leads_only'
        ? audienceStats.leadsActive
        : campaignAudience === 'quiz_incomplete'
          ? audienceStats.quizIncompleteActive
          : audienceStats.paidActive;

  const handleApplyPreset = (preset: (typeof MARKETING_PRESETS)[number]) => {
    setCampaignAudience(preset.audience);
    setCampaignSubject(preset.subject);
    setCampaignBody(preset.bodyText);
    setCampaignCtaLabel(preset.ctaLabel);
    setCampaignCtaUrl(preset.ctaUrl);
    setConfirmBlastOpen(false);
    setCampaignFeedback(null);
  };

  const handleSendCampaign = async (isTest: boolean) => {
    if (!adminToken) return;
    setCampaignSending(true);
    setCampaignFeedback(null);
    try {
      const res = await fetch('/api/admin/marketing/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          audience: campaignAudience,
          subject: campaignSubject,
          bodyText: campaignBody,
          ctaLabel: campaignCtaLabel,
          ctaUrl: campaignCtaUrl,
          testEmail: isTest ? campaignTestEmail.trim() : undefined
        })
      });
      const rawText = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        sentCount?: number;
        failedCount?: number;
        skippedUnsubscribedCount?: number;
        errorDetail?: string;
        marketingCampaigns?: MarketingCampaignRecord[];
        unsubscribedEmails?: string[];
      } = {};
      try {
        data = rawText ? (JSON.parse(rawText) as typeof data) : {};
      } catch {
        data = { error: `Resposta inesperada do servidor (HTTP ${res.status}).` };
      }

      if (!res.ok) {
        setCampaignFeedback({
          type: 'error',
          text: data.error || 'Não foi possível enviar a campanha.'
        });
        return;
      }

      if (!isTest && Array.isArray(data.marketingCampaigns) && onCampaignsUpdated) {
        onCampaignsUpdated(data.marketingCampaigns, data.unsubscribedEmails);
      }

      setConfirmBlastOpen(false);
      if (isTest) {
        setCampaignFeedback({
          type: data.failedCount ? 'error' : 'ok',
          text: data.failedCount
            ? `Falha ao enviar e-mail de teste: ${data.errorDetail || 'verifique o SMTP.'}`
            : `E-mail de teste enviado para ${campaignTestEmail.trim()}! Confira sua caixa de entrada (já inclui o botão "Cancelar recebimento" no rodapé).`
        });
      } else {
        setCampaignFeedback({
          type: 'ok',
          text: `Campanha disparada! ${data.sentCount ?? 0} enviado(s)${
            data.failedCount ? ` · ${data.failedCount} falha(s)` : ''
          }${
            data.skippedUnsubscribedCount
              ? ` · ${data.skippedUnsubscribedCount} descadastrado(s) respeitado(s)`
              : ''
          }.`
        });
      }
    } catch {
      setCampaignFeedback({
        type: 'error',
        text: 'Erro de comunicação ao disparar campanha de e-mail.'
      });
    } finally {
      setCampaignSending(false);
    }
  };

  const handleTestSmtp = async () => {
    if (!adminToken) return;
    setSmtpTesting(true);
    setSmtpResult(null);
    try {
      const res = await fetch('/api/admin/test-smtp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ to: testEmailTo.trim() || undefined })
      });
      const data = (await res.json()) as SmtpTestResult;
      setSmtpResult(data);
    } catch {
      setSmtpResult({ ok: false, error: 'Erro de comunicação ao testar SMTP.' });
    } finally {
      setSmtpTesting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Central de E-mail Marketing & Newsletter */}
      {adminToken && (
        <section className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
            <div className="space-y-1">
              <h2 className="text-lg font-serif font-semibold text-stone-900 flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[#03422A]" />
                <span>Campanhas de E-mail Marketing & Newsletter</span>
              </h2>
              <p className="text-xs text-stone-500">
                Dispare campanhas para quem fez a avaliação gratuita ou comprou o plano. Novos artigos
                do Blog também podem ser disparados automaticamente. Todo e-mail inclui link seguro de
                1 clique para cancelar recebimento (LGPD).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#03422A] font-semibold inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>{audienceStats.allActive} contatos ativos</span>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-stone-100 border border-stone-200 text-stone-600 font-medium">
                {audienceStats.unsubscribedCount} cancelaram recebimento
              </div>
            </div>
          </div>

          {/* Modelos rápidos */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-stone-600 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#73AF04]" />
              <span>Modelos prontos (clique para preencher e personalizar):</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {MARKETING_PRESETS.map(preset => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleApplyPreset(preset)}
                  className="px-3 py-1.5 rounded-lg border border-stone-200 bg-[#F9F8F4] hover:bg-emerald-50 hover:border-emerald-300 text-stone-800 text-xs font-medium transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Público-alvo
                  </label>
                  <select
                    value={campaignAudience}
                    onChange={e => {
                      setCampaignAudience(e.target.value as MarketingAudience);
                      setConfirmBlastOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                  >
                    <option value="all">
                      Todos os contatos ativos ({audienceStats.allActive})
                    </option>
                    <option value="leads_only">
                      Apenas Avaliação Grátis / Leads ({audienceStats.leadsActive})
                    </option>
                    <option value="quiz_incomplete">
                      Pararam no Quiz Grátis / Abandono ({audienceStats.quizIncompleteActive})
                    </option>
                    <option value="paid_only">
                      Apenas Clientes Pagos ({audienceStats.paidActive})
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Assunto do e-mail (use {'{{nome}}'} para personalizar)
                  </label>
                  <input
                    type="text"
                    value={campaignSubject}
                    onChange={e => setCampaignSubject(e.target.value)}
                    placeholder="Ex.: {{nome}}, uma dica prática para sua semana"
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs focus:border-[#03422A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Conteúdo da mensagem (use {'{{nome}}'} para o primeiro nome da pessoa)
                </label>
                <textarea
                  rows={6}
                  value={campaignBody}
                  onChange={e => setCampaignBody(e.target.value)}
                  placeholder="Olá {{nome}}, ..."
                  className="w-full px-3 py-2.5 rounded-lg border border-stone-300 bg-white text-xs leading-relaxed focus:border-[#03422A] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Texto do botão (opcional)
                  </label>
                  <input
                    type="text"
                    value={campaignCtaLabel}
                    onChange={e => setCampaignCtaLabel(e.target.value)}
                    placeholder="Ex.: Quero meu Plano Completo"
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Link do botão (ex.: /, /blog, /cliente ou https://...)
                  </label>
                  <input
                    type="text"
                    value={campaignCtaUrl}
                    onChange={e => setCampaignCtaUrl(e.target.value)}
                    placeholder="/"
                    className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Coluna lateral de Teste e Disparo */}
            <div className="lg:col-span-4 bg-[#F9F8F4] border border-stone-200 rounded-xl p-4 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-stone-900">1. Testar antes de disparar</p>
                <input
                  type="email"
                  value={campaignTestEmail}
                  onChange={e => setCampaignTestEmail(e.target.value)}
                  placeholder="seu-email@dominio.com"
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs"
                />
                <button
                  type="button"
                  disabled={
                    campaignSending ||
                    !campaignTestEmail.trim() ||
                    campaignSubject.trim().length < 3 ||
                    campaignBody.trim().length < 10
                  }
                  onClick={() => void handleSendCampaign(true)}
                  className="w-full px-3.5 py-2 rounded-lg border border-[#03422A] bg-white hover:bg-[#03422A]/5 disabled:opacity-50 text-[#03422A] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{campaignSending ? 'Enviando...' : 'Enviar e-mail de teste'}</span>
                </button>
              </div>

              <div className="border-t border-stone-200 pt-3 space-y-2.5">
                <p className="text-xs font-semibold text-stone-900">2. Disparar para a base</p>
                <p className="text-[11px] text-stone-600 leading-relaxed">
                  Público selecionado: <strong>{AUDIENCE_LABELS[campaignAudience]}</strong> (
                  <strong>{selectedRecipientCount}</strong> contato
                  {selectedRecipientCount === 1 ? '' : 's'} ativo
                  {selectedRecipientCount === 1 ? '' : 's'}). Quem cancelou o recebimento é
                  ignorado automaticamente.
                </p>

                {!confirmBlastOpen ? (
                  <button
                    type="button"
                    disabled={
                      campaignSending ||
                      selectedRecipientCount === 0 ||
                      campaignSubject.trim().length < 3 ||
                      campaignBody.trim().length < 10
                    }
                    onClick={() => setConfirmBlastOpen(true)}
                    className="w-full px-4 py-2.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Disparar para {selectedRecipientCount} contato(s)</span>
                  </button>
                ) : (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                    <p className="text-[11px] font-semibold text-amber-950">
                      Confirmar disparo real para {selectedRecipientCount} contato(s)?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={campaignSending}
                        onClick={() => void handleSendCampaign(false)}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold"
                      >
                        {campaignSending ? 'Disparando...' : 'Confirmar envio'}
                      </button>
                      <button
                        type="button"
                        disabled={campaignSending}
                        onClick={() => setConfirmBlastOpen(false)}
                        className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-stone-700 text-xs font-medium"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {campaignFeedback && (
            <div
              className={`rounded-lg border p-3 text-xs font-medium flex items-center gap-2 ${
                campaignFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
              }`}
            >
              {campaignFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
              )}
              <span>{campaignFeedback.text}</span>
            </div>
          )}

          {/* Histórico de Campanhas e Envios do Blog */}
          {marketingCampaigns.length > 0 && (
            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-stone-800">
                Histórico de Disparos ({marketingCampaigns.length})
              </p>
              <div className="overflow-x-auto border border-stone-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F9F8F4] border-b border-stone-200 text-stone-500">
                      <th className="py-2 px-3 font-medium">Tipo</th>
                      <th className="py-2 px-3 font-medium">Assunto</th>
                      <th className="py-2 px-3 font-medium">Público</th>
                      <th className="py-2 px-3 font-medium text-right">Resultado</th>
                      <th className="py-2 px-3 font-medium text-right">Data</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200/80">
                    {marketingCampaigns.map(cmp => (
                      <tr key={cmp.id} className="hover:bg-stone-50/70">
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {cmp.type === 'blog_post' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#03422A]">
                              <BookOpen className="w-3.5 h-3.5" />
                              <span>Post do Blog</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-stone-800">
                              <Megaphone className="w-3.5 h-3.5" />
                              <span>Campanha</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-stone-900">{cmp.subject}</td>
                        <td className="py-2.5 px-3 text-stone-600">
                          {AUDIENCE_LABELS[cmp.audience] || cmp.audience}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-[#03422A]">
                            {cmp.sentCount} enviado(s)
                          </span>
                          {cmp.failedCount > 0 && (
                            <span className="text-rose-700 ml-1.5">· {cmp.failedCount} falha</span>
                          )}
                          {cmp.skippedUnsubscribedCount > 0 && (
                            <span className="text-stone-500 ml-1.5">
                              · {cmp.skippedUnsubscribedCount} descad.
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right text-stone-500 tabular-nums whitespace-nowrap">
                          {new Date(cmp.createdAt).toLocaleString('pt-BR', {
                            day: '2-digit',
                            month: '2-digit',
                            year: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Fila Idempotente de E-mails */}
      <section className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-4">
          <div className="space-y-1">
            <h2 className="text-lg font-serif font-semibold text-stone-900 flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#03422A]" />
              <span>Fila Persistente e Idempotente de E-mails Transacionais</span>
            </h2>
            <p className="text-xs text-stone-500">
              Estados separados (preparado, enviado ao provedor, entregue). Assuntos sanitizados sem dados clínicos.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(EMAIL_TEMPLATES) as EmailTemplateKey[]).map(key => (
              <button
                key={key}
                type="button"
                onClick={() => setPreviewTemplateKey(previewTemplateKey === key ? null : key)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  previewTemplateKey === key
                    ? 'bg-[#03422A] text-white border-[#03422A]'
                    : 'bg-[#F9F8F4] hover:bg-stone-100 border-stone-200 text-stone-700'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{key}</span>
              </button>
            ))}
          </div>
        </div>

        {adminToken && (
          <div className="bg-[#F9F8F4] border border-stone-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-stone-900">
                  Diagnóstico SMTP Hostinger (Vercel)
                </p>
                <p className="text-[11px] text-stone-500">
                  Valida o login ativo na Vercel sem expor sua senha e permite enviar um e-mail de teste.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  value={testEmailTo}
                  onChange={e => setTestEmailTo(e.target.value)}
                  placeholder="E-mail de teste (opcional)"
                  className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs w-52 focus:border-[#03422A] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={smtpTesting}
                  onClick={handleTestSmtp}
                  className="px-3.5 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{smtpTesting ? 'Testando...' : 'Testar SMTP agora'}</span>
                </button>
              </div>
            </div>

            {smtpResult && (
              <div
                className={`rounded-lg border p-3 text-xs space-y-1 ${
                  smtpResult.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-rose-50 border-rose-200 text-rose-950'
                }`}
              >
                <p className="font-semibold flex items-center gap-1.5">
                  {smtpResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
                  )}
                  <span>{smtpResult.ok ? smtpResult.message : smtpResult.error}</span>
                </p>
                {smtpResult.diagnostics && (
                  <p className="text-[11px] font-mono opacity-85">
                    Host: {smtpResult.diagnostics.host}:{smtpResult.diagnostics.port} · Usuário ativo:{' '}
                    {smtpResult.diagnostics.userMasked} · Remetente: {smtpResult.diagnostics.from} · Senha:{' '}
                    {smtpResult.diagnostics.passLength > 0
                      ? `${smtpResult.diagnostics.passLength} caracteres`
                      : 'vazia'}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {previewTemplate && previewTemplateKey && (
          <div className="bg-[#F9F8F4] border border-stone-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#03422A]">
                Modelo oficial · {previewTemplateKey}
              </span>
              <button
                type="button"
                onClick={() => setPreviewTemplateKey(null)}
                className="text-stone-500 hover:text-stone-900 flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                <span>Fechar</span>
              </button>
            </div>
            <p className="text-xs font-semibold text-stone-900">
              Assunto: {previewTemplate.subject}
            </p>
            <pre className="whitespace-pre-wrap font-sans text-xs text-stone-700 bg-white p-4 rounded-lg border border-stone-200 leading-relaxed">
              {previewTemplate.body}
            </pre>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-stone-200 text-stone-500">
                <th className="py-2.5 px-3 font-medium">Chave Idempotente</th>
                <th className="py-2.5 px-3 font-medium">Destinatário Confirmado</th>
                <th className="py-2.5 px-3 font-medium">Assunto Sanitizado</th>
                <th className="py-2.5 px-3 font-medium">Horário</th>
                <th className="py-2.5 px-3 font-medium text-right">Status de Entrega</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200/80">
              {emailOutbox.map(item => (
                <tr key={item.id} className="hover:bg-stone-50/70">
                  <td className="py-3 px-3 font-mono text-stone-700">{item.idempotencyKey}</td>
                  <td className="py-3 px-3 font-medium text-stone-900">{item.recipientEmail}</td>
                  <td className="py-3 px-3 text-stone-700">{item.safeSubject}</td>
                  <td className="py-3 px-3 font-mono text-stone-500 tabular-nums">{item.createdAt}</td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    <span
                      className={`font-semibold block ${
                        item.deliveryStatus === 'delivered'
                          ? 'text-[#03422A]'
                          : item.deliveryStatus === 'failed' || item.deliveryStatus === 'bounced'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {item.deliveryStatus}
                    </span>
                    <span className="text-[11px] text-stone-500 block mt-0.5 max-w-xs ml-auto">
                      {item.auditNote}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Auditoria de Tracking / GTM */}
      <section className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
        <div className="border-b border-stone-200 pb-3 space-y-1">
          <h3 className="text-lg font-serif font-semibold text-stone-900 flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#03422A]" />
            <span>Auditoria de Eventos GTM e Privacidade</span>
          </h3>
          <p className="text-xs text-stone-500">
            Garante que nenhum status clínico, diagnóstico ou chamada externa insegura seja enviado para ferramentas de analytics do navegador.
          </p>
        </div>

        <div className="divide-y divide-stone-200 border border-stone-200 rounded-xl overflow-hidden text-xs">
          {gtmEvents.map(ev => (
            <div
              key={ev.id}
              className="p-3.5 bg-[#F9F8F4] flex flex-col md:flex-row md:items-center justify-between gap-2"
            >
              <div className="font-mono break-all">
                <span className="text-stone-400 mr-2 tabular-nums">[{ev.time}]</span>
                <strong className="text-[#03422A] mr-2">{ev.eventName}</strong>
                <span className="text-stone-600">{ev.payload}</span>
              </div>
              <span className="text-xs font-medium text-[#03422A] shrink-0">
                {ev.audit}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
