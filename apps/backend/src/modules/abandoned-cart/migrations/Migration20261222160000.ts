import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261222160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "abandoned_cart" (
      "id" text not null,
      "email" text not null,
      "customer_name" text null,
      "cart_id" text null,
      "session_id" text null,
      "items" jsonb not null default '[]'::jsonb,
      "subtotal_gbp" real not null default 0,
      "shipping_gbp" real not null default 0,
      "total_gbp" real not null default 0,
      "currency" text not null default 'gbp',
      "opted_in_at" timestamptz null,
      "recovery_token" text not null,
      "unsubscribe_token" text not null,
      "unsubscribed_at" timestamptz null,
      "recovered_at" timestamptz null,
      "step1_sent_at" timestamptz null,
      "step2_sent_at" timestamptz null,
      "step3_sent_at" timestamptz null,
      "step1_stripe_url" text null,
      "step2_stripe_url" text null,
      "step3_stripe_url" text null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "abandoned_cart_pkey" primary key ("id")
    );`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_abandoned_cart_recovery_token" ON "abandoned_cart" ("recovery_token") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_abandoned_cart_unsubscribe_token" ON "abandoned_cart" ("unsubscribe_token") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_abandoned_cart_email" ON "abandoned_cart" ("email") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_abandoned_cart_session_id" ON "abandoned_cart" ("session_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_abandoned_cart_cart_id" ON "abandoned_cart" ("cart_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_abandoned_cart_opted_in_at" ON "abandoned_cart" ("opted_in_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_abandoned_cart_recovered_at" ON "abandoned_cart" ("recovered_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_abandoned_cart_unsubscribed_at" ON "abandoned_cart" ("unsubscribed_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_abandoned_cart_due" ON "abandoned_cart" ("opted_in_at", "recovered_at", "unsubscribed_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_abandoned_cart_deleted_at" ON "abandoned_cart" ("deleted_at") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "abandoned_cart" cascade;`)
  }
}
