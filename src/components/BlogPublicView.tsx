import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Clock,
  RefreshCw,
  User
} from 'lucide-react';
import type { BlogPost } from '../shared/types';

interface BlogPublicViewProps {
  activeSlug: string | null;
  onSelectSlug: (slug: string | null) => void;
  onStartFreeAssessment: () => void;
  onBackHome: () => void;
}

function estimateReadingMinutes(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 180));
}

function formatDatePtBr(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
}

export const BlogPublicView: React.FC<BlogPublicViewProps> = ({
  activeSlug,
  onSelectSlug,
  onStartFreeAssessment,
  onBackHome
}) => {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');

  const fetchPosts = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/blog');
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível carregar os artigos.');
        return;
      }
      setPosts(Array.isArray(data.posts) ? data.posts : []);
    } catch {
      setError('Falha de conexão ao carregar o Blog EmagreSLIM.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchPosts();
  }, []);

  const categories = useMemo(() => {
    const unique = new Set<string>();
    for (const p of posts) {
      if (p.category?.trim()) unique.add(p.category.trim());
    }
    return ['Todas', ...Array.from(unique)];
  }, [posts]);

  const filteredPosts = useMemo(() => {
    if (selectedCategory === 'Todas') return posts;
    return posts.filter(p => p.category === selectedCategory);
  }, [posts, selectedCategory]);

  const activePost = useMemo(() => {
    if (!activeSlug) return null;
    return posts.find(p => p.slug === activeSlug) || null;
  }, [posts, activeSlug]);

  if (loading) {
    return (
      <section className="max-w-4xl mx-auto py-16 text-center space-y-3">
        <RefreshCw className="w-6 h-6 text-[#03422A] animate-spin mx-auto" />
        <p className="text-sm text-stone-600">Carregando artigos do Blog EmagreSLIM...</p>
      </section>
    );
  }

  if (error) {
    return (
      <section className="max-w-2xl mx-auto bg-white border border-stone-200 rounded-2xl p-8 text-center space-y-4">
        <p className="text-sm text-rose-700 font-medium">{error}</p>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => void fetchPosts()}
            className="px-4 py-2 rounded-xl bg-[#03422A] text-white text-xs font-semibold"
          >
            Tentar novamente
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-700"
          >
            Voltar ao início
          </button>
        </div>
      </section>
    );
  }

  // Visualização de Artigo Completo (/blog/:slug)
  if (activeSlug) {
    if (!activePost) {
      return (
        <section className="max-w-2xl mx-auto bg-white border border-stone-200 rounded-2xl p-8 text-center space-y-4">
          <h2 className="text-2xl font-serif font-semibold text-stone-900">
            Artigo não encontrado
          </h2>
          <p className="text-sm text-stone-600">
            O conteúdo procurado pode ter sido movido ou removido.
          </p>
          <button
            type="button"
            onClick={() => onSelectSlug(null)}
            className="px-5 py-2.5 rounded-xl bg-[#03422A] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Ver todos os artigos</span>
          </button>
        </section>
      );
    }

    const paragraphs = activePost.content
      .split(/\n{2,}/)
      .map(block => block.trim())
      .filter(Boolean);

    return (
      <article className="max-w-3xl mx-auto space-y-8">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => onSelectSlug(null)}
            className="text-xs font-semibold text-stone-600 hover:text-[#03422A] inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Voltar para o Blog EmagreSLIM</span>
          </button>
          <span className="text-xs font-semibold text-[#03422A]">{activePost.category}</span>
        </div>

        <header className="space-y-4">
          <h1 className="text-3xl sm:text-4xl font-serif font-semibold text-stone-900 leading-tight text-balance">
            {activePost.title}
          </h1>
          <p className="text-base text-stone-600 leading-relaxed">{activePost.excerpt}</p>
          <div className="flex flex-wrap items-center gap-4 text-xs text-stone-500 pt-2 border-t border-stone-200">
            <span className="inline-flex items-center gap-1.5">
              <User className="w-3.5 h-3.5" />
              <span>{activePost.authorName || 'Equipe Clínica EmagreSLIM'}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>{formatDatePtBr(activePost.publishedAt)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>{estimateReadingMinutes(activePost.content)} min de leitura</span>
            </span>
          </div>
        </header>

        {activePost.coverImageUrl && (
          <div className="rounded-2xl overflow-hidden border border-stone-200 bg-stone-100">
            <img
              src={activePost.coverImageUrl}
              alt={activePost.title}
              className="w-full max-h-[420px] object-cover"
            />
          </div>
        )}

        <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 space-y-5 text-sm sm:text-base text-stone-800 leading-relaxed">
          {paragraphs.map((paragraph, idx) => (
            <p key={idx} className="whitespace-pre-line">
              {paragraph}
            </p>
          ))}
        </div>

        <div className="bg-[#03422A] text-white rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-xl">
            <span className="text-xs font-semibold text-[#A3E635]">
              Método EmagreSLIM · Nutrição Real
            </span>
            <h3 className="text-xl sm:text-2xl font-serif font-semibold">
              Quer descobrir sua faixa calórica e barreira principal gratuitamente?
            </h3>
            <p className="text-xs sm:text-sm text-emerald-100/90 leading-relaxed">
              Faça sua avaliação inicial gratuita em 2 minutos e receba seu mapa de hidratação, gasto energético e plano de ação.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartFreeAssessment}
            className="px-5 py-3 rounded-xl bg-white text-[#03422A] hover:bg-emerald-50 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0"
          >
            <span>Fazer avaliação gratuita</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </article>
    );
  }

  // Listagem Editorial do Blog (/blog)
  return (
    <section className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#03422A]">
            <BookOpen className="w-4 h-4" />
            <span>Blog EmagreSLIM · Educação Nutricional Diária</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-serif font-semibold text-stone-900 leading-tight">
            Nutrição prática, sem extremismos e feita para a rotina real
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            Conteúdos objetivos sobre saciedade, controle da fome noturna, substituições caseiras e constância no emagrecimento.
          </p>
        </div>

        <button
          type="button"
          onClick={onStartFreeAssessment}
          className="px-5 py-3 rounded-xl bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0"
        >
          <span>Iniciar avaliação gratuita</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Filtro de Categorias */}
      {categories.length > 2 && (
        <div className="flex flex-wrap items-center gap-2">
          {categories.map(cat => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#03422A] text-white border-[#03422A]'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-stone-300'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {filteredPosts.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-stone-800">
            Nenhum artigo publicado nesta categoria ainda.
          </p>
          <p className="text-xs text-stone-500">
            Em breve novos conteúdos da equipe EmagreSLIM estarão disponíveis aqui.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredPosts.map(post => (
            <article
              key={post.id}
              onClick={() => onSelectSlug(post.slug)}
              className="group cursor-pointer bg-white border border-stone-200 hover:border-[#03422A]/40 rounded-2xl overflow-hidden flex flex-col transition-all shadow-xs hover:shadow-sm"
            >
              {post.coverImageUrl ? (
                <div className="h-44 bg-stone-100 overflow-hidden">
                  <img
                    src={post.coverImageUrl}
                    alt={post.title}
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                  />
                </div>
              ) : (
                <div className="h-36 bg-linear-to-br from-[#03422A] to-[#0b5c3d] p-5 flex flex-col justify-between text-white">
                  <span className="text-[11px] font-semibold text-[#A3E635]">
                    {post.category}
                  </span>
                  <span className="text-xs text-emerald-100/80">
                    EMAGRESLIM · Artigo Editorial
                  </span>
                </div>
              )}

              <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-stone-500">
                    <span className="font-semibold text-[#03422A]">{post.category}</span>
                    <span>{formatDatePtBr(post.publishedAt)}</span>
                  </div>
                  <h2 className="text-lg font-serif font-semibold text-stone-900 group-hover:text-[#03422A] leading-snug">
                    {post.title}
                  </h2>
                  <p className="text-xs text-stone-600 leading-relaxed line-clamp-3">
                    {post.excerpt}
                  </p>
                </div>

                <div className="pt-3 border-t border-stone-100 flex items-center justify-between text-xs font-semibold text-[#03422A]">
                  <span>Ler artigo completo</span>
                  <span className="text-[11px] text-stone-400 font-normal">
                    {estimateReadingMinutes(post.content)} min
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
