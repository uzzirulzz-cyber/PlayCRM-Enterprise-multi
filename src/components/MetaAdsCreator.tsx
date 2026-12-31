import { errorMessage } from '../lib/errorMessage';
import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Megaphone } from 'lucide-react';
import { api } from '../lib/api';
import type {
  MetaAdResourceInput,
  MetaAdResourceResult,
  MetaOverview,
} from '../types';
import type { MetaBusinessPanelProps } from './MetaBusinessPanel';

const inputClass =
  'w-full rounded-lg border border-sky-400/20 bg-[#071127] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none';
const labelClass = 'space-y-1 text-[10.5px] text-slate-300';

function TextField(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const { label, ...inputProps } = props;
  return (
    <label className={labelClass}>
      <span className="block">{label}</span>
      <input {...inputProps} className={inputClass} />
    </label>
  );
}

function ResourceResult({ result }: { result?: MetaAdResourceResult }) {
  if (!result) return null;
  return (
    <div
      className={`rounded-lg border px-2.5 py-2 text-[11px] font-mono-num ${
        result.ok
          ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
          : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
      }`}
    >
      {result.ok
        ? `Created paused ${result.resource} · ID ${result.id}`
        : `Meta rejected ${result.resource}: ${result.error?.message || 'Unknown error'}`}
    </div>
  );
}

