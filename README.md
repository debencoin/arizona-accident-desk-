# Faster Personal Injury Care — Attorney Lead Exchange

Arizona-licensed attorneys sign up, sign the referral fee agreement, browse anonymous injury leads, claim one (e-signature), get the client's contact info, track the case, and report the gross settlement. The app invoices **5% of the gross settlement**; the lead source earns **2.5% of that fee** once the attorney pays. Rates are editable in Settings and locked per lead when claimed.

## Stack
Node 20+, Express, Postgres (`pg`). No other dependencies. Passwords use scrypt; sessions are HttpOnly cookies stored in Postgres.

## Environment
- `DATABASE_URL` — Postgres connection string (required)
- `ADMIN_SETUP_TOKEN` — one-time token for creating the owner account at `/?setup=<token>`
- `NODE_ENV=production` — secure cookies + HSTS
- `COMPANY_NAME` (optional)

## Run locally
```
npm install
DATABASE_URL=postgres://... ADMIN_SETUP_TOKEN=something npm start
DATABASE_URL=postgres://.../empty_test_db npm test
```

## Roles
- **Admin** (company): post leads (public summary + private client contact + source + consent), approve attorneys after checking the State Bar of Arizona directory, manage lead sources, mark invoices and source payouts paid, set fees.
- **Attorney**: lead board, claim, my cases, retained / return / settle / no recovery, printable invoice, optional care-coordination request.

## Before launch
Have an Arizona attorney review the referral fee agreement, client consent wording, and the overall structure (referral payments to non-lawyers, client disclosure, and any link between referrals and medical providers). Client contact data is personal information — keep the database private, back it up, and limit admin accounts.
