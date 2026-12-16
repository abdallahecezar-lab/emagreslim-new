import React from 'react';
import emagreslimLogo from '../assets/images/emagreslim-logo.png';

export type AppTab =
  | 'dashboard'
  | 'lead_journey'
  | 'leads_crm'
  | 'nutritionist_panel'
  | 'blog_cms'
  | 'coupons_affiliates'
  | 'email_gtm_audit'
  | 'tech_architecture';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  leadsCount: number;
  pendingPaidQuestionnairesCount?: number;
  pendingReviewsCount: number;
  pendingPayoutsAndRefundsCount?: number;
  emailCount: number;
  onStartFreeQuiz: () => void;
  onOpenClientPortal: () => void;
  onOpenBlog?: () => void;
  isClientRoute: boolean;
  isBlogRoute?: boolean;
  isAdminAuthenticated: boolean;
  onExitAdmin: () => void;
  onLogoClick: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  leadsCount,
  pendingPaidQuestionnairesCount = 0,
  pendingReviewsCount,
  pendingPayoutsAndRefundsCount = 0,
  emailCount,
  onStartFreeQuiz,
  onOpenClientPortal,
  onOpenBlog,
  isClientRoute,
  isBlogRoute = false,
  isAdminAuthenticated,
  onExitAdmin,
  onLogoClick
}) => {
  return (
    <header className="bg-white border-b border-stone-200 sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onLogoClick}
          className="flex items-center shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#03422A]"
        >
          <img
            src={emagreslimLogo}
            alt="EmagreSLIM"
            className="h-9 sm:h-10 w-auto object-contain"
          />
        </button>

        {isAdminAuthenticated && (
          <nav className="flex items-center gap-5 overflow-x-auto no-scrollbar text-xs sm:text-sm font-medium">
            <button
              type="button"
              onClick={() => onSelectTab('dashboard')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'dashboard'
                  ? 'border-[#03422A] text-stone-900 font-semibold'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              Dashboard
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('lead_journey')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'lead_journey'
                  ? 'border-[#03422A] text-stone-900 font-semibold'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              Avaliação
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('leads_crm')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 tabular-nums inline-flex items-center gap-1.5 ${
                activeTab === 'leads_crm'
                  ? 'border-[#03422A] text-stone-900 font-semibold'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              <span>Cadastros ({leadsCount})</span>
              {pendingPaidQuestionnairesCount > 0 && (
                <span
                  title="Clientes pagos que ainda não concluíram o questionário"
                  className="px-1.5 py-0.5 rounded bg-amber-500 text-white text-[10px] font-bold leading-none"
                >
                  {pendingPaidQuestionnairesCount} pago{pendingPaidQuestionnairesCount > 1 ? 's' : ''} pendente{pendingPaidQuestionnairesCount > 1 ? 's' : ''}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('nutritionist_panel')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'nutritionist_panel'
                  ? 'border-[#03422A] text-stone-900 font-semibold'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              Painel Clínico ({pendingReviewsCount})
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('blog_cms')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'blog_cms'
                  ? 'border-[#03422A] text-stone-900 font-semibold'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              Blog
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('coupons_affiliates')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'coupons_affiliates'
                  ? 'border-[#03422A] text-stone-900 font-semibold'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              Cupons e Afiliados{pendingPayoutsAndRefundsCount > 0 ? ` (${pendingPayoutsAndRefundsCount})` : ''}
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('email_gtm_audit')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'email_gtm_audit'
                  ? 'border-[#03422A] text-stone-900 font-semibold'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              E-mail Mkt e GTM ({emailCount})
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('tech_architecture')}
              className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'tech_architecture'
                  ? 'border-[#03422A] text-stone-900 font-semibold'
                  : 'border-transparent text-stone-500 hover:text-stone-900'
              }`}
            >
              Arquitetura
            </button>
          </nav>
        )}

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {isAdminAuthenticated ? (
            <button
              type="button"
              onClick={onExitAdmin}
              className="px-3.5 py-2 rounded-lg border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold whitespace-nowrap"
            >
              Sair do Admin
            </button>
          ) : (
            <>
              {onOpenBlog && (
                <button
                  type="button"
                  onClick={onOpenBlog}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isBlogRoute
                      ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A]'
                      : 'border-transparent hover:bg-stone-100 text-stone-700'
                  }`}
                >
                  Blog
                </button>
              )}
              <button
                type="button"
                onClick={onOpenClientPortal}
                className={`px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isClientRoute
                    ? 'border-[#03422A] bg-[#03422A]/5 text-[#03422A]'
                    : 'border-stone-200 hover:bg-stone-50 text-stone-700'
                }`}
              >
                Área do Cliente
              </button>
              <button
                type="button"
                onClick={onStartFreeQuiz}
                className="px-4 py-2 rounded-lg bg-[#03422A] hover:bg-[#02311F] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Avaliação Grátis
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
