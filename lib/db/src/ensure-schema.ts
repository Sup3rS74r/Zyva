import { pool } from "./index";

const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS "orders" (
  "id" text PRIMARY KEY NOT NULL,
  "sequence_number" integer NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "whatsapp" text NOT NULL,
  "service" text NOT NULL,
  "platform" text,
  "amount_usd" numeric(12, 2),
  "amount_eur" numeric(12, 2),
  "amount_kwanza" numeric(14, 2),
  "currency" text,
  "description" text,
  "destination_country" text,
  "recipient_name" text,
  "message" text,
  "status" text DEFAULT 'pendente' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_sequence" (
  "id" serial PRIMARY KEY NOT NULL,
  "year" integer NOT NULL,
  "last_number" integer DEFAULT 0 NOT NULL
);

CREATE TABLE IF NOT EXISTS "exchange_rates" (
  "id" serial PRIMARY KEY NOT NULL,
  "currency" text NOT NULL,
  "rate" numeric(12, 2) NOT NULL,
  "previous_rate" numeric(12, 2),
  "changed_by" text DEFAULT 'admin' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_notes" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" text NOT NULL,
  "note" text NOT NULL,
  "changed_by" text DEFAULT 'admin' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_status_history" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" text NOT NULL,
  "from_status" text,
  "to_status" text NOT NULL,
  "changed_by" text DEFAULT 'admin' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_costs" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" text NOT NULL UNIQUE,
  "cost_kwanza" numeric(14, 2),
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "client_notes" (
  "id" serial PRIMARY KEY NOT NULL,
  "email" text NOT NULL UNIQUE,
  "note" text DEFAULT '' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "balances" (
  "id" serial PRIMARY KEY NOT NULL,
  "account" text NOT NULL UNIQUE,
  "currency" text NOT NULL,
  "balance" numeric(14, 2) DEFAULT '0' NOT NULL,
  "updated_by" text DEFAULT 'admin' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "balance_history" (
  "id" serial PRIMARY KEY NOT NULL,
  "account" text NOT NULL,
  "currency" text NOT NULL,
  "previous_balance" numeric(14, 2),
  "new_balance" numeric(14, 2) NOT NULL,
  "updated_by" text DEFAULT 'admin' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "admin_otps" (
  "key" text PRIMARY KEY NOT NULL,
  "code" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);

CREATE TABLE IF NOT EXISTS "site_visits" (
  "id" serial PRIMARY KEY NOT NULL,
  "session_id" text NOT NULL,
  "path" text DEFAULT '/' NOT NULL,
  "visited_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "site_visits_visited_at_idx" ON "site_visits" ("visited_at");
CREATE INDEX IF NOT EXISTS "site_visits_session_id_idx" ON "site_visits" ("session_id");
`;

let schemaReadyPromise: Promise<void> | null = null;

export function ensureDatabaseSchema(): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = pool
      .query(SCHEMA_DDL)
      .then(() => undefined)
      .catch((err) => {
        schemaReadyPromise = null;
        throw err;
      });
  }
  return schemaReadyPromise;
}
