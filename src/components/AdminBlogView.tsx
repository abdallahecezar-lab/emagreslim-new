import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  Mail,
  Plus,
  Send,
  Trash2,
  Upload
} from 'lucide-react';
import type { BlogPost, MarketingCampaignRecord } from '../shared/types';

interface AdminBlogViewProps {
  posts: BlogPost[];
  adminToken: string;
  activeSubscribersCount?: number;
  onPostsUpdated: (posts: BlogPost[]) => void;
  onCampaignsUpdated?: (campaigns: MarketingCampaignRecord[]) => void;
  onOpenPublicBlog: (slug?: string) => void;
}

const BLOG_CATEGORIES = [
  'Nutrição na Prática',
  'Comportamento Alimentar',
  'Rotina & Organização',
  'Hidratação & Hábitos',
  'Treino & Metabolismo',
  'Receitas & Substituições'
];

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo não é uma imagem válida.'));
      img.onload = () => {
        const maxWidth = 1100;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Não foi possível processar a imagem no navegador.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        let quality = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 240_000 && quality > 0.35) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const AdminBlogView: React.FC<AdminBlogViewProps> = ({
  posts,
  adminToken,
  activeSubscribersCount = 0,
  onPostsUpdated,
  onCampaignsUpdated,
  onOpenPublicBlog
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(BLOG_CATEGORIES[0]);
  const [excerpt, setExcerpt] = useState('');
  const [content, setContent] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [authorName, setAuthorName] = useState('Equipe Clínica EmagreSLIM');
  const [status, setStatus] = useState<'published' | 'draft'>('published');
  const [sendToSubscribers, setSendToSubscribers] = useState(true);

  const [busy, setBusy] = useState(false);
  const [notifyingPostId, setNotifyingPostId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory(BLOG_CATEGORIES[0]);
    setExcerpt('');
    setContent('');
    setCoverImageUrl('');
    setAuthorName('Equipe Clínica EmagreSLIM');
    setStatus('published');
    setSendToSubscribers(true);
  };

  const loadPostIntoForm = (post: BlogPost) => {
    setEditingId(post.id);
    setTitle(post.title);
    setCategory(post.category || BLOG_CATEGORIES[0]);
    setExcerpt(post.excerpt || '');
    setContent(post.content);
    setCoverImageUrl(post.coverImageUrl || '');
    setAuthorName(post.authorName || 'Equipe Clínica EmagreSLIM');
    setStatus(post.status);
    setSendToSubscribers(false);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const compressed = await compressImageToDataUrl(file);
      setCoverImageUrl(compressed);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao processar imagem.'
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/blog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({
          id: editingId || undefined,
          title,
          category,
          excerpt,
          content,
          coverImageUrl: coverImageUrl || undefined,
          authorName,
          status,
          sendToSubscribers: status === 'published' && sendToSubscribers
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao salvar artigo.' });
        return;
      }
      onPostsUpdated(data.blogPosts || []);
      if (Array.isArray(data.marketingCampaigns) && onCampaignsUpdated) {
        onCampaignsUpdated(data.marketingCampaigns);
      }
      const nl = data.newsletterSummary as
        | { sentCount: number; failedCount: number; skippedUnsubscribedCount: number; mode: string }
        | undefined;
      const newsletterNote = nl
        ? ` E-mail disparado para ${nl.sentCount} contato(s)${
            nl.skippedUnsubscribedCount > 0
              ? ` (${nl.skippedUnsubscribedCount} cancelaram recebimento)`
              : ''
          }.`
        : '';
      setFeedback({
        type: 'ok',
        text: editingId
          ? `Artigo atualizado com sucesso!${newsletterNote}`
          : status === 'published'
            ? `Artigo publicado no Blog EmagreSLIM!${newsletterNote}`
            : 'Rascunho salvo com sucesso!'
      });
      resetForm();
    } catch {
      setFeedback({ type: 'error', text: 'Falha de comunicação ao salvar o artigo.' });
    } finally {
      setBusy(false);
    }
  };

  const handleNotifySubscribers = async (post: BlogPost) => {
    setNotifyingPostId(post.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/blog/${encodeURIComponent(post.id)}/notify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ audience: 'all' })
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao enviar artigo por e-mail.' });
        return;
      }
      if (Array.isArray(data.blogPosts)) onPostsUpdated(data.blogPosts);
      if (Array.isArray(data.marketingCampaigns) && onCampaignsUpdated) {
        onCampaignsUpdated(data.marketingCampaigns);
      }
      setFeedback({
        type: 'ok',
        text: `Artigo "${post.title}" enviado por e-mail para ${data.sentCount} contato(s)${
          data.failedCount > 0 ? ` (${data.failedCount} falha(s))` : ''
        }${
          data.skippedUnsubscribedCount > 0
            ? ` · ${data.skippedUnsubscribedCount} descadastrado(s) ignorado(s)`
            : ''
        }.`
      });
    } catch {
      setFeedback({ type: 'error', text: 'Erro de conexão ao disparar e-mail do artigo.' });
    } finally {
      setNotifyingPostId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/blog/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao excluir artigo.' });
        return;
      }
      onPostsUpdated(data.blogPosts || []);
      if (editingId === id) resetForm();
      setFeedback({ type: 'ok', text: 'Artigo removido com sucesso.' });
    } catch {
      setFeedback({ type: 'error', text: 'Erro de conexão ao excluir artigo.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h2 className="text-2xl font-serif font-semibold text-stone-900">
            Blog EmagreSLIM — Publicações Diárias
          </h2>
          <p className="text-xs text-stone-500 mt-1">
            Crie, edite e publique textos com foto de capa diretamente no layout oficial EmagreSLIM (`/blog`).
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenPublicBlog()}
          className="px-4 py-2.5 rounded-xl border border-[#03422A] text-[#03422A] hover:bg-[#03422A]/5 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Ver Blog Público (/blog)</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs border font-medium flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Formulário de Criação / Edição */}
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-serif font-semibold text-stone-900 inline-flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#03422A]" />
              <span>{editingId ? 'Editando Artigo' : 'Novo Artigo do Blog'}</span>
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-semibold text-stone-500 hover:text-stone-800"
              >
                Cancelar edição
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Título do artigo
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Ex.: Como montar um prato saciante para evitar beliscos à noite"
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:border-[#03422A] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Categoria</label>
              <select
                value={category}
                onChange={e => setCategory(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs bg-white"
              >
                {BLOG_CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Autor</label>
              <input
                type="text"
                value={authorName}
                onChange={e => setAuthorName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Status</label>
              <select
                value={status}
                onChange={e => setStatus(e.target.value as 'published' | 'draft')}
                className="w-full px-3 py-2.5 rounded-xl border border-stone-300 text-xs bg-white"
              >
                <option value="published">Publicado (visível no site)</option>
                <option value="draft">Rascunho (oculto)</option>
              </select>
            </div>
          </div>

          {/* Imagem de Capa (Upload comprimido ou URL) */}
          <div className="p-4 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-800 inline-flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-[#03422A]" />
                <span>Imagem de Capa (opcional)</span>
              </span>
              <label className="px-3 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Enviar foto do computador/celular</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
            <input
              type="text"
              value={coverImageUrl.startsWith('data:image/') ? '' : coverImageUrl}
              onChange={e => setCoverImageUrl(e.target.value)}
              placeholder="Ou cole o link HTTPS de uma imagem..."
              className="w-full px-3 py-2 rounded-lg border border-stone-300 text-xs bg-white"
            />
            {coverImageUrl && (
              <div className="relative rounded-xl overflow-hidden border border-stone-200 bg-white">
                <img
                  src={coverImageUrl}
                  alt="Prévia da capa"
                  className="w-full max-h-48 object-cover"
                />
                <button
                  type="button"
                  onClick={() => setCoverImageUrl('')}
                  className="absolute top-2 right-2 px-2.5 py-1 rounded-lg bg-stone-900/80 text-white text-[11px] font-semibold"
                >
                  Remover imagem
                </button>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Resumo curto (aparece no card do blog — opcional)
            </label>
            <input
              type="text"
              value={excerpt}
              onChange={e => setExcerpt(e.target.value)}
              placeholder="Se deixar vazio, geramos automaticamente a partir do início do texto."
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Conteúdo do artigo (separe parágrafos com uma linha em branco)
            </label>
            <textarea
              rows={9}
              required
              value={content}
              onChange={e => setContent(e.target.value)}
              placeholder="Escreva seu texto aqui..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs sm:text-sm leading-relaxed focus:border-[#03422A] focus:outline-none"
            />
          </div>

          {status === 'published' && (
            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer text-xs text-stone-800">
              <input
                type="checkbox"
                checked={sendToSubscribers}
                onChange={e => setSendToSubscribers(e.target.checked)}
                className="mt-0.5 rounded border-stone-300 text-[#03422A] focus:ring-[#03422A]"
              />
              <span className="leading-relaxed">
                <strong className="text-[#03422A]">
                  Enviar este artigo por e-mail automaticamente ao publicar
                </strong>{' '}
                para todos os contatos ativos ({activeSubscribersCount}{' '}
                {activeSubscribersCount === 1 ? 'contato' : 'contatos'} que fizeram avaliação). Todo
                e-mail inclui o link de 1 clique <em>"Cancelar recebimento"</em> no rodapé.
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={busy}
            className="px-6 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold"
          >
            {busy
              ? sendToSubscribers && status === 'published'
                ? 'Publicando e enviando e-mails...'
                : 'Salvando...'
              : editingId
                ? sendToSubscribers && status === 'published'
                  ? 'Salvar e Enviar por E-mail'
                  : 'Salvar Alterações no Artigo'
                : status === 'published'
                  ? sendToSubscribers
                    ? 'Publicar e Enviar por E-mail'
                    : 'Publicar Artigo no Blog'
                  : 'Salvar Rascunho'}
          </button>
        </form>

        {/* Lista de Artigos Existentes */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-serif font-semibold text-stone-900 inline-flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#03422A]" />
              <span>Artigos Salvos ({posts.length})</span>
            </h3>
          </div>

          {posts.length === 0 ? (
            <p className="text-xs text-stone-500">Nenhum artigo cadastrado ainda.</p>
          ) : (
            <div className="space-y-3">
              {posts.map(post => (
                <div
                  key={post.id}
                  className="p-3.5 rounded-xl bg-[#F9F8F4] border border-stone-200 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <span
                        className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded ${
                          post.status === 'published'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {post.status === 'published' ? 'Publicado' : 'Rascunho'}
                      </span>
                      <p className="text-xs font-semibold text-stone-900 leading-snug pt-1">
                        {post.title}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {post.category} ·{' '}
                        {new Date(post.publishedAt).toLocaleDateString('pt-BR')}
                      </p>
                      {post.newsletterSentAt && (
                        <p className="text-[10px] font-medium text-[#03422A] inline-flex items-center gap-1 pt-0.5">
                          <Mail className="w-3 h-3" />
                          <span>
                            Enviado por e-mail em{' '}
                            {new Date(post.newsletterSentAt).toLocaleDateString('pt-BR')}
                          </span>
                        </p>
                      )}
                    </div>
                    {post.coverImageUrl && (
                      <img
                        src={post.coverImageUrl}
                        alt=""
                        className="w-14 h-14 rounded-lg object-cover border border-stone-200 shrink-0"
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-stone-200/70">
                    <button
                      type="button"
                      onClick={() => loadPostIntoForm(post)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-stone-800 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Editar</span>
                    </button>
                    {post.status === 'published' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenPublicBlog(post.slug)}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-[#03422A] text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Abrir</span>
                        </button>
                        <button
                          type="button"
                          disabled={notifyingPostId === post.id || busy}
                          onClick={() => void handleNotifySubscribers(post)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#03422A] hover:bg-[#02311F] disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Send className="w-3 h-3" />
                          <span>
                            {notifyingPostId === post.id
                              ? 'Enviando...'
                              : post.newsletterSentAt
                                ? 'Reenviar e-mail'
                                : 'Enviar por e-mail'}
                          </span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(post.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-[11px] font-semibold inline-flex items-center gap-1 ml-auto"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Excluir</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
