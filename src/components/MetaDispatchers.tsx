import { errorMessage } from '../lib/errorMessage';
import React, { useEffect, useState } from 'react';
import { Activity, Database, Loader2, MessageSquare, Send } from 'lucide-react';
import { api } from '../lib/api';
import type { MetaCapiDispatchResult, MetaOverview, MetaWhatsAppSendResult } from '../types';

import type { MetaBusinessPanelProps } from './MetaBusinessPanel';
export function MetaDispatchers({
  overview,
  onRefreshState,
  onNotify,
}: MetaBusinessPanelProps & { overview: MetaOverview | null }) {
  // Conversions API Dispatcher state
  const [datasetId, setDatasetId] = useState('');
  const [eventName, setEventName] = useState('Purchase');
  const [eventValue, setEventValue] = useState('49.00');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone] = useState('');
  const [actionSource, setActionSource] = useState('website');
  const [testEventCode, setTestEventCode] = useState('');
  const [capiSending, setCapiSending] = useState(false);
  const [capiResult, setCapiResult] = useState<MetaCapiDispatchResult | null>(null);

  // WhatsApp Cloud API Dispatcher state
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [waTo, setWaTo] = useState('');
  const [waMode, setWaMode] = useState<'text' | 'template'>('template');
  const [waBody, setWaBody] = useState('');
  const [waTemplateName, setWaTemplateName] = useState('hello_world');
  const [waSending, setWaSending] = useState(false);
  const [waResult, setWaResult] = useState<MetaWhatsAppSendResult | null>(null);

  useEffect(() => {
    if (!overview) return;
    if (overview.configuredIds.datasetId) {
      setDatasetId((d) => d || overview.configuredIds.datasetId);
    }
    if (overview.configuredIds.waPhoneNumberId) {
      setPhoneNumberId((p) => p || overview.configuredIds.waPhoneNumberId);
    }
  }, [overview]);
  const handleDispatchCapi = async (e: React.FormEvent) => {
    e.preventDefault();
    setCapiSending(true);
    setCapiResult(null);
    try {
      const res = await api.sendMetaCapiEvent({
        datasetId: datasetId.trim(),
        eventName,
        value: Number(eventValue) || 0,
        currency: 'USD',
        email: customerEmail.trim() || undefined,
        phone: customerPhone.trim() || undefined,
        actionSource,
        testEventCode: testEventCode.trim() || undefined,
      });
      setCapiResult(res);
      await onRefreshState?.();
      if (res.ok) {
        onNotify?.(
          'success',
          `Conversions API event ${res.eventName} accepted (${res.eventsReceived} received).`,
        );
      }
    } catch (err: unknown) {
      onNotify?.('error', errorMessage(err, 'Conversions API dispatch failed.'));
    } finally {
      setCapiSending(false);
    }
  };

  const handleSendWhatsAppCloud = async (e: React.FormEvent) => {
    e.preventDefault();
    setWaSending(true);
    setWaResult(null);
    try {
      const res = await api.sendMetaWhatsAppMessage({
        phoneNumberId: phoneNumberId.trim(),
        to: waTo.trim(),
        mode: waMode,
        body: waMode === 'text' ? waBody.trim() : undefined,
        templateName: waMode === 'template' ? waTemplateName.trim() : undefined,
        languageCode: 'en_US',
      });
      setWaResult(res);
      await onRefreshState?.();
      if (res.ok) {
        onNotify?.('success', `WhatsApp Cloud API message queued (${res.messageId || 'accepted'}).`);
      }
    } catch (err: unknown) {
      const result = (err as { data?: MetaWhatsAppSendResult }).data;
      if (result?.ok === false) setWaResult(result);
      onNotify?.('error', errorMessage(err, 'WhatsApp Cloud API send failed.'));
    } finally {
      setWaSending(false);
    }
  };

  const selectedSender = overview?.verifiedWabas
    .flatMap((waba) => waba.phoneNumbers.map((phone) => ({ ...phone, wabaId: waba.id })))
    .find((phone) => phone.id === phoneNumberId.trim());

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 pt-1">
      {/* Conversions API Event Dispatcher */}
      <form
        onSubmit={handleDispatchCapi}
        className="pb-subtile rounded-xl p-3.5 space-y-2.5 border border-sky-400/15 text-xs"
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-bold text-white">
            <Database className="h-3.5 w-3.5 text-violet-400" />
            Conversions API (CAPI) Event Dispatcher
          </span>
          <span className="font-mono-num text-[10px] text-slate-400">SHA-256 PII + v27.0</span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={datasetId}
            onChange={(e) => setDatasetId(e.target.value)}
            placeholder="Dataset / Pixel ID (numeric)"
            className="rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <select
            value={eventName}
            onChange={(e) => setEventName(e.target.value)}
            className="rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
          >
            <option value="Purchase">Purchase</option>
            <option value="Lead">Lead</option>
            <option value="InitiateCheckout">InitiateCheckout</option>
            <option value="ViewContent">ViewContent</option>
            <option value="CompleteRegistration">CompleteRegistration</option>
            <option value="Contact">Contact</option>
          </select>
          <input
            type="number"
            step="0.01"
            min="0"
            value={eventValue}
            onChange={(e) => setEventValue(e.target.value)}
            placeholder="USD Value"
            className="rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <select
            value={actionSource}
            onChange={(e) => setActionSource(e.target.value)}
            className="rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
          >
            <option value="website">website</option>
            <option value="business_messaging">business_messaging</option>
            <option value="system_generated">system_generated</option>
            <option value="app">app</option>
          </select>
          <input
            type="email"
            value={customerEmail}
            onChange={(e) => setCustomerEmail(e.target.value)}
            placeholder="Customer Email (hashed server-side)"
            className="rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <input
            type="text"
            value={testEventCode}
            onChange={(e) => setTestEventCode(e.target.value)}
            placeholder="Optional Test Code (e.g. TEST12345)"
            className="rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[10.5px] text-slate-400">
            PII normalized &amp; SHA-256 hashed on PlayBeat server before Meta transmission.
          </span>
          <button
            type="submit"
            disabled={capiSending || !datasetId.trim() || !overview?.tokenConfigured}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-500 to-sky-500 px-3 py-1.5 text-[11px] font-bold text-white hover:brightness-110 disabled:opacity-45 cursor-pointer shrink-0"
          >
            {capiSending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Activity className="h-3.5 w-3.5" />
            )}
            <span>Dispatch CAPI Event</span>
          </button>
        </div>

        {capiResult && (
          <div
            className={`rounded-lg border px-2.5 py-2 text-[11px] font-mono-num ${
              capiResult.ok
                ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
            }`}
          >
            {capiResult.ok
              ? `Accepted ${capiResult.eventsReceived} event(s) · ID ${capiResult.eventId} · Trace ${capiResult.fbtraceId || '—'}`
              : `Meta Blocked (${capiResult.error?.code ?? '—'}/${capiResult.error?.subcode ?? '—'}): ${capiResult.error?.message}`}
          </div>
        )}
      </form>

      {/* WhatsApp Cloud API Live Dispatcher */}
      <form
        onSubmit={handleSendWhatsAppCloud}
        className="pb-subtile rounded-xl p-3.5 space-y-2.5 border border-sky-400/15 text-xs"
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-bold text-white">
            <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
            WhatsApp Cloud API Live Sender
          </span>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setWaMode('template')}
              className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                waMode === 'template' ? 'bg-emerald-500 text-[#031a0d]' : 'bg-[#071127] text-slate-300'
              }`}
            >
              Template
            </button>
            <button
              type="button"
              onClick={() => setWaMode('text')}
              className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                waMode === 'text' ? 'bg-emerald-500 text-[#031a0d]' : 'bg-[#071127] text-slate-300'
              }`}
            >
              Text
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={phoneNumberId}
            onChange={(e) => setPhoneNumberId(e.target.value)}
            placeholder="WA Phone Number ID (numeric)"
            className="rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
          <input
            type="text"
            value={waTo}
            onChange={(e) => setWaTo(e.target.value)}
            placeholder="Recipient Phone (E.164 e.g. 923001234567)"
            className="rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
        </div>

        {selectedSender && selectedSender.codeVerificationStatus !== 'VERIFIED' && (
          <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-100">
            Meta reports <strong>{selectedSender.codeVerificationStatus || 'registration pending'}</strong>{' '}
            for {selectedSender.displayPhoneNumber}. Complete phone verification and Cloud API registration in{' '}
            <a
              href={`https://business.facebook.com/wa/manage/phone-numbers/?waba_id=${selectedSender.wabaId}`}
              target="_blank"
              rel="noreferrer"
              className="font-bold text-amber-200 underline underline-offset-2"
            >
              Meta WhatsApp Manager
            </a>
            , then try again.
          </div>
        )}

        {waMode === 'template' ? (
          <input
            type="text"
            value={waTemplateName}
            onChange={(e) => setWaTemplateName(e.target.value)}
            placeholder="Approved Template Name (e.g. hello_world)"
            className="w-full rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
        ) : (
          <input
            type="text"
            value={waBody}
            onChange={(e) => setWaBody(e.target.value)}
            placeholder="WhatsApp Business message body (24h customer window)"
            className="w-full rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[10.5px] text-slate-400">
            Sends directly through graph.facebook.com/{overview?.graphApiVersion || 'v27.0'}.
          </span>
          <button
            type="submit"
            disabled={
              waSending ||
              !phoneNumberId.trim() ||
              !waTo.trim() ||
              !overview?.tokenConfigured ||
              (waMode === 'text' ? !waBody.trim() : !waTemplateName.trim())
            }
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-green-500 px-3 py-1.5 text-[11px] font-bold text-[#031a0d] hover:brightness-110 disabled:opacity-45 cursor-pointer shrink-0"
          >
            {waSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span>Send via Cloud API</span>
          </button>
        </div>

        {waResult && (
          <div
            className={`rounded-lg border px-2.5 py-2 text-[11px] font-mono-num ${
              waResult.ok
                ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
            }`}
          >
            {waResult.ok
              ? `Sent · Message ID ${waResult.messageId || '—'} · WA ID ${waResult.waId || waResult.to}`
              : `Meta Blocked (${waResult.error?.code ?? '—'}/${waResult.error?.subcode ?? '—'}): ${waResult.error?.message}`}
            {!waResult.ok && waResult.error?.code === 133010 && (
              <div className="mt-1 font-sans">
                Verify this sender and complete Cloud API registration in Meta WhatsApp Manager before
                retrying.
              </div>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
