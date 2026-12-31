import { z } from 'zod';

export const metaCapiEventBody = z
  .object({
    datasetId: z.string().min(1, 'datasetId is required.'),
    eventName: z.string().min(1, 'eventName is required.').optional(),
    value: z.number().positive().optional(),
    currency: z.string().length(3, 'Currency must be a 3-letter ISO code.').optional(),
    email: z.string().email('Invalid email.').optional(),
    phone: z.string().min(1, 'Phone is required.').optional(),
    externalId: z.string().optional(),
    eventSourceUrl: z.string().url('Invalid event source URL.').optional(),
    actionSource: z.string().optional(),
    testEventCode: z.string().max(40, 'Test event code must be at most 40 characters.').optional(),
    eventTime: z.number().int().positive().optional(),
    customData: z.record(z.string(), z.unknown()).optional(),
    leadId: z.string().or(z.number()).optional(),
  })
  .strict();

export const metaWhatsappSendBody = z
  .object({
    phoneNumberId: z.string().min(1, 'phoneNumberId is required.'),
    to: z.string().min(1, 'Recipient phone number is required.'),
    mode: z.enum(['template', 'text']).optional().default('text'),
    body: z.string().min(1, 'Message body is required.').optional(),
    templateName: z.string().optional(),
    languageCode: z.string().optional(),
  })
  .refine((data) => (data.mode === 'text' ? data.body !== undefined : true), {
    message: 'body is required for text mode.',
    path: ['body'],
  })
  .refine((data) => (data.mode === 'template' ? data.templateName !== undefined : true), {
    message: 'templateName is required for template mode.',
    path: ['templateName'],
  })
  .strict();

const metaObjectId = z.string().regex(/^[0-9]{5,32}$/, 'Enter a valid numeric Meta object ID.');
const metaHttpsUrl = z
  .string()
  .url('Enter a valid URL.')
  .refine((value) => value.startsWith('https://'), 'Meta ad URLs must use HTTPS.');

export const metaAdResourceBody = z.discriminatedUnion('resource', [
  z
    .object({
      resource: z.literal('campaign'),
      adAccountId: metaObjectId,
      name: z.string().trim().min(1).max(100),
      specialAdCategory: z.enum([
        'NONE',
        'HOUSING',
        'EMPLOYMENT',
        'CREDIT',
        'ISSUES_ELECTIONS_POLITICS',
      ]),
    })
    .strict(),
  z
    .object({
      resource: z.literal('adset'),
      adAccountId: metaObjectId,
      campaignId: metaObjectId,
      name: z.string().trim().min(1).max(100),
      dailyBudget: z.number().int().positive().max(1000000000),
      bidAmount: z.number().int().positive().max(1000000000),
      country: z.string().regex(/^[A-Z]{2}$/, 'Use a two-letter uppercase country code.'),
    })
    .strict(),
  z
    .object({
      resource: z.literal('creative'),
      adAccountId: metaObjectId,
      pageId: metaObjectId,
      name: z.string().trim().min(1).max(100),
      destinationUrl: metaHttpsUrl,
      imageUrl: metaHttpsUrl,
      primaryText: z.string().trim().min(1).max(2200),
      headline: z.string().trim().min(1).max(200),
      description: z.string().trim().max(200).optional(),
    })
    .strict(),
  z
    .object({
      resource: z.literal('ad'),
      adAccountId: metaObjectId,
      adSetId: metaObjectId,
      creativeId: metaObjectId,
      name: z.string().trim().min(1).max(100),
    })
    .strict(),
]);
