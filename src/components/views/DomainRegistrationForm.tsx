import { errorMessage } from '../../lib/errorMessage';
import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { CrmDomainIntegration, DomainEventType } from '../../types';
import { api } from '../../lib/api';
import { initialRegistration, registrationPayload, toggleEvent } from '../../lib/domainRegistration';
const DOMAIN_EVENT_TYPES: DomainEventType[] = [
  'lead.created',
  'lead.updated',
  'customer.registered',
  'customer.updated',
  'enquiry.created',
  'quote.requested',
  'order.created',
  'order.paid',
  'payment.completed',
  'payment.failed',
  'refund.created',
  'message.received',
];

interface Props {
  disabled: boolean;
  onCreated: (domain: CrmDomainIntegration) => void;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}
export function DomainRegistrationForm({ onCreated, onNotify, disabled }: Props) {
  const [form, setForm] = useState(initialRegistration);
  const [registering, setRegistering] = useState(false);
  const payload = registrationPayload(form);
  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (disabled || registering || !payload) return;
    setRegistering(true);
    try {
      const { domain } = await api.createDomain(payload);
      setForm(initialRegistration());
      onCreated(domain);
      onNotify('success', 'Registered domain integration: ' + domain.name + '.');
    } catch (err: unknown) {
      onNotify('error', errorMessage(err, 'Failed to register domain integration.'));
    } finally {
      setRegistering(false);
    }
  }
  return (
    <div className="bg-[#0b1322]/60 border border-white/10 rounded-xl p-5">
      <div className="flex items-center gap-2 mb-4">
        <Plus className="h-4 w-4 text-sky-400" />
        <h3 className="text-sm font-semibold text-slate-300">Register a new website domain</h3>
      </div>
      <form onSubmit={handleRegister}>
        <fieldset disabled={registering || disabled} className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="col-span-4 md:col-span-2">
            <label htmlFor="domain-source_id" className="block text-xs font-medium text-slate-400 mb-1">
              Source ID
            </label>
            <input
              id="domain-source_id"
              name="source_id"
              placeholder="e.g. creedbixby"
              className="w-full px-3 py-2 rounded-lg bg-[#030912]/60 border border-white/10 text-sm text-slate-200 focus:ring-1 focus:ring-sky-400 outline-none"
              value={form.source_id}
              onChange={(e) => {
                setForm({ ...form, source_id: e.target.value });
              }}
            />
          </div>
          <div className="col-span-4 md:col-span-2">
            <label htmlFor="domain-name" className="block text-xs font-medium text-slate-400 mb-1">
              Name
            </label>
            <input
              id="domain-name"
              name="name"
              placeholder="e.g. Creed Bixby"
              className="w-full px-3 py-2 rounded-lg bg-[#030912]/60 border border-white/10 text-sm text-slate-200 focus:ring-1 focus:ring-sky-400 outline-none"
              value={form.name}
              onChange={(e) => {
                setForm({ ...form, name: e.target.value });
              }}
            />
          </div>
          <div className="md:col-span-2">
            <label
              htmlFor="domain-business_identity"
              className="block text-xs font-medium text-slate-400 mb-1"
            >
              Business identity
            </label>
            <input
              id="domain-business_identity"
              name="business_identity"
              placeholder="e.g. Creed Bixby Ltd"
              className="w-full px-3 py-2 rounded-lg bg-[#030912]/60 border border-white/10 text-sm text-slate-200 focus:ring-1 focus:ring-sky-400 outline-none"
              value={form.business_identity}
              onChange={(e) => {
                setForm({ ...form, business_identity: e.target.value });
              }}
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="domain-secret" className="block text-xs font-medium text-slate-400 mb-1">
              Domain secret
            </label>
            <input
              id="domain-secret"
              name="secret"
              type="password"
              autoComplete="new-password"
              placeholder="Bearer secret for event ingestion"
              className="w-full px-3 py-2 rounded-lg bg-[#030912]/60 border border-white/10 text-sm text-slate-200 focus:ring-1 focus:ring-sky-400 outline-none"
              value={form.secret}
              onChange={(e) => {
                setForm({ ...form, secret: e.target.value });
              }}
            />
            <p className="text-[10px] text-slate-500 mt-1">
              Use a unique, randomly generated secret. The server stores only a hash.
            </p>
          </div>
          <div className="md:col-span-4 flex items-end gap-2">
            <label className="flex items-center gap-2 cursor-pointer text-sm text-slate-300">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => {
                  setForm({ ...form, active: e.target.checked });
                }}
                className="rounded bg-[#030912] border border-white/20 text-sky-400 focus:ring-sky-400"
              />
              Active
            </label>
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-400 mb-1">Permitted event types</label>
            <div className="flex flex-wrap gap-2">
              {DOMAIN_EVENT_TYPES.map((t) => {
                const selected = form.permitted_event_types.includes(t);
                return (
                  <button
                    key={t}
                    aria-pressed={selected}
                    type="button"
                    onClick={() => {
                      setForm((prev) => toggleEvent(prev, t));
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs border transition-colors ${
                      selected
                        ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                        : 'bg-[#030912]/60 border-white/10 text-slate-400 hover:border-white/30'
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="md:col-span-4 flex justify-end">
            <button
              type="submit"
              disabled={registering || !payload}
              className="px-5 py-2.5 rounded-lg bg-sky-500 text-slate-900 font-semibold text-sm disabled:opacity-50 hover:bg-sky-400"
            >
              Register domain
            </button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}
