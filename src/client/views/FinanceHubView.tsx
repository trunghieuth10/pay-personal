import React, { useEffect, useState } from 'react';
import { CreditCard, HandCoins, Landmark, PiggyBank, Wallet } from 'lucide-react';
import { BankAccountsPanel } from '../components/BankAccountsPanel';
import type { ToastTone } from '../components/Toast';
import CreditCardsView from './CreditCardsView';
import DebtsView from './DebtsView';
import SavingsBooksView from './SavingsBooksView';
import WalletsView from './WalletsView';

export type FinanceSection = 'accounts' | 'wallets' | 'credit-cards' | 'savings' | 'debts';

interface FinanceHubViewProps {
  refreshTrigger: number;
  initialSection?: FinanceSection;
  onSectionChange?: (section: FinanceSection) => void;
  onTransactionCreated?: () => void;
  onInspectTransaction?: (id: number) => void;
  onAccountsChanged?: () => void;
  notify: (msg: string, type?: ToastTone) => void;
}

export function FinanceHubView({
  refreshTrigger,
  initialSection = 'accounts',
  onSectionChange,
  onTransactionCreated,
  onInspectTransaction,
  onAccountsChanged,
  notify,
}: FinanceHubViewProps) {
  const [subTab, setSubTab] = useState<FinanceSection>(initialSection);

  useEffect(() => {
    setSubTab(initialSection);
  }, [initialSection]);

  const selectTab = (next: FinanceSection) => {
    setSubTab(next);
    onSectionChange?.(next);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <div className="segmented" role="tablist" aria-label="Tài chính, Ví, Thẻ & Vay nợ">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'accounts'}
            className={subTab === 'accounts' ? 'is-active' : ''}
            onClick={() => selectTab('accounts')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Landmark size={14} aria-hidden="true" />
            <span>Tài khoản ngân hàng</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'wallets'}
            className={subTab === 'wallets' ? 'is-active' : ''}
            onClick={() => selectTab('wallets')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Wallet size={14} aria-hidden="true" />
            <span>Ví tiền &amp; Ví điện tử</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'credit-cards'}
            className={subTab === 'credit-cards' ? 'is-active' : ''}
            onClick={() => selectTab('credit-cards')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <CreditCard size={14} aria-hidden="true" />
            <span>Thẻ tín dụng</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'savings'}
            className={subTab === 'savings' ? 'is-active' : ''}
            onClick={() => selectTab('savings')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <PiggyBank size={14} aria-hidden="true" />
            <span>Sổ tiết kiệm</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'debts'}
            className={subTab === 'debts' ? 'is-active' : ''}
            onClick={() => selectTab('debts')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <HandCoins size={14} aria-hidden="true" />
            <span>Quản lý vay / nợ</span>
          </button>
        </div>
      </div>

      {subTab === 'accounts' && (
        <BankAccountsPanel
          refreshTrigger={refreshTrigger}
          onChanged={onAccountsChanged}
        />
      )}

      {subTab === 'wallets' && (
        <WalletsView
          refreshTrigger={refreshTrigger}
          onTransactionCreated={onTransactionCreated}
          onInspectTransaction={onInspectTransaction}
          notify={notify}
        />
      )}

      {subTab === 'credit-cards' && (
        <CreditCardsView
          refreshTrigger={refreshTrigger}
          onTransactionCreated={onTransactionCreated}
          onInspectTransaction={onInspectTransaction}
          onOpenAccountSettings={() => selectTab('accounts')}
          notify={notify}
        />
      )}

      {subTab === 'savings' && (
        <SavingsBooksView
          refreshTrigger={refreshTrigger}
          onTransactionCreated={onTransactionCreated}
          onInspectTransaction={onInspectTransaction}
          notify={notify}
        />
      )}

      {subTab === 'debts' && (
        <DebtsView
          refreshTrigger={refreshTrigger}
          onTransactionCreated={onTransactionCreated}
          onOpenSettings={() => selectTab('accounts')}
        />
      )}
    </div>
  );
}
