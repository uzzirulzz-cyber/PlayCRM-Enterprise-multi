// server/requestValidation/domains.ts — multi-domain CRM integration and
// event-ingest request validation extracted verbatim from the former
// server/requestValidation.ts monolith.
import type { DomainEventType } from '../../src/types.ts';
import type { RequestValidation } from './types.ts';
import { isBoundedString, isMemberOf, invalid, isRecord, valid } from './types.ts';

/* ------------------------------------------------------------------ */
/* Multi-domain CRM integration request validation                    */
/* ------------------------------------------------------------------ */

export const DOMAIN_EVENT_TYPES: readonly DomainEventType[] = [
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
] as const;

export interface DomainIntegrationRequest {
  source_id: string;
  name: string;
  business_identity?: string;
  active?: boolean;
  permitted_event_types?: DomainEventType[];
  secret?: string;
}

export function parseDomainIntegrationInput(input: unknown): RequestValidation<DomainIntegrationRequest> {
  if (!isRecord(input)) return invalid('Request body must be a JSON object.');

  const source_id = input.source_id;
  if (!isBoundedString(source_id, 64, false) || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(source_id)) {
    return invalid('source_id must be a non-empty lowercase slug (letters, numbers, hyphens).');
  }

  const name = input.name;
  if (!isBoundedString(name, 120, false)) {
    return invalid('name must be a non-empty string of at most 120 characters.');
  }

  let business_identity: string | undefined;
  if (input.business_identity !== undefined) {
    if (!isBoundedString(input.business_identity, 200, true)) {
      return invalid('business_identity must be a string of at most 200 characters.');
    }
    business_identity = input.business_identity.trim() || undefined;
  }

  let active: boolean | undefined;
  if (input.active !== undefined) {
    if (typeof input.active !== 'boolean') return invalid('active must be a boolean.');
    active = input.active;
  }

  let permitted_event_types: DomainEventType[] | undefined;
  if (input.permitted_event_types !== undefined) {
    if (!Array.isArray(input.permitted_event_types)) {
      return invalid('permitted_event_types must be an array.');
    }
    for (const eventType of input.permitted_event_types) {
      if (!isMemberOf(eventType, DOMAIN_EVENT_TYPES)) {
        return invalid(`Unsupported event type: ${String(eventType)}.`);
      }
    }
    permitted_event_types = input.permitted_event_types as DomainEventType[];
  }

  let secret: string | undefined;
  if (input.secret !== undefined) {
    if (!isBoundedString(input.secret, 256, false)) {
      return invalid('secret must be a non-empty string of at most 256 characters.');
    }
    secret = input.secret;
  }

  return valid({
    source_id,
    name: name.trim(),
    ...(business_identity !== undefined ? { business_identity } : {}),
    ...(active !== undefined ? { active } : {}),
    ...(permitted_event_types !== undefined ? { permitted_event_types } : {}),
    ...(secret !== undefined ? { secret } : {}),
  });
}

export interface DomainEventIngestRequest {
  event_id: string;
  event_type: DomainEventType;
  source_domain: string;
  source_site?: string;
  occurred_at?: string;
  customer_id?: string;
  lead_id?: string;
  payload?: Record<string, unknown>;
}

export function parseDomainEventIngest(input: unknown): RequestValidation<DomainEventIngestRequest> {
  if (!isRecord(input)) return invalid('Request body must be a JSON object.');

  const event_id = input.event_id;
  if (!isBoundedString(event_id, 128, false)) {
    return invalid('event_id must be a non-empty string of at most 128 characters.');
  }

  const event_type = input.event_type;
  if (!isMemberOf(event_type, DOMAIN_EVENT_TYPES)) {
    return invalid('event_type must be a supported CRM event type.');
  }

  const source_domain = input.source_domain;
  if (
    !isBoundedString(source_domain, 253, false) ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(source_domain)
  ) {
    return invalid('source_domain must be a non-empty lowercase slug (letters, numbers, hyphens).');
  }

  let source_site: string | undefined;
  if (input.source_site !== undefined) {
    if (!isBoundedString(input.source_site, 500, true)) {
      return invalid('source_site must be a string of at most 500 characters.');
    }
    source_site = input.source_site.trim() || undefined;
  }

  let occurred_at: string;
  if (input.occurred_at !== undefined) {
    if (!isBoundedString(input.occurred_at, 64, false)) {
      return invalid('occurred_at must be a non-empty ISO-8601 timestamp.');
    }
    occurred_at = input.occurred_at.trim();
  } else {
    occurred_at = new Date().toISOString();
  }

  let customer_id: string | undefined;
  if (input.customer_id !== undefined) {
    if (!isBoundedString(input.customer_id, 128, true)) {
      return invalid('customer_id must be a string of at most 128 characters.');
    }
    customer_id = input.customer_id.trim() || undefined;
  }

  let lead_id: string | undefined;
  if (input.lead_id !== undefined) {
    if (!isBoundedString(input.lead_id, 128, true)) {
      return invalid('lead_id must be a string of at most 128 characters.');
    }
    lead_id = input.lead_id.trim() || undefined;
  }

  let payload: Record<string, unknown> | undefined;
  if (input.payload !== undefined) {
    if (!isRecord(input.payload)) {
      return invalid('payload must be a JSON object.');
    }
    payload = input.payload;
  }

  return valid({
    event_id,
    event_type,
    source_domain,
    ...(source_site !== undefined ? { source_site } : {}),
    occurred_at,
    ...(customer_id !== undefined ? { customer_id } : {}),
    ...(lead_id !== undefined ? { lead_id } : {}),
    ...(payload !== undefined ? { payload } : {}),
  });
}