export function MetaAdsCreator({
  overview,
  onNotify,
}: MetaBusinessPanelProps & { overview: MetaOverview | null }) {
  const [adAccountId, setAdAccountId] = useState('');
  const [pageId, setPageId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [adSetId, setAdSetId] = useState('');
  const [creativeId, setCreativeId] = useState('');
  const [campaignName, setCampaignName] = useState('PlayBeat Website Traffic');
  const [specialAdCategory, setSpecialAdCategory] =
    useState<Extract<MetaAdResourceInput, { resource: 'campaign' }>['specialAdCategory']>('NONE');
  const [adSetName, setAdSetName] = useState('Website visitors');
  const [dailyBudget, setDailyBudget] = useState('');
  const [bidAmount, setBidAmount] = useState('');
  const [country, setCountry] = useState('');
  const [creativeName, setCreativeName] = useState('Website link creative');
  const [destinationUrl, setDestinationUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [primaryText, setPrimaryText] = useState('');
  const [headline, setHeadline] = useState('');
  const [description, setDescription] = useState('');
  const [adName, setAdName] = useState('Website link ad');
  const [busy, setBusy] = useState<MetaAdResourceInput['resource'] | null>(null);
  const idempotencyKeys = useRef<Partial<Record<MetaAdResourceInput['resource'], { signature: string; key: string }>>>({});
  const [results, setResults] = useState<Partial<Record<MetaAdResourceInput['resource'], MetaAdResourceResult>>>({});

  useEffect(() => {
    if (overview?.configuredIds.pageId) {
      setPageId((current) => current || overview.configuredIds.pageId);
    }
  }, [overview?.configuredIds.pageId]);

  const createResource = async (payload: MetaAdResourceInput) => {
    const signature = JSON.stringify(payload);
    const previous = idempotencyKeys.current[payload.resource];
    const idempotencyKey = previous?.signature === signature ? previous.key : crypto.randomUUID();
    idempotencyKeys.current[payload.resource] = { signature, key: idempotencyKey };
    setBusy(payload.resource);
    try {
      const result = await api.createMetaAdResource(payload, idempotencyKey);
      setResults((current) => ({ ...current, [result.resource]: result }));
      if (result.ok) {
        delete idempotencyKeys.current[payload.resource];
        if (result.resource === 'campaign') setCampaignId(result.id);
        if (result.resource === 'adset') setAdSetId(result.id);
        if (result.resource === 'creative') setCreativeId(result.id);
        onNotify?.('success', `Created paused Meta ${result.resource} ${result.id}.`);
      } else {
        onNotify?.('error', result.error?.message || 'Meta Marketing API request failed.');
      }
    } catch (err: unknown) {
      const result = (err as { data?: MetaAdResourceResult }).data;
      if (result) setResults((current) => ({ ...current, [result.resource]: result }));
      onNotify?.('error', errorMessage(err, 'Meta Marketing API request failed.'));
    } finally {
      setBusy(null);
    }
  };

  const canCreate = Boolean(overview?.tokenConfigured && adAccountId.trim() && !busy);
  const buttonClass =
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-cyan-500 px-3 py-1.5 text-[11px] font-bold text-[#041024] hover:brightness-110 disabled:opacity-45 cursor-pointer';

  return (
    <section className="pb-subtile rounded-xl p-3.5 space-y-3 border border-sky-400/15 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 font-bold text-white">
            <Megaphone className="h-3.5 w-3.5 text-sky-300" />
            Meta Marketing API · Paused Draft Builder
          </h3>
          <p className="mt-1 max-w-3xl text-[10.5px] leading-relaxed text-slate-400">
            Creates a traffic campaign, ad set, link creative, and ad as separate steps. New campaigns,
            ad sets, and ads are created paused. Enter daily budget and bid in the smallest unit of the
            ad account currency (for example, cents for USD). Choose a special ad category when it applies.
          </p>
        </div>
        <span className="font-mono-num text-[10px] text-slate-400">
          Graph API {overview?.graphApiVersion || 'v27.0'}
        </span>
      </div>

      {!overview?.tokenConfigured && (
        <p className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-100">
          Add a Meta System User access token in Settings &gt; Secrets to enable draft creation.
        </p>
      )}

      <TextField
        label="Meta ad account ID (numbers only)"
        value={adAccountId}
        onChange={(event) => setAdAccountId(event.target.value)}
        inputMode="numeric"
        placeholder="For example: 123456789012345"
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createResource({
              resource: 'campaign',
              adAccountId: adAccountId.trim(),
              name: campaignName.trim(),
              specialAdCategory,
            });
          }}
          className="rounded-lg border border-sky-400/10 bg-[#071127]/70 p-3 space-y-2.5"
        >
          <h4 className="font-bold text-white">1 · Campaign</h4>
          <TextField label="Campaign name" value={campaignName} onChange={(event) => setCampaignName(event.target.value)} required maxLength={100} />
          <label className={labelClass}>
            <span className="block">Special ad category</span>
            <select
              value={specialAdCategory}
              onChange={(event) => setSpecialAdCategory(event.target.value as typeof specialAdCategory)}
              className={inputClass}
            >
              <option value="NONE">None</option>
              <option value="HOUSING">Housing</option>
              <option value="EMPLOYMENT">Employment</option>
              <option value="CREDIT">Credit</option>
              <option value="ISSUES_ELECTIONS_POLITICS">Issues, elections, or politics</option>
            </select>
          </label>
          <p className="text-[10px] text-slate-400">Objective: Traffic · API value OUTCOME_TRAFFIC · status PAUSED</p>
          <button type="submit" disabled={!canCreate || !campaignName.trim()} className={buttonClass}>
            {busy === 'campaign' && <Loader2 className="h-3 w-3 animate-spin" />}
            Create paused campaign
          </button>
          <ResourceResult result={results.campaign} />
        </form>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createResource({
              resource: 'adset',
              adAccountId: adAccountId.trim(),
              campaignId: campaignId.trim(),
              name: adSetName.trim(),
              dailyBudget: Number(dailyBudget),
              bidAmount: Number(bidAmount),
              country: country.trim().toUpperCase(),
            });
          }}
          className="rounded-lg border border-sky-400/10 bg-[#071127]/70 p-3 space-y-2.5"
        >
          <h4 className="font-bold text-white">2 · Ad set</h4>
          <TextField label="Campaign ID" value={campaignId} onChange={(event) => setCampaignId(event.target.value)} required inputMode="numeric" placeholder="Created in step 1" />
          <TextField label="Ad set name" value={adSetName} onChange={(event) => setAdSetName(event.target.value)} required maxLength={100} />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <TextField label="Daily budget (minor units)" type="number" min="1" step="1" value={dailyBudget} onChange={(event) => setDailyBudget(event.target.value)} required />
            <TextField label="Bid amount (minor units)" type="number" min="1" step="1" value={bidAmount} onChange={(event) => setBidAmount(event.target.value)} required />
            <TextField label="Target country code" value={country} onChange={(event) => setCountry(event.target.value)} required maxLength={2} placeholder="PK" />
          </div>
          <p className="text-[10px] text-slate-400">Optimization: LINK_CLICKS · Billing: IMPRESSIONS · status PAUSED</p>
          <button type="submit" disabled={!canCreate || !campaignId.trim() || !adSetName.trim() || !dailyBudget || !bidAmount || country.trim().length !== 2} className={buttonClass}>
            {busy === 'adset' && <Loader2 className="h-3 w-3 animate-spin" />}
            Create paused ad set
          </button>
          <ResourceResult result={results.adset} />
        </form>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createResource({
              resource: 'creative',
              adAccountId: adAccountId.trim(),
              pageId: pageId.trim(),
              name: creativeName.trim(),
              destinationUrl: destinationUrl.trim(),
              imageUrl: imageUrl.trim(),
              primaryText: primaryText.trim(),
              headline: headline.trim(),
              description: description.trim() || undefined,
            });
          }}
          className="rounded-lg border border-sky-400/10 bg-[#071127]/70 p-3 space-y-2.5"
        >
          <h4 className="font-bold text-white">3 · Link creative</h4>
          <TextField label="Facebook Page ID" value={pageId} onChange={(event) => setPageId(event.target.value)} required inputMode="numeric" />
          <TextField label="Creative name" value={creativeName} onChange={(event) => setCreativeName(event.target.value)} required maxLength={100} />
          <TextField label="Destination URL (HTTPS)" type="url" value={destinationUrl} onChange={(event) => setDestinationUrl(event.target.value)} required placeholder="https://example.com/offer" />
          <TextField label="Image URL (HTTPS)" type="url" value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} required placeholder="https://example.com/ad-image.jpg" />
          <TextField label="Primary text" value={primaryText} onChange={(event) => setPrimaryText(event.target.value)} required maxLength={2200} />
          <TextField label="Headline" value={headline} onChange={(event) => setHeadline(event.target.value)} required maxLength={200} />
          <TextField label="Description (optional)" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={200} />
          <p className="text-[10px] text-slate-400">Creates a link creative with a Learn More button and an unpublished Page post.</p>
          <button type="submit" disabled={!canCreate || !pageId.trim() || !destinationUrl.trim() || !imageUrl.trim() || !primaryText.trim() || !headline.trim()} className={buttonClass}>
            {busy === 'creative' && <Loader2 className="h-3 w-3 animate-spin" />}
            Create link creative
          </button>
          <ResourceResult result={results.creative} />
        </form>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createResource({
              resource: 'ad',
              adAccountId: adAccountId.trim(),
              adSetId: adSetId.trim(),
              creativeId: creativeId.trim(),
              name: adName.trim(),
            });
          }}
          className="rounded-lg border border-sky-400/10 bg-[#071127]/70 p-3 space-y-2.5"
        >
          <h4 className="font-bold text-white">4 · Ad</h4>
          <TextField label="Ad set ID" value={adSetId} onChange={(event) => setAdSetId(event.target.value)} required inputMode="numeric" placeholder="Created in step 2" />
          <TextField label="Creative ID" value={creativeId} onChange={(event) => setCreativeId(event.target.value)} required inputMode="numeric" placeholder="Created in step 3" />
          <TextField label="Ad name" value={adName} onChange={(event) => setAdName(event.target.value)} required maxLength={100} />
          <p className="text-[10px] text-slate-400">Status: PAUSED · Review and enable the ad later in Ads Manager.</p>
          <button type="submit" disabled={!canCreate || !adSetId.trim() || !creativeId.trim() || !adName.trim()} className={buttonClass}>
            {busy === 'ad' && <Loader2 className="h-3 w-3 animate-spin" />}
            Create paused ad
          </button>
          <ResourceResult result={results.ad} />
        </form>
      </div>
    </section>
  );
}
