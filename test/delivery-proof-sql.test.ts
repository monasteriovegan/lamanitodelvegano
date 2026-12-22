import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('delivery confirmation is authorized, atomic and idempotent', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema storage;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table pedidos(id integer primary key,estado text,payment_status text,updated_at timestamptz);
      create table order_status_history(pedido_id integer,old_status text,new_status text,payment_status text,notes text);`);
    const sql = await readFile(new URL('../supabase/migrations/20261223120000_whatsapp_delivery_proofs.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(`insert into delivery_couriers values ('56911111111','Courier',true),('56922222222','Inactive',false);
      insert into pedidos values (1,'Pagado','paid',now()),(2,'Cancelado','paid',now()),(3,'Pendiente','pending',now());`);
    const confirm = async (phone: string, msg: string, id: number | null) => {
      const result = await db.query<{ result: string }>('select confirm_whatsapp_delivery($1,$2,now(),$3,$4) as result', [phone,msg,id,'photo.jpg']);
      return result.rows[0].result;
    };
    assert.equal(await confirm('56922222222','a',1),'unauthorized');
    assert.equal(await confirm('56911111111','b',1),'delivered');
    assert.equal(await confirm('56911111111','b',1),'duplicate');
    assert.equal(await confirm('56911111111','c',1),'already_delivered');
    assert.equal(await confirm('56911111111','d',2),'review');
    assert.equal(await confirm('56911111111','e',3),'review');
    assert.equal(await confirm('56911111111','f',null),'review');
    await db.exec(`insert into delivery_intents values ('intent','56911111111',1,now());`);
    const history = await db.query<{ n: number }>('select count(*)::int n from order_status_history');
    assert.equal(history.rows[0].n,1);
    const bucket = await db.query<{ public: boolean }>("select public from storage.buckets where id='delivery-proofs'");
    assert.equal(bucket.rows[0].public,false);
  } finally { await db.close(); }
});
