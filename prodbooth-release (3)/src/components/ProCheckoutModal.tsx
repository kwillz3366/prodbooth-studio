import React, { useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Crown,
  ExternalLink,
  Lock,
  Receipt,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { getAuthToken, getClientKey } from '../audio/cloudCollabClient';
import { ExclusiveProChain } from '../types/studio';

export type CheckoutTarget =
  | { kind: 'pro' }
  | { kind: 'chain'; chain: ExclusiveProChain };

interface BillingReceipt {
  id: string;
  item: string;
  amountUsd: number;
  method: string;
  date: string;
}

const BILLING_KEY = 'prodbooth_billing_v1';

function loadReceipts(): BillingReceipt[] {
  try {
    const raw = localStorage.getItem(BILLING_KEY);
    return raw ? (JSON.parse(raw) as BillingReceipt[]) : [];
  } catch {
    return [];
  }
}

interface ProCheckoutModalProps {
  target: CheckoutTarget;
  isProSubscriber: boolean;
  onClose: () => void;
  onCompleteProPurchase: (billingCycle: 'monthly' | 'annual') => void;
  onCancelProSubscription: () => void;
  onCompleteChainPurchase: (chain: ExclusiveProChain) => void;
  onNotify: (msg: string) => void;
}

export const ProCheckoutModal: React.FC<ProCheckoutModalProps> = ({
  target,
  isProSubscriber,
  onClose,
  onCompleteProPurchase,
  onCancelProSubscription,
  onCompleteChainPurchase,
  onNotify,
}) => {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [payMethod, setPayMethod] = useState<'card' | 'apple_pay' | 'link'>('card');
  const [cardName, setCardName] = useState('Jordan Producer');
  const [cardLast4, setCardLast4] = useState('4242');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<BillingReceipt[]>(loadReceipts);

  const stripeCheckoutUrl = (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_STRIPE_PRO_CHECKOUT_URL;

  const basePrice =
    target.kind === 'chain'
      ? target.chain.priceUsd
      : billingCycle === 'monthly'
        ? 9.99
        : 79.99;

  const discountMultiplier =
    appliedPromo === 'FOUNDER100' ? 0 : appliedPromo === 'PRODBOOTH50' ? 0.5 : 1;
  const finalPrice = Number((basePrice * discountMultiplier).toFixed(2));

  const handleApplyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (code === 'PRODBOOTH50' || code === 'FOUNDER100') {
      setAppliedPromo(code);
      onNotify(
        code === 'FOUNDER100'
          ? 'Founder comp code FOUNDER100 applied (100% off)!'
          : 'Promo code PRODBOOTH50 applied (50% off)!'
      );
    } else {
      onNotify('Invalid promo code. Try PRODBOOTH50 for 50% off.');
    }
  };

  const handleConfirmCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    const itemName =
      target.kind === 'chain'
        ? `${target.chain.name} (Lifetime Chain License)`
        : billingCycle === 'monthly'
          ? 'ProdBooth Pro Pass — Monthly'
          : 'ProdBooth Pro Pass — Annual';

    const methodLabel =
      payMethod === 'apple_pay'
        ? 'Apple Pay'
        : payMethod === 'link'
          ? 'Stripe Link'
          : `Card •••• ${cardLast4.slice(-4) || '4242'}`;

    try {
      const token = getAuthToken();
      const resp = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          targetKind: target.kind,
          chainId: target.kind === 'chain' ? target.chain.id : undefined,
          billingCycle,
          amountUsd: finalPrice,
          itemName,
          method: methodLabel,
          clientKey: getClientKey(),
          origin: typeof window !== 'undefined' ? window.location.origin : '',
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.mode === 'stripe_live' && data.checkoutUrl) {
          window.location.href = data.checkoutUrl;
          return;
        }
      }
    } catch {
      // fallback to local receipt activation if offline
    }

    const receipt: BillingReceipt = {
      id: `rcpt-${Date.now().toString().slice(-6)}`,
      item: itemName,
      amountUsd: finalPrice,
      method: methodLabel,
      date: new Date().toLocaleDateString(),
    };
    const nextReceipts = [receipt, ...receipts].slice(0, 8);
    setReceipts(nextReceipts);
    try {
      localStorage.setItem(BILLING_KEY, JSON.stringify(nextReceipts));
    } catch {
      // ignore storage quota
    }

    if (target.kind === 'chain') {
      onCompleteChainPurchase(target.chain);
    } else {
      onCompleteProPurchase(billingCycle);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700/80 bg-[#111521] text-xs text-slate-200 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#161a29] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Crown className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-black text-white">
              {target.kind === 'chain'
                ? `Unlock "${target.chain.name}"`
                : isProSubscriber
                  ? 'Manage ProdBooth Pro Pass'
                  : 'Upgrade to ProdBooth Pro Pass'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[82vh] overflow-auto p-5 space-y-4">
          {target.kind === 'pro' && isProSubscriber ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  ProdBooth Pro Pass is Active
                </div>
                <p className="mt-1 text-xs text-slate-300">
                  128-track sessions, Unlimited Hands-Off AI Producer, AI Vocal Harmonies, all 8 Signature Pro Chains, and 0%-fee distribution are unlocked.
                </p>
              </div>

              {receipts.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-[#0d1018] p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
                    <Receipt className="h-3.5 w-3.5 text-cyan-400" /> Recent Receipts
                  </div>
                  <div className="space-y-1.5">
                    {receipts.map((r) => (
                      <div key={r.id} className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          {r.item} ({r.method})
                        </span>
                        <span className="font-mono text-slate-200">
                          ${r.amountUsd.toFixed(2)} • {r.date}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  onClick={() => {
                    onCancelProSubscription();
                    onClose();
                  }}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 font-semibold text-rose-300 hover:bg-rose-500/20"
                >
                  Switch Back to Free Tier
                </button>
                <button
                  onClick={onClose}
                  className="rounded-lg bg-slate-800 px-4 py-2 font-bold text-white hover:bg-slate-700"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleConfirmCheckout} className="space-y-4">
              {/* Plan Selector */}
              {target.kind === 'pro' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setBillingCycle('monthly')}
                    className={`rounded-xl border p-3 text-left transition ${
                      billingCycle === 'monthly'
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-slate-800 bg-[#0d1018] hover:border-slate-700'
                    }`}
                  >
                    <div className="font-bold text-white">Monthly Pro Pass</div>
                    <div className="mt-1 text-lg font-black text-amber-300">$9.99/mo</div>
                    <div className="text-[10px] text-slate-400">Cancel anytime • Instant access</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('annual')}
                    className={`rounded-xl border p-3 text-left transition ${
                      billingCycle === 'annual'
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-slate-800 bg-[#0d1018] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">Annual Pro</span>
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                        SAVE 33%
                      </span>
                    </div>
                    <div className="mt-1 text-lg font-black text-amber-300">$79.99/yr</div>
                    <div className="text-[10px] text-slate-400">$6.66/mo billed yearly</div>
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-bold text-white">{target.chain.name}</div>
                      <div className="mt-0.5 text-[11px] text-slate-300">{target.chain.description}</div>
                    </div>
                    <div className="text-lg font-black text-amber-300">${target.chain.priceUsd}</div>
                  </div>
                </div>
              )}

              {/* Promo Code */}
              <div className="flex gap-2">
                <input
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)}
                  placeholder="Promo code (e.g. PRODBOOTH50)"
                  className="flex-1 rounded-lg border border-slate-700 bg-[#0b0e16] px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 font-bold text-slate-200 hover:bg-slate-700"
                >
                  Apply
                </button>
              </div>

              {/* Payment Method */}
              <div className="space-y-2.5 rounded-xl border border-slate-800 bg-[#0d1018] p-3.5">
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'card', label: 'Card', icon: CreditCard },
                    { id: 'apple_pay', label: 'Apple Pay', icon: Smartphone },
                    { id: 'link', label: 'Stripe Link', icon: Sparkles },
                  ].map((m) => {
                    const Icon = m.icon;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPayMethod(m.id as 'card' | 'apple_pay' | 'link')}
                        className={`flex items-center justify-center gap-1.5 rounded-lg border py-2 font-semibold transition ${
                          payMethod === m.id
                            ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                            : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        <span>{m.label}</span>
                      </button>
                    );
                  })}
                </div>

                {payMethod === 'card' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                    <input
                      value={cardName}
                      onChange={(e) => setCardName(e.target.value)}
                      placeholder="Cardholder Name"
                      required
                      className="rounded-lg border border-slate-700 bg-[#131826] px-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
                    />
                    <input
                      value={cardLast4}
                      onChange={(e) => setCardLast4(e.target.value)}
                      placeholder="Card Number (e.g. 4242 •••• 4242)"
                      required
                      className="rounded-lg border border-slate-700 bg-[#131826] px-3 py-2 font-mono text-xs text-white outline-none focus:border-cyan-400"
                    />
                  </div>
                )}
              </div>

              {/* Total + Submit */}
              <div className="flex items-center justify-between rounded-lg bg-slate-900/90 px-3 py-2 text-xs">
                <span className="text-slate-400">
                  Total due today {appliedPromo ? `(${appliedPromo} applied)` : ''}
                </span>
                <span className="text-base font-black text-white">${finalPrice.toFixed(2)}</span>
              </div>

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-3 text-xs font-black text-slate-950 shadow-lg hover:brightness-110"
              >
                <Lock className="h-3.5 w-3.5" />
                {target.kind === 'chain'
                  ? `Pay $${finalPrice.toFixed(2)} & Apply Chain Now`
                  : `Activate ProdBooth Pro ($${finalPrice.toFixed(2)})`}
              </button>

              {stripeCheckoutUrl && (
                <a
                  href={stripeCheckoutUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-cyan-300 hover:underline"
                >
                  Open Live Stripe Payment Link <ExternalLink className="h-3 w-3" />
                </a>
              )}

              <div className="flex items-center justify-center gap-1.5 text-[10px] text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Local sandbox checkout preview — connect <code>VITE_STRIPE_PRO_CHECKOUT_URL</code> for live Stripe billing.
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
