import { errorMessage } from '../lib/errorMessage';
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Layers,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import { api } from '../lib/api';
import type { MetaOverview } from '../types';

import { MetaDispatchers } from './MetaDispatchers';
import { MetaAdsCreator } from './MetaAdsCreator';
export interface MetaBusinessPanelProps {
  onNotify?: (kind: 'success' | 'error', text: string) => void;
  onRefreshState?: () => Promise<void>;
}

type AssetFilter = 'ALL' | 'CHANNELS' | 'DATA' | 'APPS';

const REQUESTED_META_PERMISSIONS = [
  'ads_read',
  'ads_management',
  'business_management',
  'pages_read_engagement',
  'pages_show_list',
] as const;

export const MetaBusinessPanel: React.FC<MetaBusinessPanelProps> = ({ onNotify, onRefreshState }) => {
  const [overview, setOverview] = useState<MetaOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [assetFilter, setAssetFilter] = useState<AssetFilter>('ALL');

  const loadMeta = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getMetaOverview();
      setOverview(data);
    } catch (err: unknown) {
      onNotify?.('error', errorMessage(err, 'Unable to query Meta Business gateway.'));
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await api.syncMetaAssets();
      setOverview(res.overview);
      await onRefreshState?.();
      if (res.overview.graphStatus === 'verified') {
        onNotify?.(
          'success',
          `Verified Meta System User ${res.overview.systemUser.id} via Graph ${res.overview.graphApiVersion}.`,
        );
      } else {
        onNotify?.(
          'error',
          res.overview.graphError?.message
            ? `Meta Graph API returned: ${res.overview.graphError.message} (code ${res.overview.graphError.code ?? '—'})`
            : 'Configure META_ACCESS_TOKEN in Settings > Secrets to verify live Meta assets.',
        );
      }
    } catch (err: unknown) {
      onNotify?.('error', errorMessage(err, 'Meta Graph sync failed.'));
    } finally {
      setSyncing(false);
    }
  };

  const filteredDeclaredAssets = (overview?.declaredPortfolioAssets || []).filter((item) => {
    if (assetFilter === 'ALL') return true;
    if (assetFilter === 'CHANNELS') {
      return (
        item.category === 'Facebook Page' ||
        item.category === 'Instagram Account' ||
        item.category === 'WhatsApp Account' ||
        item.category === 'Messaging Account' ||
        item.category === 'Lead Access'
      );
    }
    if (assetFilter === 'DATA') {
      return item.category === 'Dataset' || item.category === 'Pixel' || item.category === 'Catalog';
    }
    return item.category === 'App' || item.category === 'Creative Folder';
  });

  const statusBadge = () => {
    if (!overview) return null;
    if (overview.graphStatus === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-bold text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          Graph {overview.graphApiVersion} Verified Live
        </span>
      );
    }
    if (overview.graphStatus === 'blocked') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-bold text-rose-200">
          <AlertTriangle className="h-3 w-3" />
          Graph API Blocked (code {overview.graphError?.code ?? 200}
          {overview.graphError?.subcode ? ` / ${overview.graphError.subcode}` : ''})
        </span>
      );
    }
    if (overview.graphStatus === 'unconfigured') {
      return (
        <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-bold text-amber-200">
          META_ACCESS_TOKEN Pending in Secrets
        </span>
      );
    }
    return (
      <span className="rounded-md border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-bold text-rose-200">
        Graph Diagnostic Error
      </span>
    );
  };

  return (
    <div className="pb-card rounded-2xl p-4 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/15 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-500/15 text-sky-300">
            <Globe className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-heading text-sm font-bold text-white">
                Meta Business Portfolio, Conversions API &amp; WhatsApp Cloud Gateway
              </h2>
              {statusBadge()}
            </div>
            <p className="font-mono-num text-[11px] text-slate-400">
              System User: {overview?.systemUser.name || 'Admin'} · ID{' '}
              {overview?.systemUser.id || '61594692800841'} ({overview?.systemUser.role || 'Admin access'})
              {overview?.tokenHashPrefix ? ` · Token ${overview.tokenHashPrefix}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleSync()}
          disabled={syncing || loading}
          className="flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing || loading ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Verifying Graph API...' : 'Verify Meta Graph API'}</span>
        </button>
      </div>

      {/* Live Meta Error / Remediation Banner */}
      {overview && overview.graphStatus !== 'verified' && (
        <div
          className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
            overview.graphStatus === 'blocked' || overview.graphStatus === 'error'
              ? 'border-rose-400/35 bg-rose-500/10 text-rose-100'
              : 'border-amber-400/30 bg-amber-500/10 text-amber-100'
          }`}
        >
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {overview.graphStatus === 'unconfigured'
                ? 'Server-Side META_ACCESS_TOKEN Not Set'
                : `Meta Graph API ${overview.graphApiVersion} Error: ${overview.graphError?.message || 'Access denied'}`}
            </span>
          </div>
          {overview.graphError && (
            <div className="font-mono-num text-[11px] text-rose-200/90">
              Endpoint: {overview.graphError.endpoint} · Type: {overview.graphError.type} · Code:{' '}
              {overview.graphError.code ?? '—'} · Subcode: {overview.graphError.subcode ?? '—'}
              {overview.graphError.fbtraceId ? ` · Trace: ${overview.graphError.fbtraceId}` : ''}
            </div>
          )}
          <p className="text-[11px] leading-relaxed opacity-90">
            {overview.graphStatus === 'blocked'
              ? 'Meta rejected this System User token with API access blocked (subcode 5258005). In Meta Business Manager, complete Business Verification / switch the assigned Meta App (e.g. Playbeat Digital or PB WA) to Live Mode with full WhatsApp, Catalog, Pages, and Ads permissions, generate a fresh System User token, and save it as META_ACCESS_TOKEN in Settings > Secrets.'
              : 'Add META_ACCESS_TOKEN (and optional META_WABA_ID, META_WA_PHONE_NUMBER_ID, META_DATASET_ID) in AI Studio Settings > Secrets so the PlayBeat server can authenticate against graph.facebook.com.'}
          </p>
        </div>
      )}

      {/* Meta access-token permissions */}
      <div className="pb-subtile rounded-xl p-3.5 space-y-2.5">
        <div>
          <h3 className="text-xs font-bold text-white">Access token permissions</h3>
          <p className="mt-1 text-[10.5px] leading-relaxed text-slate-400">
            Use a Meta System User access token with these permissions. Grant the matching business assets to that system user, then store the token in Settings &gt; Secrets.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {REQUESTED_META_PERMISSIONS.map((scope) => {
            const permission = overview?.permissions.find((item) => item.permission === scope);
            const status = permission?.status === 'granted'
              ? 'Granted'
              : permission
                ? permission.status
                : overview?.tokenConfigured
                  ? 'Not returned'
                  : 'Not checked';
            return (
              <div key={scope} className="rounded-lg bg-[#071127] px-2.5 py-2">
                <div className="font-mono-num text-[10px] text-sky-200">{scope}</div>
                <div className={`mt-1 text-[10px] font-semibold ${status === 'Granted' ? 'text-emerald-300' : 'text-amber-200'}`}>
                  {status}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Resolved Server / KV Endpoint Configuration */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        <div className="pb-subtile rounded-xl p-3">
          <div className="text-slate-400">Resolved WABA ID</div>
          <div className="font-mono-num mt-1 font-bold text-white truncate">
            {overview?.configuredIds.wabaId || 'Not returned / Pending'}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400 truncate">
            Source: {overview?.configuredIds.source || '—'}
          </div>
        </div>
        <div className="pb-subtile rounded-xl p-3">
          <div className="text-slate-400">Resolved WA Phone Number ID</div>
          <div className="font-mono-num mt-1 font-bold text-white truncate">
            {overview?.configuredIds.waPhoneNumberId || 'Not returned / Pending'}
          </div>
          <div className="mt-0.5 text-[10px] text-emerald-300">
            {overview?.verifiedWabas.reduce((acc, w) => acc + w.phoneNumbers.length, 0) || 0} Graph-verified
            numbers
          </div>
        </div>
        <div className="pb-subtile rounded-xl p-3">
          <div className="text-slate-400">Conversions Dataset / Pixel ID</div>
          <div className="font-mono-num mt-1 font-bold text-white truncate">
            {overview?.configuredIds.datasetId || overview?.configuredIds.pixelId || 'Not returned / Pending'}
          </div>
          <div className="mt-0.5 text-[10px] text-sky-300 truncate">
            {overview?.verifiedDataset
              ? `Live: ${overview.verifiedDataset.name}`
              : 'SHA-256 PII Hashing Ready'}
          </div>
        </div>
        <div className="pb-subtile rounded-xl p-3">
          <div className="text-slate-400">Graph Verified Entities</div>
          <div className="font-mono-num mt-1 font-bold text-white">
            {overview?.verifiedPages.length || 0} Pages · {overview?.verifiedWabas.length || 0} WABAs ·{' '}
            {overview?.verifiedApps.length || 0} Apps · {overview?.verifiedCatalogs.length || 0} Catalogs
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            {overview?.permissions.filter((p) => p.status === 'granted').length || 0} granted Graph
            permissions
          </div>
        </div>
      </div>

      {/* Live Verified Graph Results (Only Shown When Graph API Returns True Entities) */}
      {overview &&
        (overview.verifiedPages.length > 0 ||
          overview.verifiedWabas.length > 0 ||
          overview.verifiedCatalogs.length > 0) && (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3 text-xs">
            <div className="pb-subtile rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>Verified Pages &amp; Instagram ({overview.verifiedPages.length})</span>
              </div>
              {overview.verifiedPages.map((pg) => (
                <div key={pg.id} className="rounded-lg bg-[#071127] px-2.5 py-2 space-y-0.5">
                  <div className="font-semibold text-white">{pg.name}</div>
                  <div className="font-mono-num text-[10px] text-sky-300">Page ID: {pg.id}</div>
                  {pg.instagramAccount && (
                    <div className="font-mono-num text-[10px] text-violet-300">
                      IG @{pg.instagramAccount.username} · {pg.instagramAccount.id}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="pb-subtile rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
                <span>Verified WhatsApp WABAs ({overview.verifiedWabas.length})</span>
              </div>
              {overview.verifiedWabas.map((waba) => (
                <div key={waba.id} className="rounded-lg bg-[#071127] px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{waba.name}</span>
                    <span className="font-mono-num text-[10px] text-emerald-300">{waba.id}</span>
                  </div>
                  {waba.phoneNumbers.map((pn) => (
                    <div key={pn.id} className="font-mono-num text-[10px] text-slate-300">
                      {pn.displayPhoneNumber} ({pn.verifiedName}) · {pn.id}
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <div className="pb-subtile rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <ShoppingBag className="h-3.5 w-3.5 text-sky-400" />
                <span>Verified Product Catalogs ({overview.verifiedCatalogs.length})</span>
              </div>
              {overview.verifiedCatalogs.map((cat) => (
                <div key={cat.id} className="rounded-lg bg-[#071127] px-2.5 py-2">
                  <div className="font-semibold text-white">{cat.name}</div>
                  <div className="font-mono-num text-[10px] text-sky-300">
                    ID {cat.id}
                    {typeof cat.productCount === 'number' ? ` · ${cat.productCount} products` : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

      {/* Admin's Business Suite assignments with live Graph verification where available. */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Layers className="h-3.5 w-3.5 text-sky-400" />
            <span>
              System User {overview?.systemUser.id || '61594692800841'} Portfolio Asset Scope (
              {filteredDeclaredAssets.length})
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['ALL', 'All Assets'],
                ['CHANNELS', 'Pages, IG & WhatsApp'],
                ['DATA', 'Datasets, Pixels & Catalogs'],
                ['APPS', 'Apps & Creative'],
              ] as Array<[AssetFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setAssetFilter(key)}
                className={`rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                  assetFilter === key
                    ? 'bg-sky-500 text-[#041024]'
                    : 'border border-sky-400/15 bg-[#08132c] text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredDeclaredAssets.some((asset) => asset.verificationStatus === 'assigned_in_meta') && (
          <p className="mb-2 text-[10.5px] leading-relaxed text-slate-400">
            Meta Assigned confirms the assignment in Business Suite. Only Verified Live confirms that the
            current Graph API token returned the asset ID.
          </p>
        )}

        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4 max-h-52 overflow-y-auto pr-1">
          {filteredDeclaredAssets.map((asset, idx) => (
            <div
              key={`${asset.category}-${asset.name}-${idx}`}
              className="rounded-lg border border-sky-400/15 bg-[#08132c] px-2.5 py-2 text-[11px] flex flex-col justify-between gap-1"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-semibold text-sky-300 truncate">{asset.category}</span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                    asset.verificationStatus === 'verified_live'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : asset.verificationStatus === 'assigned_in_meta'
                        ? 'bg-sky-500/15 text-sky-200'
                        : 'bg-amber-500/15 text-amber-200'
                  }`}
                >
                  {asset.verificationStatus === 'verified_live'
                    ? 'Verified Live'
                    : asset.verificationStatus === 'assigned_in_meta'
                      ? 'Meta Assigned'
                      : 'Unverified'}
                </span>
              </div>
              <div className="font-semibold text-white truncate">{asset.name}</div>
              <div className="font-mono-num text-[10px] text-slate-400 truncate">
                {asset.verifiedId
                  ? `ID ${asset.verifiedId} · ${asset.accessLevel}`
                  : asset.verificationStatus === 'assigned_in_meta'
                    ? `Business Suite · ${asset.accessLevel}`
                    : asset.accessLevel}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live Dispatchers: Meta Conversions API & WhatsApp Cloud API */}
      <MetaDispatchers overview={overview} onNotify={onNotify} onRefreshState={onRefreshState} />
      <MetaAdsCreator overview={overview} onNotify={onNotify} onRefreshState={onRefreshState} />
    </div>
  );
};
