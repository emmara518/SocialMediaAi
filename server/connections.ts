import { many, one, query } from './db.ts';
import { decryptSecret, encryptSecret } from './secrets.ts';
import type { MetaSessionData } from './metaOAuth.ts';

/**
 * Connected Page / Instagram / WhatsApp accounts.
 *
 * The webhook runs with no admin cookie, so the page token it needs cannot live
 * in the admin's browser session. These rows are the durable link between the
 * OAuth flow and the webhook loop.
 */

export interface MetaConnection {
  id: string;
  kind: 'page' | 'whatsapp';
  pageId: string | null;
  pageName: string | null;
  instagramId: string | null;
  phoneNumberId: string | null;
  accessToken: string;
}

export async function upsertPageConnection(input: {
  pageId: string;
  pageName: string;
  accessToken: string;
  instagramId?: string | null;
}): Promise<void> {
  await query(
    `insert into meta_connections
       (id, kind, page_id, page_name, instagram_id, access_token_encrypted, updated_at)
     values ($1, 'page', $2, $3, $4, $5, now())
     on conflict (id) do update
       set page_name = excluded.page_name,
           instagram_id = excluded.instagram_id,
           access_token_encrypted = excluded.access_token_encrypted,
           updated_at = now()`,
    [
      `page:${input.pageId}`,
      input.pageId,
      input.pageName,
      input.instagramId ?? null,
      encryptSecret(input.accessToken),
    ]
  );
}

export async function upsertWhatsAppConnection(input: {
  phoneNumberId: string;
  verifiedName?: string | null;
  accessToken: string;
}): Promise<void> {
  await query(
    `insert into meta_connections
       (id, kind, phone_number_id, page_name, access_token_encrypted, updated_at)
     values ($1, 'whatsapp', $2, $3, $4, now())
     on conflict (id) do update
       set page_name = excluded.page_name,
           access_token_encrypted = excluded.access_token_encrypted,
           updated_at = now()`,
    [
      `wa:${input.phoneNumberId}`,
      input.phoneNumberId,
      input.verifiedName ?? null,
      encryptSecret(input.accessToken),
    ]
  );
}

/** Persists everything a fresh OAuth session can talk to. */
export async function syncConnectionsFromSession(
  session: MetaSessionData
): Promise<void> {
  const selectedPage =
    session.pages.find((page) => page.id === session.selectedPageId) ?? session.pages[0];
  if (selectedPage) {
    await upsertPageConnection({
      pageId: selectedPage.id,
      pageName: selectedPage.name,
      accessToken: selectedPage.accessToken,
      instagramId: selectedPage.instagramAccount?.id ?? null,
    });
  }
  for (const number of session.whatsappNumbers) {
    await upsertWhatsAppConnection({
      phoneNumberId: number.id,
      verifiedName: number.verifiedName ?? null,
      accessToken: process.env['WHATSAPP_ACCESS_TOKEN'] || session.userAccessToken,
    });
  }
}

function mapConnection(row: {
  id: string;
  kind: 'page' | 'whatsapp';
  page_id: string | null;
  page_name: string | null;
  instagram_id: string | null;
  phone_number_id: string | null;
  access_token_encrypted: string;
}): MetaConnection {
  return {
    id: row.id,
    kind: row.kind,
    pageId: row.page_id,
    pageName: row.page_name,
    instagramId: row.instagram_id,
    phoneNumberId: row.phone_number_id,
    accessToken: decryptSecret(row.access_token_encrypted),
  };
}

/**
 * The account to answer from. `recipientId` is the page id / phone number id
 * Meta addressed in the webhook, which picks the right account when several are
 * connected.
 */
export async function findConnection(
  channel: 'facebook' | 'instagram' | 'whatsapp',
  recipientId?: string
): Promise<MetaConnection | null> {
  if (channel === 'whatsapp') {
    const row = await one<Parameters<typeof mapConnection>[0]>(
      `select id, kind, page_id, page_name, instagram_id, phone_number_id, access_token_encrypted
         from meta_connections
        where kind = 'whatsapp' and ($1::text is null or phone_number_id = $1)
        order by updated_at desc limit 1`,
      [recipientId ?? null]
    );
    return row ? mapConnection(row) : null;
  }

  const row = await one<Parameters<typeof mapConnection>[0]>(
    `select id, kind, page_id, page_name, instagram_id, phone_number_id, access_token_encrypted
       from meta_connections
      where kind = 'page' and ($1::text is null or page_id = $1)
      order by updated_at desc limit 1`,
    [recipientId ?? null]
  );
  return row ? mapConnection(row) : null;
}

export async function listConnections(): Promise<Array<Omit<MetaConnection, 'accessToken'>>> {
  const rows = await many<Parameters<typeof mapConnection>[0]>(
    `select id, kind, page_id, page_name, instagram_id, phone_number_id, access_token_encrypted
       from meta_connections order by updated_at desc`
  );
  return rows.map((row) => {
    const mapped = mapConnection(row);
    return {
      id: mapped.id,
      kind: mapped.kind,
      pageId: mapped.pageId,
      pageName: mapped.pageName,
      instagramId: mapped.instagramId,
      phoneNumberId: mapped.phoneNumberId,
    };
  });
}
